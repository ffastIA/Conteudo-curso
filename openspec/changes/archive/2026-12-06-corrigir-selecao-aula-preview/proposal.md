## Why

Ao simular (pré-visualizar) a aula 7, o disjuntor disparou; ao acionar a
simulação de novo, o sistema gerou a aula 1 sem reapresentar o popup de
seleção. A investigação mostrou que **não há um defeito único**: cinco falhas
independentes no caminho do preview produzem o mesmo sintoma ("voltou para a
aula 1" / "o popup sumiu"), de modo que corrigir uma delas apenas desloca o
problema. Todas degradam silenciosamente — nenhuma emite erro —, o que torna o
comportamento impossível de diagnosticar pela tela.

## What Changes

- **Índice de preview fora do intervalo vira erro, não aula 1.**
  `GET /api/conteudo?preview=1&aulaIdx=N` hoje troca um `N` fora do intervalo
  por `0` em silêncio (`server.js:4400-4403`): o usuário escolhe a aula 7 e
  recebe a aula 1 sem aviso. Passa a emitir evento SSE `error`.

- **A lista de aulas deixa de ser replanejada a cada requisição.**
  `server.js:4367` só reaproveita `sess.aulas` quando o tamanho é *exatamente*
  `numAulasEsperado`. Como um plano com **mais** aulas que a fórmula é legítimo
  (comportamento documentado em `server.js:4370-4372`), um projeto nessa
  situação nunca converge: toda chamada gasta uma chamada de LLM em
  `planLessons`, que é não-determinístico e devolve contagens diferentes. É isso
  que encolhe `aulas.length` entre o popup e o SSE e dispara o item anterior.

- **O disjuntor passa a ser liberado também ao fim de um preview bem-sucedido.**
  O `return` do preview (`server.js:4595`) fica antes da linha que zera
  `sess.uso.disjuntor` (`server.js:4609`), então um preview deixa o disjuntor
  pendente em `uso.json` e **toda** execução seguinte morre em
  `bloqueioPendente()` antes de gerar qualquer token.

- **O overlay de orçamento passa a fechar após a decisão do disjuntor.**
  `decidirDisjuntor` e `decidirPausaOrcamento` (`public/orcamento.js`) não
  escondem `orcamentoOverlay` depois que o usuário decide — só
  `confirmarEstimativa` faz isso. O painel fica cobrindo a Etapa 5.

- **Falha ao listar as aulas deixa de virar "aula 1".**
  `abrirModalSelecionarAula` (`public/app.js:1229`) trata `0 aulas` e `1 aula`
  do mesmo jeito e chama `onSelect(0)`. Com erro de rede ou lista vazia nenhum
  popup aparece e a aula 1 é gerada.

- **`saveProject` deixa de zerar `projeto.aulas` no disco.**
  `server.js:1699` faz `projeto.aulas = sess.aulas || []` incondicionalmente:
  qualquer rota que salve o projeto antes de `sess.aulas` ser restaurada apaga a
  lista de aulas do `projeto.json`, e aí nem a restauração lazy de `/api/aulas`
  recupera.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `aula-preview`: o índice de aula pedido no preview SHALL ser respeitado ou
  recusado com erro, nunca substituído em silêncio; o modal SHALL distinguir
  "uma aula" de "nenhuma aula".
- `content-generation`: `GET /api/conteudo` SHALL reaproveitar o plano de aulas
  existente quando ele já tem aulas suficientes, em vez de replanejar.
- `cost-circuit-breaker`: o reset automático do disjuntor SHALL valer também
  para o `done` de um preview.
- `cost-budget`: o painel de decisão SHALL fechar após a decisão do usuário.
- `session-persistence`: `projeto.aulas` SHALL ser preservado quando a sessão em
  memória ainda não tem as aulas.

## Non-goals

- Não altera os gatilhos do disjuntor nem seus limites — só quando o estado é
  liberado.
- Não altera o pipeline de geração de conteúdo (roteiro, seções, continuações).
- Não introduz persistência de arquivos no modo preview: o preview continua sem
  escrever `.txt`/`.docx` e sem mexer em `sess.estadoAulas`.
- Não muda a regra de quando o preview é exigido (`precisaPreview`).
- Nenhuma dependência npm nova.

## Impact

- `server.js` — `saveProject` (~1699), `GET /api/conteudo` (~4367, ~4400-4403,
  ~4592-4596)
- `public/app.js` — `abrirModalSelecionarAula` (~1221)
- `public/orcamento.js` — `decidirDisjuntor` / `decidirPausaOrcamento` (~340-382)
- Contrato SSE: um novo caso de evento `error` em `GET /api/conteudo?preview=1`
  (índice de aula inválido). Nenhum evento novo é criado.
- Gap relacionado: G04 (sessão in-memory reconstruível do disco) — a correção de
  `saveProject` fecha um caminho em que a reconstrução falhava.
