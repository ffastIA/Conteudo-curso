## Why

Temas citados no campo "Objetivos do curso" chegam ao catálogo da curadoria (Etapa 2.5) com `fontes: []` porque o LLM os insere durante a consolidação sem que a web tenha sido consultada sobre eles. O campo mostra "0 fontes" na UI, o que sinaliza ao usuário que não há respaldo de pesquisa.

## What Changes

- O endpoint `GET /api/curadoria/extrair` passa a executar uma pesquisa web adicional focada nos tópicos dos objetivos do curso, antes de gravar `topicos_por_pesquisa.json`.
- Reutiliza `pesquisaWebSkill` (com `consulta.id = 'c_obj'`) e `extrairTopicosSkill` — mesmas funções usadas na extração principal.
- O resultado é adicionado ao array `topicosPorPesquisa`, de modo que a consolidação recebe esses temas com fontes reais.
- Falhas na pesquisa extra são silenciosas (warning no log) e não interrompem o fluxo principal.

## Capabilities

### New Capabilities

- `curadoria-pesquisa-objetivos`: pesquisa web dedicada aos tópicos dos objetivos do curso dentro do extrair, garantindo que esses temas cheguem ao catálogo com `fontes: ["c_obj"]`.

### Modified Capabilities

- `curadoria-temas`: o endpoint `GET /api/curadoria/extrair` passa a executar uma etapa extra de pesquisa quando `sess.config.objetivos` está preenchido.

## Non-goals

- Não altera o comportamento do `GET /api/search` (pesquisa principal).
- Não adiciona pesquisa para o campo "Tópicos adicionais" (esses já influenciam as consultas c1–c4 como contexto extra).
- Não modifica a consolidação nem a UI — apenas enriquece `topicos_por_pesquisa.json`.

## Impact

- `server.js`: endpoint `GET /api/curadoria/extrair` (~10 linhas inseridas antes do `fs.writeFileSync`).
- Nenhuma dependência nova, nenhum schema de dados alterado.
- Custo extra por execução: 1 chamada à Responses API (web_search) + 1 chamada chat para extração — apenas quando `objetivos` está preenchido.
