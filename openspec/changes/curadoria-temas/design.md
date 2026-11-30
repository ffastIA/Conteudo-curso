## Context

A pesquisa web gera texto corrido que entra diretamente no prompt de `planoEnsinoSkill`. O modelo
decide sozinho quais tópicos viram módulos — temas encontrados em múltiplas fontes podem ser
silenciosamente ignorados. A proposta insere uma etapa de curadoria humana estruturada entre
Etapas 2 e 3: o LLM extrai tópicos por consulta, consolida em catálogo, o usuário aprova/descarta,
e o plano de ensino recebe lista estruturada (não texto corrido).

A stack é Node.js + Express 4 / Vanilla JS / SSE / OpenAI SDK v4. Todas as operações assíncronas
usam SSE. Não há novas dependências npm.

## Goals / Non-Goals

**Goals:**
- Extração de tópicos por resultado de busca via `gpt-4o-mini` em paralelo controlado
- Consolidação em catálogo único via `gpt-4o` (sinonimos exigem mais raciocínio)
- Curadoria humana: checkboxes, filtros, alertas de impacto, pesquisa complementar por tema
- `planoEnsinoSkill` recebe `temas_selecionados` como lista estruturada
- `/api/plano-ensino` retorna erro orientativo se `catalogo_temas.json` ausente
- Carregamento de projeto restaura `sess.catalogoTemas` de `scr/catalogo_temas.json`

**Non-Goals:**
- Suporte a projetos legados sem catálogo (decisão do usuário: descartados)
- Alterar a Etapa 2 (`/api/pesquisa`) existente
- Gerar `.docx` para o catálogo (é estado interno, não entregável)
- Modificar `pesquisa-modulos` ou `blocoPesquisa`

## Decisions

### Decisão 1: Dois skills separados (extração + consolidação)

**Escolhida:** `extrairTopicosSkill` (mini, por consulta) + `consolidarCatalogoSkill` (gpt-4o,
uma vez).

**Alternativa rejeitada:** um único skill que recebe toda a pesquisa de uma vez.

**Razão:** a extração por consulta é barata e paralelizável; a consolidação exige raciocínio
para detectar sinônimos entre fontes — modelo maior justificado. Separar também permite SSE de
progresso granular ("extraindo consulta 2 de 5…").

### Decisão 2: JSON schema obrigatório (structured outputs)

Usar `response_format: { type: 'json_schema' }` em ambos os skills para garantir que
`topicos_por_pesquisa.json` e `catalogo_temas.json` sempre chegam no formato esperado.
Sem schema, o backend precisaria de parsing defensivo frágil.

Schemas:
- `SCHEMA_TOPICOS`: `{ pesquisa_id, topicos: [{ nome, descricao, evidencia, url_fonte }] }`
- `SCHEMA_CATALOGO`: `{ temas: [{ id, tema, sinonimos, fontes, frequencia, nivel, sugerido, justificativa, origem, selecionado }] }`

### Decisão 3: `catalogo_temas.json` como pré-requisito hard de `/api/plano-ensino`

**Escolhida:** erro 400 orientativo ("Execute a Curadoria de Temas antes de gerar o Plano de Ensino").

**Alternativa rejeitada:** fallback para texto corrido quando catálogo ausente (compatibilidade com legado).

**Razão:** o usuário confirmou que projetos legados serão descartados. O fallback mascararia a
ausência do catálogo e produziria planos de qualidade inferior sem aviso. Um erro explícito orienta
o usuário para o passo correto.

### Decisão 4: Paralelismo controlado na extração

Usar `Promise.all` sobre as consultas com limite de paralelismo via `CONTEUDO_PARALELISMO`
(já existe no projeto) para não estourar rate-limits da OpenAI com N chamadas simultâneas.

### Decisão 5: Pesquisa complementar como endpoint separado

`/api/curadoria/pesquisa-complementar?tema=X` dispara nova busca web + extração + mesclagem
incremental no catálogo. Verificar duplicata por nome normalizado antes de pesquisar.

**Alternativa rejeitada:** embutir a pesquisa complementar no endpoint `/api/curadoria/extrair`
com parâmetro extra.

**Razão:** a complementação é fluxo pós-curadoria (fase 2 da UI), não parte da extração inicial.
Separar mantém `/api/curadoria/extrair` idempotente.

### Decisão 6: Nenhuma alteração em `persistStage`

O catálogo é estado interno (`.json`), não entregável (`.docx`). Usar `fs.writeFileSync` diretamente
em `scr/catalogo_temas.json` e `scr/topicos_por_pesquisa.json`, mesmo padrão de `escreverPesquisaMeta`.

## Risks / Trade-offs

- [Risco: Mudança de qualidade no plano de ensino] → `planoEnsinoSkill` recebe lista estruturada no lugar de texto corrido. O resultado pode ser melhor ou pior; só baseline vai confirmar. Mitigação: comparar `notas_aulas` antes/depois com `gerar-baseline.js` (já existe no projeto).
- [Risco: Extração em paralelo estoura rate-limit] → Mitigação: aplicar `CONTEUDO_PARALELISMO`; implementar retry com backoff (padrão já estabelecido via G05).
- [Risco: `catalogo_temas.json` corrompido quebra sessão] → Mitigação: `carregarProjeto` envolve leitura em `try/catch`; arquivo ausente é estado válido (curadoria ainda não foi feita).
- [Trade-off: Sem `.docx` para o catálogo] → Aceitável. O catálogo é uma etapa de decisão interna, não um entregável para o usuário. O plano de ensino (`.docx`) reflete as decisões da curadoria.
- [Trade-off: Tela de curadoria é a maior entrega de front-end do projeto] → Risco de bugs de UX e de sincronia entre estado da tela e `catalogo_temas.json`. Mitigação: spec cobre cenários de erro e estado vazio; implementar com testes manuais antes de integrar ao fluxo principal.
