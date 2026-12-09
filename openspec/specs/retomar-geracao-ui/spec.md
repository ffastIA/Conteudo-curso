# retomar-geracao-ui Specification

## Purpose

Exibir um botão "↻ Retomar geração" na Etapa 5 quando há aulas já persistidas em disco
mas a geração foi interrompida (por queda de conexão ou restart do servidor), permitindo
ao usuário retomar explicitamente sem risco de regenerar aulas já completas e sem precisar
entender o estado interno do sistema.

## Requirements

### Requirement: Banner de retomada de geração
A UI SHALL exibir um banner com botão "↻ Retomar geração" na Etapa 5 quando `estadoAulas`
contém pelo menos uma aula com estado `completa` ou `curta`, a geração não está ativa no
momento e o banner de conclusão (`bannerDone`) não está ativo. O botão SHALL chamar
`executarConteudo({})` ao ser clicado (sem `refazer`), de forma que o servidor pule as
aulas já completas e gere apenas as pendentes.

#### Scenario: Banner exibido após restart com aulas parcialmente geradas
- **WHEN** o servidor é reiniciado e o usuário recarrega a Etapa 5
- **AND** `estadoAulas` restaurado contém 3 aulas completas de um total de 8
- **AND** a geração não está em andamento
- **THEN** o banner "↻ Retomar geração" é exibido acima dos botões da Etapa 5

#### Scenario: Clicar em retomar inicia geração das aulas pendentes
- **WHEN** o usuário clica no botão "↻ Retomar geração"
- **THEN** `executarConteudo({})` é chamado sem `refazer`
- **AND** o servidor restaura `estadoAulas` do `projeto.json` e pula as aulas já completas
- **AND** apenas as aulas pendentes são geradas

#### Scenario: Banner oculto quando bannerDone está ativo
- **WHEN** a geração foi concluída com sucesso em sessão anterior e `bannerDone` está ativo
- **THEN** o banner "↻ Retomar geração" não é exibido

#### Scenario: Banner oculto durante geração ativa
- **WHEN** a geração está em andamento (botão "Gerar" desabilitado)
- **THEN** o banner "↻ Retomar geração" não é exibido

### Requirement: Reconexão automática com teto após queda de conexão
`streamSSE` SHALL aceitar uma opção de reconexão. Quando a conexão SSE cair
(`onerror` do `EventSource`) e a etapa tiver reconexão habilitada, o cliente
SHALL encerrar o spinner da linha pendente, avisar o usuário no log, esperar
com backoff crescente e refazer a chamada, até um número máximo de tentativas.

O backoff SHALL crescer de 2 s, dobrando a cada tentativa, com teto de 30 s. O
contador SHALL contar falhas **consecutivas** e SHALL ser zerado assim que a
nova conexão receber o primeiro evento, de modo que uma geração longa com
quedas espaçadas não esgote o teto.

Esgotadas as tentativas, o cliente SHALL registrar erro com orientação, chamar
`onError` e parar — SHALL NOT continuar tentando indefinidamente. A orientação
SHALL ser a da etapa que abriu o stream: só a Etapa 5 tem "↻ Retomar geração"
para oferecer.

A reconexão SHALL valer também para a pré-visualização de aula, que refaz a
mesma aula do início por não gravar nada no projeto. A reconexão SHALL NOT
repetir a confirmação de orçamento nem limpar o log da etapa: o usuário já
autorizou aquela execução.

#### Scenario: Queda durante a geração é retomada sozinha
- **WHEN** a conexão cai durante a Etapa 5 e ainda há tentativas disponíveis
- **THEN** o log exibe aviso informando a espera e o número da tentativa
- **AND** a chamada é refeita após a espera
- **AND** o spinner da última linha de progresso é encerrado

#### Scenario: Queda durante a pré-visualização é retomada sozinha
- **WHEN** a conexão cai durante a pré-visualização de uma aula e ainda há tentativas
- **THEN** a mesma aula é refeita do início, sem reabrir a escolha da aula-modelo
- **AND** o orçamento não é reconfirmado e o log da prévia continua

#### Scenario: Backoff cresce e satura
- **WHEN** quedas consecutivas ocorrem
- **THEN** as esperas são 2 s, 4 s, 8 s, 16 s e 30 s, sem ultrapassar 30 s

#### Scenario: Contador zera ao reconectar com sucesso
- **WHEN** uma reconexão recebe o primeiro evento do servidor
- **THEN** o contador de falhas consecutivas volta a zero
- **AND** uma queda posterior recomeça o backoff em 2 s

#### Scenario: Teto esgotado para e devolve o controle
- **WHEN** o número máximo de tentativas consecutivas é atingido
- **THEN** o log exibe erro com orientação ao usuário
- **AND** `onError` é chamado
- **AND** nenhuma nova tentativa é feita

#### Scenario: Decisão pendente não é descartada na queda
- **WHEN** o servidor emite `disjuntor` ou `pausado_orcamento` e a conexão cai em seguida
- **THEN** a decisão pendente é tratada, em vez de descartada silenciosamente

### Requirement: Parâmetros normalizados na retomada da geração de conteúdo
Ao refazer a chamada de `GET /api/conteudo` por reconexão, o cliente SHALL
normalizar os parâmetros, SHALL NOT repeti-los como estavam:

- chamada original sem parâmetros: a retomada SHALL pedir sem parâmetros, para
  que o servidor pule as aulas já completas;
- chamada original com `refazer`: a retomada SHALL NOT enviar `refazer`, porque
  `?refazer=1` zera `estadoAulas` no servidor e recomeçaria o curso do zero — a
  intenção de refazer já foi cumprida na primeira conexão;
- chamada original com lista de aulas alvo: a retomada SHALL pedir apenas as
  aulas da lista que ainda não ficaram prontas, porque com alvo definido o
  servidor não aplica `aulaJaCompleta`;
- chamada original com lista de aulas alvo inteiramente pronta: a retomada SHALL
  NOT refazer a chamada. Pedir sem parâmetros equivaleria a "gere tudo que não
  está completo" e colocaria na fila aulas que o usuário não pediu nesta rodada —
  com gasto real de API. A UI SHALL encerrar a etapa informando que não há o que
  retomar, reabilitando o botão e reavaliando o banner de retomada.

#### Scenario: Retomada de geração normal
- **WHEN** a geração foi iniciada sem parâmetros e a conexão cai
- **THEN** a retomada chama `GET /api/conteudo` sem `refazer` e sem lista de aulas

#### Scenario: Retomada após "Refazer tudo" não recomeça do zero
- **WHEN** a geração foi iniciada com `refazer` e cai na aula 7 de 20
- **THEN** a retomada NÃO envia `refazer`
- **AND** as aulas 1 a 6, já regeneradas, são preservadas e puladas

#### Scenario: Retomada de regeneração de aulas específicas
- **WHEN** a geração foi iniciada para as aulas 3, 7 e 9, a aula 3 ficou pronta e a conexão caiu
- **THEN** a retomada pede apenas as aulas 7 e 9

#### Scenario: Lista alvo inteiramente pronta não dispara geração do curso
- **WHEN** a geração foi iniciada para as aulas 3 e 7, as duas ficaram prontas e a conexão caiu antes do evento `done`
- **THEN** nenhuma nova chamada de `GET /api/conteudo` é feita
- **AND** o log informa que não há o que retomar
- **AND** o botão da Etapa 5 é reabilitado com os selos e o banner atualizados

### Requirement: Um único stream de geração por vez
O cliente SHALL rastrear o `EventSource` ativo da Etapa 5 e SHALL recusar
iniciar um novo stream enquanto houver um em andamento. Isso SHALL cobrir tanto
o clique manual no botão quanto a reconexão automática, impedindo dois streams
concorrentes escrevendo no mesmo painel de log.

#### Scenario: Clique durante geração ativa é ignorado
- **WHEN** a geração está em andamento e o botão da Etapa 5 é acionado
- **THEN** nenhum segundo `EventSource` é aberto

#### Scenario: Clique durante modal de decisão não duplica o stream
- **WHEN** o modal de decisão do disjuntor está aberto, o botão já foi reabilitado e o usuário clica nele
- **THEN** nenhum segundo stream é iniciado

### Requirement: Caminho de retomada visível após falha definitiva
A UI SHALL, ao terminar a geração em erro definitivo — evento `error` ou teto
de reconexões esgotado —, além de reabilitar o botão da Etapa 5, reavaliar o
banner "↻ Retomar geração" e os selos de estado por aula, de modo que o usuário
veja o progresso real e o caminho de retomada. O banner SHALL NOT permanecer
oculto por ter sido escondido no início da geração.

O estado por aula SHALL ser buscado no servidor (`GET /api/aulas`, que passa a
devolver `estadoAulas`), porque uma queda não chega a emitir `done` e o cliente
não tem como saber quantas aulas o servidor concluiu. Com o servidor
inacessível, a UI SHALL cair para o estado que já conhece, sem erro adicional.

#### Scenario: Banner volta após queda definitiva
- **WHEN** a geração cai depois de concluir 6 de 20 aulas e as reconexões se esgotam
- **THEN** o botão da Etapa 5 é reabilitado
- **AND** o banner "↻ Retomar geração" é exibido
- **AND** os selos de estado mostram as 6 aulas concluídas

#### Scenario: Estado vem do servidor quando não houve `done`
- **WHEN** a geração cai sem emitir `done` e o cliente ainda não tinha estado por aula
- **THEN** a UI consulta `GET /api/aulas` e mostra as aulas concluídas em disco

#### Scenario: Spinner não fica girando após a falha
- **WHEN** a geração termina em erro definitivo com uma linha de progresso pendente
- **THEN** o spinner dessa linha é encerrado
