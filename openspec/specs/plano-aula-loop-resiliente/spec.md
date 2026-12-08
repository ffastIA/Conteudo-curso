# plano-aula-loop-resiliente Specification

## Purpose

Loop de geração do plano de aula tolerante a falhas individuais por aula. Uma falha em uma aula não interrompe a geração das aulas seguintes; o consolidado final só é gravado quando todas as aulas estão prontas.

## Requirements

### Requirement: Falha por aula não interrompe o loop
O endpoint `GET /api/plano-aula` MUST capturar exceções lançadas por `gerarComContinuacao` individualmente para cada aula, enviar um evento SSE `progress` de aviso, e prosseguir para a aula seguinte sem encerrar o handler.

#### Scenario: Stall esgotado em uma aula do meio
- **WHEN** `gerarComContinuacao` lança `STALL_EXHAUSTED` na aula 43 de 60
- **THEN** o endpoint emite `progress` com mensagem de aviso para a aula 43 e inicia a geração da aula 44 normalmente

#### Scenario: Erro transitório não recuperável em uma aula
- **WHEN** `gerarComContinuacao` lança um erro não relacionado a stall em uma aula
- **THEN** o endpoint emite `progress` com a mensagem de erro da aula e continua para a próxima

#### Scenario: Disconnect do cliente durante falha de aula
- **WHEN** `clientCtx.disconnected` é `true` no momento de capturar o erro de uma aula
- **THEN** o loop é interrompido com `break` (comportamento de disconnect, não de skip)

### Requirement: Consolidado gravado apenas quando todas as aulas estão prontas
O endpoint `GET /api/plano-aula` MUST verificar que todos os arquivos `plano_aula{NN}.txt` existem **e têm conteúdo não vazio** antes de chamar `persistStage`, e MUST omitir a consolidação e limpeza do manifesto quando qualquer arquivo estiver ausente ou vazio. Uma resposta cortada por limite de tokens MUST NOT ser gravada no `.txt` oficial da aula.

#### Scenario: Todas as aulas geradas com sucesso
- **WHEN** o loop termina sem aulas faltando (todos os `plano_aula{NN}.txt` existem e têm conteúdo)
- **THEN** `persistStage` é chamado, o manifesto e arquivos individuais são removidos, e o evento `done` é enviado sem o campo `incompleto`

#### Scenario: Pelo menos uma aula falhou
- **WHEN** o loop termina com um ou mais `plano_aula{NN}.txt` ausentes
- **THEN** `persistStage` NÃO é chamado, o manifesto e os arquivos individuais são preservados em disco, e o evento `done` é enviado com `incompleto: true`

#### Scenario: Retomada automática na execução seguinte
- **WHEN** `/api/plano-aula` é chamado novamente após uma execução com `incompleto: true`
- **THEN** as aulas já geradas (arquivos existentes e não vazios) são puladas automaticamente e apenas as ausentes são regeradas

#### Scenario: Resposta cortada por limite de tokens
- **WHEN** a geração do plano de uma aula termina truncada (`truncada: true`)
- **THEN** o texto parcial é gravado em `plano_aula{NN}.txt.partial`, o `.txt` oficial NÃO é criado, o cliente recebe evento `warning` informando qual aula foi cortada, e a etapa não se declara concluída

#### Scenario: Arquivo vazio não conta como aula pronta
- **WHEN** um `plano_aula{NN}.txt` existe mas está vazio ou só com espaços
- **THEN** a aula é tratada como faltando: a etapa não consolida, e a execução seguinte a regenera
