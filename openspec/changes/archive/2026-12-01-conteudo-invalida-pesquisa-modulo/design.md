## Context

`aulaJaCompleta` (server.js) decide se uma aula deve ser pulada ou regerada. Ela depende de `assinaturaAula`, que gera um SHA-1 de 12 chars com as propriedades estáticas da aula (título, módulo, objetivos) e do curso (nível, público, duração, pré-requisitos). A pesquisa por módulo não entra nesse hash. Quando o usuário regenera a pesquisa por módulo, o novo `pesquisa_modulos.json` tem um `geradoEm` diferente, mas as assinaturas de todas as aulas permanecem iguais → todas são puladas como "já completas".

A regra de citação em `pesquisaBlock` (skills.js) já exige `[F#]` para afirmações factuais, mas não proíbe explicitamente a apresentação de dados numéricos quando não há fonte disponível no dossiê — abrindo espaço para alucinações de estatísticas sem citação.

## Goals / Non-Goals

**Goals:**
- Invalidar automaticamente o conteúdo quando a pesquisa por módulo muda.
- Proibir explicitamente no prompt de geração a invenção de dados numéricos sem `[F#]`.

**Non-Goals:**
- Não estender invalidação para a pesquisa geral (Etapa 2).
- Não adicionar validação de qualidade de domínio na fase de geração.

## Decisions

### D1: Fingerprint via `geradoEm` do `pesquisa_modulos.json`

**Escolhido:** usar o campo `geradoEm` do JSON (timestamp ISO) como fingerprint.

**Por quê sobre as alternativas:**
- Hash dos achados inteiros: mais preciso, mas lento e sensível a reordenação sem mudança semântica.
- Versão/contador incremental: exigiria gerenciar um campo extra na pesquisa.
- `geradoEm`: já existe, muda a cada regeneração, custo zero de compute extra.

**Comportamento por estado:**
| Estado | Fingerprint | Efeito |
|---|---|---|
| Sem pesquisa / não completo | `''` | Sem invalidação (correto) |
| Pesquisa pulada | `''` | Sem invalidação (correto) |
| Pesquisa completa | `m.geradoEm` | Invalida ao mudar |
| Usuário altera de completa → pulada | `''` ≠ timestamp anterior | Invalida (correto: conteúdo sem fontes ≠ com fontes) |

### D2: Cache do fingerprint em `sess._modFP`

`assinaturaAula` é chamada por aula (N vezes no loop de `/api/conteudo`). Ler `pesquisa_modulos.json` em cada chamada causaria N leituras de disco por run. O cache em `sess._modFP` garante apenas 1 leitura por sessão. O cache é invalidado com `delete sess._modFP` ao final de `/api/pesquisa-modulos` (após gravar o JSON), garantindo que a próxima chamada a `assinaturaAula` sempre veja o estado atual.

### D3: Regra no `pesquisaBlock` em vez de no sistema prompt

A instrução anti-alucinação vai dentro do bloco de citação (`pesquisaBlock`, `citar=true`), não no `system` prompt de `conteudoSkill`. Motivo: o bloco de citação é injetado junto com o dossiê e tem contexto para explicar por que a restrição existe. Um system prompt genérico seria ignorado com mais frequência.

**Formulação escolhida:**
> Se não houver achado no dossiê que sustente um dado numérico ou estatístico específico, prefira formulação qualitativa ("tipicamente", "em geral", "na maioria dos contextos"). Nunca apresente número específico sem [F#] correspondente.

## Risks / Trade-offs

- **[Risco] Regeneração inesperada de conteúdo já revisado:** se o usuário regenerar a pesquisa por módulo apenas para adicionar um módulo novo e não quiser reger o conteúdo dos demais → mitigação: o comportamento existente de `aulaJaCompleta` checa o arquivo em disco; se o usuário quiser preservar alguma aula, pode usar `?aulas=N` para regeração seletiva.
- **[Risco] Fingerprint muda sem mudança real de conteúdo:** se o usuário rodar `/api/pesquisa-modulos` duas vezes seguidas e a segunda run não trouxer novos achados, `geradoEm` ainda muda → invalida conteúdo desnecessariamente. Mitigação aceitável: o custo é reger conteúdo sem necessidade real, não uma falha silenciosa.
- **[Risco] LLM ignora a regra anti-alucinação:** a instrução reduz, não elimina. O sistema já conta `numerosSemCitacao` e emite warnings — essa verificação permanece ativa como segunda camada.

## Migration Plan

1. Implementar `pesquisaModulosFingerprint(sess)` em server.js (antes de `assinaturaAula`).
2. Adicionar fingerprint ao array JSON de `assinaturaAula`.
3. Adicionar `delete sess._modFP` ao final do handler de `/api/pesquisa-modulos` (após gravar JSON).
4. Adicionar nova regra ao array `regras` em `pesquisaBlock` em skills.js.
5. Rodar `npm test` — sem breaking changes esperados.

**Rollback:** reverter os 4 pontos acima; não há migração de dados (nenhum arquivo persistido muda formato).

## Open Questions

*(nenhuma — escopo claro e contido)*
