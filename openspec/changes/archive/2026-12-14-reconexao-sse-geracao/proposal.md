## Why

Na geração de um curso de 20 aulas, a conexão SSE caiu na aula 2 / seção 2 e o
log terminou em "✖ Erro de conexão com o servidor.". O processo do servidor
continuou rodando. Não há rotina de fallback: a tela trava e o ciclo se repete.

Quatro fatos no código explicam o sintoma inteiro.

**1. `GET /api/conteudo` não tem heartbeat.** O projeto já diagnosticou e
corrigiu exatamente este problema (commit `fdc923c`, "Corrige queda de SSE em
cursos longos"), mas a decisão D1 daquela change restringiu o heartbeat a uma
rota só:

```js
// server.js:5239 — dentro de GET /api/revisao-qualidade, e só lá
const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15_000);
```

`/api/conteudo` é a rota mais longa do sistema e ficou de fora. `sseHeaders`
só manda cabeçalhos e TCP keepalive (camada 4), que não impede corte por
inatividade em camada 7. Nenhum timeout do servidor HTTP é configurado:
`app.listen` tem o retorno descartado.

**2. O cliente mata a reconexão nativa do `EventSource` e não oferece nada no
lugar** (`public/app.js:342-348`):

```js
es.onerror = () => {
  cancelScheduledRender();
  errLog(logPanel, 'Erro de conexão com o servidor.');
  es.close();                 // ← mata o auto-reconnect nativo
  refreshTokenCounter();
  if (onError) onError('Erro de conexão');
};
```

Não existe no cliente nenhum temporizador ligado a streaming, nenhum backoff,
nenhum contador de tentativas.

**3. Por isso a tela trava.** `errLog` não chama `clearSpinner` (só o ramo
`done` chama), então a última linha gira para sempre. E `executarConteudo`
esconde o banner de retomada ao começar, mas `onError` só reabilita o botão —
não chama `atualizarBannerRetomar()`. O usuário fica com spinner eterno, erro em
vermelho e nenhum caminho de retomada visível.

**4. Por isso entra em loop.** `onRetomar` refaz imediatamente a mesma chamada
que acabou de falhar, sem teto, sem espera:

```js
decidir().then(seguir => { if (seguir && onRetomar) onRetomar(); });
// onRetomar: () => executarConteudo({ aulas, refazer })
```

Pior: `onError` reabilita `btnConteudo` **antes** de o modal de decisão abrir, e
nada guarda contra dois streams simultâneos — o `es` devolvido por `streamSSE` é
descartado pelo chamador.

Há ainda duas perdas silenciosas: `es.onerror` descarta `decisaoPendente` (se o
disjuntor disparar e a conexão cair em seguida, o modal nunca abre), e a aula em
curso é perdida inteira, porque `guardarParcialAula` só é acionada para erros de
governança — nem `.partial` sobra.

## What Changes

- **Heartbeat nas rotas SSE longas.** O padrão já escrito em
  `server.js:5239` vira o helper `heartbeatSSE(res, ms)`, aplicado a
  `/api/conteudo`, `/api/plano-aula`, `/api/aplicar-melhorias/confirmar` e
  `/api/revisao-qualidade` (que passa a usar o helper no lugar do
  `setInterval` inline). Continua fora de `sseHeaders`, preservando a decisão
  D1 de não afetar rotas curtas.

- **Timeouts HTTP explícitos.** `app.listen` passa a ter o retorno capturado,
  com `requestTimeout`, `headersTimeout` e `keepAliveTimeout` fixados em
  valores compatíveis com respostas em streaming de horas.

- **Reconexão automática com teto, no cliente.** `streamSSE` ganha a opção
  `reconectar`. Ao cair, para o spinner, avisa, espera com backoff crescente e
  refaz a chamada; o contador conta falhas **consecutivas** e zera ao primeiro
  evento da nova conexão. Esgotado o teto, para e deixa o usuário no controle.

- **A retomada pede os parâmetros certos.** `?refazer=1` apaga `estadoAulas` no
  servidor: repetir esse parâmetro na reconexão recomeçaria o curso do zero. A
  reconexão passa a normalizar o que pede, e com lista de aulas alvo remove as
  que já ficaram prontas.

- **Guarda contra streams concorrentes.** O `EventSource` ativo passa a ser
  rastreado, e a Etapa 5 recusa abrir um segundo stream enquanto houver um.

- **Nunca deixar o usuário sem saída.** No erro definitivo, além de reabilitar o
  botão, o banner "↻ Retomar geração" volta a aparecer com o estado real.

- **A desconexão deixa de apagar o trabalho da aula em curso**: as seções já
  escritas vão para `.partial`, como já acontece com os erros de governança.

- **Log de desconexão com tempo decorrido**, para que uma reincidência apesar do
  heartbeat seja diagnosticável.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `sse-client-disconnect`: heartbeat obrigatório nas rotas SSE longas; a
  desconexão no meio de uma aula grava o parcial e registra o tempo decorrido.
- `retomar-geracao-ui`: reconexão automática com teto e backoff, normalização
  dos parâmetros da retomada, guarda contra streams concorrentes e banner de
  retomada após falha definitiva.

## Non-goals

- **Retomar uma aula pelo meio.** A aula interrompida é refeita inteira; o
  `.partial` serve para não perder o texto e para diagnóstico, não para pular
  seções já escritas. Retomada por seção é outra change.
- Trocar `EventSource` por `fetch` + ReadableStream.
- Reconexão automática nas rotas de curadoria (`/api/curadoria/*`), que são
  curtas e não têm retomada no servidor.
- Mudar os gatilhos ou a tela do disjuntor, recém-alterados.
- Nenhuma dependência npm nova.

## Impact

- `server.js` — `heartbeatSSE` (novo), as quatro rotas longas, timeouts no
  `app.listen`, `gerarAulaPorSecoes` (parcial na desconexão) e o log de
  desconexão de `/api/conteudo`
- `public/app.js` — `streamSSE` (reconexão, backoff, spinner, decisão pendente)
  e `executarConteudo` (guarda de stream ativo, parâmetros da retomada, banner)
- **Reverte explicitamente um non-goal declarado** na change arquivada
  `2026-12-05-retomada-reconexao`, que excluía "reconexão SSE automática sem
  intervenção do usuário". A exclusão fazia sentido quando a retomada era
  recurso novo e manual; com cursos de 20 aulas ela deixa o usuário preso.
