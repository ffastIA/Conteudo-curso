## Why

A pesquisa web (Etapa 2) gera texto corrido que alimenta diretamente o plano de ensino (Etapa 3); o LLM decide sozinho quais temas aproveitar, e temas encontrados em múltiplas fontes podem desaparecer silenciosamente. No caso de JavaScript Básico, fetch/HTTP apareceu em 3 das 4 buscas e não gerou nenhum módulo.

## What Changes

- Novo endpoint SSE `/api/curadoria/extrair` — extrai tópicos de cada resultado de busca individualmente usando `gpt-4o-mini`, persiste `scr/topicos_por_pesquisa.json`
- Novo endpoint SSE `/api/curadoria/consolidar` — consolida tópicos de múltiplas pesquisas em catálogo único usando `gpt-4o`, persiste `scr/catalogo_temas.json`
- Novo endpoint `POST /api/curadoria/confirmar` — recebe decisões do usuário (selecionado / descartado / nível), atualiza `catalogo_temas.json` e `revisao_log.json`
- Novo endpoint SSE `/api/curadoria/pesquisa-complementar` — busca web para tema faltante, estende o catálogo incrementalmente
- `/api/plano-ensino` passa a **exigir** `catalogo_temas.json`; retorna erro orientativo se ausente
- `planoEnsinoSkill` recebe lista estruturada de temas selecionados além do bloco de pesquisa
- Nova seção de Curadoria de Temas no frontend entre Etapas 2 e 3

## Capabilities

### New Capabilities

- `curadoria-extracao`: extração de tópicos por consulta de busca e consolidação em catálogo — endpoints `/api/curadoria/extrair` e `/api/curadoria/consolidar`
- `curadoria-ui`: tela de curadoria humana (checkboxes, filtros, alertas, pesquisa complementar) e endpoint de confirmação — `/api/curadoria/confirmar` e `/api/curadoria/pesquisa-complementar`
- `plano-ensino-estruturado`: `planoEnsinoSkill` recebe temas curados como lista estruturada; `/api/plano-ensino` exige catálogo confirmado

### Modified Capabilities

- `session-persistence`: carregamento de projeto deve restaurar `sess.catalogoTemas` lendo `scr/catalogo_temas.json`

## Impact

- **`skills.js`**: 2 novos skills (`extrairTopicosSkill`, `consolidarCatalogoSkill`); `planoEnsinoSkill` modificado para receber `temas_selecionados`
- **`server.js`**: 4 novos endpoints; `/api/plano-ensino` ganha verificação de catálogo; `carregarProjeto` restaura `sess.catalogoTemas`
- **`public/index.html`**: nova seção entre Etapas 2 e 3 com tabela de temas, filtros e botões
- **`public/app.js`**: novos handlers para extração, consolidação, curadoria e pesquisa complementar
- **`orcamento.js`**: novas etapas devem ser registradas no orçamento de tokens
- **Sem novas dependências npm**: usa OpenAI SDK existente, SSE existente, `fs` nativo

## Non-goals

- Não suportar projetos sem catálogo (projetos legados descartados — decisão do usuário)
- Não alterar o mecanismo de pesquisa web existente em `/api/pesquisa` (Etapa 2 permanece inalterada)
- Não gerar `.docx` para o catálogo de temas (é estado interno, não entregável)
- Não modificar a tela de curadoria de Etapa 2 existente (pesquisa-modulos permanece separada)
