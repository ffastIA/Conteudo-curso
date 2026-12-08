# Spec Delta

## MODIFIED Requirements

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
