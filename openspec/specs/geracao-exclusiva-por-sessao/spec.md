# geracao-exclusiva-por-sessao Specification

## Purpose

Garantir que uma sessão execute no máximo uma etapa geradora por vez. Duas
execuções simultâneas gravam nos mesmos arquivos do projeto e produzem um
resultado montado a partir das duas, sem sinal de erro e sem sinal de custo —
as aulas reaproveitadas de outra execução não são pagas de novo.

## Requirements

### Requirement: Uma etapa geradora em curso por sessão
O sistema SHALL permitir no máximo uma etapa geradora em curso por sessão e SHALL recusar qualquer chamada a uma rota SSE geradora enquanto outra estiver em curso na mesma sessão. A recusa SHALL seguir o contrato de `sse-error-contract`: status 200, `Content-Type: text/event-stream`, um único evento `{"type":"error","message":"<motivo>"}` e o encerramento do stream. A mensagem SHALL nomear a etapa que está em curso, para que o usuário saiba o que esperar terminar. As rotas cobertas SHALL ser `GET /api/qualidade`, `/api/ppc`, `/api/search`, `/api/curadoria/extrair`, `/api/curadoria/consolidar`, `/api/curadoria/pesquisa-complementar`, `/api/plano-ensino`, `/api/plano-aula`, `/api/pesquisa-modulos`, `/api/conteudo`, `/api/revisao-qualidade` e `/api/aplicar-melhorias/confirmar`.

#### Scenario: Segunda chamada da mesma etapa é recusada
- **WHEN** `GET /api/plano-aula` é chamado com uma execução de `/api/plano-aula` em curso na mesma sessão
- **THEN** a resposta tem status 200 e `Content-Type` contendo `text/event-stream`
- **AND** o corpo contém um único evento `error` nomeando a etapa em curso
- **AND** o stream é encerrado sem nenhum evento `progress`, `token` ou `done`
- **AND** nenhum arquivo da etapa é lido, gravado ou apagado

#### Scenario: Chamada de outra etapa também é recusada
- **WHEN** `GET /api/conteudo` é chamado com uma execução de `/api/plano-aula` em curso na mesma sessão
- **THEN** a chamada é recusada com evento `error` nomeando a etapa em curso

#### Scenario: Refazer do zero não escapa da trava
- **WHEN** `GET /api/plano-aula?refazer=1` é chamado com uma execução da mesma etapa em curso
- **THEN** a chamada é recusada **antes** de qualquer remoção do manifesto `plano_aula_progresso.json` ou dos arquivos `plano_aula{NN}.txt`

#### Scenario: Sessões diferentes não interferem entre si
- **WHEN** duas sessões distintas chamam a mesma rota geradora ao mesmo tempo
- **THEN** ambas prosseguem: a trava tem escopo de sessão

#### Scenario: Etapas em sequência não são bloqueadas
- **WHEN** uma etapa geradora termina e outra é chamada em seguida
- **THEN** a segunda prossegue normalmente

### Requirement: A trava é liberada no encerramento da resposta
O sistema SHALL liberar a trava da sessão no encerramento da resposta HTTP, e não em um bloco `finally` do handler. A liberação SHALL ocorrer em qualquer forma de término — conclusão normal, evento de erro, desconexão do cliente ou exceção que escape do handler — usando o mesmo gancho de encerramento de resposta já empregado por `clientAbort`. O sistema SHALL NOT exigir reinício do servidor para destravar uma etapa.

#### Scenario: Conclusão normal libera
- **WHEN** uma etapa geradora emite `done` e a resposta é encerrada
- **THEN** a trava é liberada e a chamada seguinte à mesma rota prossegue

#### Scenario: Exceção que escapa do handler libera
- **WHEN** o handler de uma rota geradora lança uma exceção não capturada e a resposta é encerrada pelo tratador de erro
- **THEN** a trava é liberada

#### Scenario: Cliente fecha a aba libera
- **WHEN** o usuário fecha a aba no meio de uma geração e a conexão cai
- **THEN** a trava é liberada e uma nova execução pode começar

#### Scenario: Reinício do servidor começa sem travas
- **WHEN** o servidor é reiniciado
- **THEN** nenhuma sessão tem etapa em curso, porque a trava vive apenas na sessão em memória

### Requirement: Conexão desconectada perde a posse da trava
O sistema SHALL conceder a trava a uma nova requisição quando a trava constar como pertencente a uma conexão já desconectada, em vez de recusar a nova requisição. Esta regra existe para preservar `retomar-geracao-ui`: a Etapa 5 refaz a mesma URL após uma queda de conexão, e recusar essa retomada por uma trava órfã transformaria uma queda recuperável em falha definitiva.

#### Scenario: Reconexão da Etapa 5 assume a trava
- **WHEN** a conexão de `GET /api/conteudo` cai e o cliente refaz a chamada após o backoff
- **AND** a trava ainda consta com a conexão anterior, que está desconectada
- **THEN** a nova requisição assume a trava e a geração continua de onde parou

#### Scenario: Conexão viva mantém a posse
- **WHEN** a conexão dona da trava está ativa e recebendo eventos
- **THEN** uma nova requisição à mesma rota é recusada

### Requirement: O cliente não oferece o segundo disparo
A interface SHALL desabilitar, enquanto uma etapa geradora está em curso, todos os botões que disparam uma geração — incluindo os botões de "refazer do zero" e de "retomar", e não apenas o botão principal de cada etapa. Os botões SHALL voltar a ficar habilitados no término da etapa, qualquer que seja o desfecho.

#### Scenario: Refazer do zero da Etapa 4 fica desabilitado
- **WHEN** a Etapa 4 está gerando
- **THEN** o botão "Refazer do zero" está desabilitado junto com o botão principal da etapa

#### Scenario: Desfecho de erro reabilita
- **WHEN** a etapa termina com evento `error`
- **THEN** os botões da etapa voltam a ficar habilitados

#### Scenario: Recusa pela trava reabilita
- **WHEN** uma chamada é recusada pela trava de etapa em curso
- **THEN** os botões da etapa recusada voltam a ficar habilitados, para que o usuário possa tentar depois
