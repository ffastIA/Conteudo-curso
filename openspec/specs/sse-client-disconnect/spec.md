## Purpose

Abortar a chamada OpenAI em andamento e interromper loops de geração
multi-aula quando o cliente desconecta de uma rota SSE antes do fim do
stream, distinguindo esse encerramento silencioso do erro de timeout por
inatividade.

## Requirements

### Requirement: Desconexão do cliente aborta a chamada OpenAI em curso
Quando o cliente de uma rota SSE desconecta antes do fim do stream (evento `close` da resposta com `writableEnded === false`), o servidor SHALL abortar a chamada OpenAI em andamento via `AbortSignal`.

#### Scenario: Desconexão no meio do streaming
- **WHEN** o cliente encerra a conexão durante um `GET /api/plano-ensino` em streaming
- **THEN** o signal passado à chamada `openai.chat.completions.create` em curso é abortado

#### Scenario: Encerramento normal não aborta
- **WHEN** o stream completa e o servidor chama `res.end()` antes do evento `close`
- **THEN** nenhum abort é disparado

### Requirement: Loops multi-aula param na desconexão
Nos endpoints que geram múltiplas aulas em sequência (`/api/conteudo`, `/api/aplicar-melhorias/confirmar`), o servidor SHALL verificar a desconexão antes de iniciar cada aula e SHALL interromper o loop se o cliente desconectou. Aulas já concluídas e persistidas SHALL permanecer em disco; a aula interrompida SHALL NOT ser persistida.

#### Scenario: Refresh durante a geração da aula 2 de 5
- **WHEN** o cliente desconecta enquanto a aula 2 é gerada
- **THEN** a chamada da aula 2 é abortada, as aulas 3–5 não são iniciadas, e apenas a aula 1 permanece persistida

### Requirement: Desconexão encerra silenciosamente; timeout mantém o erro
Um abort causado por desconexão SHALL encerrar o handler com registro em log do servidor e sem emissão de evento SSE de erro. Um abort causado pelo timer de inatividade (`STALL_TIMEOUT_MS`) SHALL manter o comportamento atual (evento de erro de tempo limite ao cliente).

#### Scenario: Abort por desconexão
- **WHEN** a chamada OpenAI lança erro de abort e a desconexão do cliente foi detectada
- **THEN** o servidor registra aviso em log e encerra o handler sem enviar evento `error`

#### Scenario: Abort por inatividade com cliente conectado
- **WHEN** o timer de inatividade aborta o stream com o cliente ainda conectado
- **THEN** o cliente recebe o evento `error` de tempo limite, como hoje

### Requirement: Heartbeat nas rotas SSE de longa duração
As rotas SSE que podem permanecer abertas por dezenas de minutos SHALL enviar
periodicamente um comentário SSE (`: ping`) para impedir que a conexão seja
encerrada por inatividade. O envio SHALL ser feito pelo helper
`heartbeatSSE(res, ms)`, que devolve uma função de parada, e o intervalo SHALL
ser limpo no `finally` da rota, junto com `res.end()`. O heartbeat SHALL NOT
ser embutido em `sseHeaders`, para não acoplar rotas curtas ao ciclo.

As rotas cobertas SHALL ser `GET /api/conteudo`, `GET /api/plano-aula`,
`GET /api/aplicar-melhorias/confirmar` e `GET /api/revisao-qualidade`.

Por ser comentário SSE, o ping SHALL NOT chegar ao `onmessage` do cliente nem
alterar o contrato de eventos existente.

#### Scenario: Geração longa mantém a conexão viva
- **WHEN** `GET /api/conteudo` gera um curso e passa mais que o intervalo do heartbeat sem emitir `progress` ou `token`
- **THEN** o servidor escreve `: ping` na resposta
- **AND** a conexão permanece aberta

#### Scenario: Intervalo é liberado ao encerrar
- **WHEN** a rota termina, por conclusão, erro ou desconexão
- **THEN** a função de parada do heartbeat é chamada
- **AND** nenhum `setInterval` permanece pendente após `res.end()`

#### Scenario: Ping não vira evento no cliente
- **WHEN** o servidor escreve `: ping` na resposta
- **THEN** o cliente não recebe nenhum evento `message`
- **AND** nenhuma linha é acrescentada ao painel de log

#### Scenario: Rotas curtas seguem sem heartbeat
- **WHEN** uma rota SSE curta (por exemplo `/api/curadoria/extrair`) é executada
- **THEN** nenhum heartbeat é criado para ela

### Requirement: Timeouts HTTP explícitos compatíveis com streaming
O servidor SHALL capturar o retorno de `app.listen` e definir explicitamente
`requestTimeout`, `headersTimeout` e `keepAliveTimeout` em valores compatíveis
com respostas em streaming de longa duração, em vez de depender dos padrões do
Node. Os valores SHALL ser acompanhados de comentário explicando a razão.

#### Scenario: Servidor configurado ao subir
- **WHEN** o servidor é iniciado por `node server.js`
- **THEN** o objeto devolvido por `app.listen` tem `requestTimeout`, `headersTimeout` e `keepAliveTimeout` definidos explicitamente

### Requirement: Desconexão preserva o texto já escrito da aula em curso
O servidor SHALL gravar as seções já escritas em `aulaNN_conteudo.partial.txt`
quando o cliente desconectar durante a geração de uma aula por seções, como já
faz para erros de governança. O arquivo oficial `.txt` SHALL NOT ser
criado e a aula SHALL NOT ser marcada em `estadoAulas` — permanece pendente
para a retomada.

A desconexão SHALL ser registrada em log com o tempo decorrido desde a abertura
da rota e a aula em que parou, para que uma reincidência seja diagnosticável.

#### Scenario: Queda no meio da aula 2
- **WHEN** o cliente desconecta enquanto a aula 2 é gerada, com 2 de 6 seções escritas
- **THEN** `aula02_conteudo.partial.txt` contém o texto das 2 seções
- **AND** `aula02_conteudo.txt` não é criado
- **AND** `estadoAulas["02"]` não é gravado

#### Scenario: Aulas anteriores permanecem íntegras
- **WHEN** a desconexão ocorre na aula 2 e a aula 1 já havia sido concluída
- **THEN** `aula01_conteudo.txt` e `estadoAulas["01"]` permanecem em disco
- **AND** a requisição seguinte pula a aula 1

#### Scenario: Log identifica onde parou
- **WHEN** o cliente desconecta durante `GET /api/conteudo`
- **THEN** o log registra a aula em que parou e há quanto tempo a rota estava aberta
