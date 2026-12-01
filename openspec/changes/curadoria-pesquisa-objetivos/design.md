## Context

O fluxo da curadoria (Etapa 2.5) tem quatro etapas: pesquisa principal (`/api/search`), extração (`/api/curadoria/extrair`), consolidação (`/api/curadoria/consolidar`) e pesquisa complementar manual. A pesquisa principal gera `meta.achados` em `pesquisa.json`; o extrair lê esses achados e chama `extrairTopicosSkill` para cada um, gravando `topicos_por_pesquisa.json`. O consolidar lê esse arquivo e usa o LLM para montar o catálogo final.

Temas não encontrados na pesquisa principal — tipicamente os citados em `objetivos` — são inseridos pelo LLM na consolidação com `fontes: []`. Isso gera o "0 fontes" visível na UI.

## Goals / Non-Goals

**Goals:**
- Garantir que temas dos objetivos cheguem ao catálogo com fontes reais (`fontes: ["c_obj"]`).
- Manter o padrão SSE e reutilizar 100% das funções já existentes.
- Tolerar falhas silenciosamente: se a pesquisa extra falhar, o fluxo continua normalmente.

**Non-Goals:**
- Não alterar o endpoint `/api/search` nem `pesquisa.json`.
- Não pesquisar o campo "Tópicos adicionais" (já influencia as consultas c1–c4 como contexto).
- Não modificar `consolidarCatalogoSkill` nem a UI.

## Decisions

**Ponto de inserção: após o loop principal do extrair, antes de gravar `topicos_por_pesquisa.json`.**

Alternativa rejeitada — adicionar em `/api/search`: exigiria re-rodar toda a pesquisa principal para aproveitar o resultado na curadoria. O usuário já rodou; a curadoria deve funcionar com o estado atual.

Alternativa rejeitada — adicionar no consolidar: a consolidação é LLM-only e não tem infraestrutura de pesquisa web; exigiria refatoração maior.

**Reutilização de `pesquisaWebSkill` com `consulta.id = 'c_obj'`** — o mesmo padrão da consulta extra de objetivos que já existe em `planejarConsultasPesquisa`. O `pesquisa_id: 'c_obj'` no `extrairTopicosSkill` garante que `fontes` no catálogo referenciem essa consulta pelo mesmo ID.

**Falha silenciosa** — `try/catch` em cada await; `logger.warn` para observabilidade sem interromper o usuário.

## Risks / Trade-offs

[Custo extra] → Aceitável: 1 chamada web_search + 1 chamada chat, apenas quando `objetivos` está preenchido. O usuário já paga custo similar nas consultas c1–c4 da pesquisa principal.

[c_obj duplicado] → Se o usuário for perfil premium e já tiver rodado `/api/search` (que também gera c_obj via `planejarConsultasPesquisa`), o consolidar receberá duas entradas `c_obj`. O LLM deduplica naturalmente ao consolidar por `tema`; na prática os temas ficam com fontes de ambas as entradas.

[Objetivos vagos] → Se o campo `objetivos` tiver texto muito genérico, a pesquisa web pode não trazer tópicos específicos. O resultado é `textoObj` vazio ou `parsedObj.topicos = []`; o array `topicosPorPesquisa` fica inalterado e o fluxo segue sem erro.
