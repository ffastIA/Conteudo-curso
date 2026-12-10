## Why

Em 10/12/2026 a Etapa 2.5 recusou um pedido de tema complementar e mostrou
"Erro de conexão ao pesquisar tema." Não havia erro de conexão: o servidor
estava no ar e respondeu `400` com a frase certa — "Catálogo de temas não
encontrado. Execute a consolidação antes de adicionar temas." — que o usuário
nunca viu. `EventSource` não lê corpo de resposta não-200: para ele um 4xx é
uma conexão que falhou, e o cliente só sabe dizer "erro de conexão".

Isso já é proibido pela capability `sse-error-contract`, que exige status 200 e
evento `error` em toda recusa de pré-condição de rota SSE. Sete pontos do
`server.js` seguem a regra; **nove ficaram para trás**, em quatro rotas — e são
justamente as mensagens do tipo "você pulou uma etapa", as mais úteis que o
sistema tem.

A recusa foi disparada porque a tela exibia um catálogo que não existe mais em
disco: ao carregar um projeto, o frontend restaura o catálogo quando há um, mas
não apaga o do projeto anterior quando não há.

## What Changes

- As nove recusas de pré-condição de `GET /api/curadoria/extrair`,
  `GET /api/curadoria/consolidar`, `GET /api/curadoria/pesquisa-complementar` e
  `GET /api/plano-ensino` passam a responder 200 + evento `error`, com a
  mensagem preservada palavra por palavra.
- A recusa por tema duplicado leva `status: 409` no evento, ativando o ramo que
  o cliente já tem escrito (`msg.status === 409`) e que hoje é código morto.
- **BREAKING (contrato HTTP)**: essas quatro rotas deixam de responder 400/409.
  Nenhum consumidor conhecido depende disso — o frontend é o único cliente e já
  trata o evento `error`.
- Carregar um projeto sem catálogo limpa a tabela da Etapa 2.5, o estado
  `catalogoLocal` e a marca de etapa concluída, em vez de deixar na tela o
  catálogo do projeto anterior.
- Um teste de guarda varre o `server.js` e falha se qualquer rota que abre
  stream SSE recusar com `res.status(4xx).json` antes de abrir.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `sse-error-contract`: as recusas convertidas entram como cenários; a
  conformidade passa a ser exigida por varredura do código, não por lista de
  rotas escrita à mão.
- `curadoria-ui`: o cenário do tema duplicado deixa de exigir HTTP 409 (que
  contradizia `sse-error-contract`) e passa a exigir o evento SSE com
  `status: 409`; o catálogo exibido na tela passa a ser sempre o do projeto
  carregado na sessão.

## Impact

- `server.js`: nove recusas (linhas ~3315, 3320, 3474, 3643, 3650, 3661, 3750,
  3756, 3760) e o helper `sseError`.
- `public/app.js`: `carregarProjetoPorPasta` e um `unmarkDone` novo ao lado de
  `markDone`.
- Testes: `tests/integration/sse.test.js`, um teste de guarda estática novo e um
  teste de UI novo.
- Sem dependência nova, sem mudança de modelo de dados, sem mudança de custo.

## Non-goals

- Descobrir por que a pasta do curso perdeu o `catalogo_temas.json`. Nada no
  código apaga esse arquivo; se reaparecer, é investigação própria.
- Limpar o **resto** do estado que `carregarProjetoPorPasta` também não limpa
  (metodologia, badges de origem, demais etapas marcadas como concluídas). É o
  mesmo defeito em escala maior e merece change própria.
- Mudar o texto das mensagens de recusa: a spec exige que cheguem idênticas.
- Mexer no contrato das rotas `POST`, que continuam recusando com 4xx + JSON.
