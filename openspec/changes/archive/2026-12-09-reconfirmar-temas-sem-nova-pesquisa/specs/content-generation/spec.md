## MODIFIED Requirements

### Requirement: Divergência persistente devolve o curso à curadoria
O sistema SHALL encerrar `GET /api/plano-aula` com um evento SSE `aulas_nao_cabem` quando a divisão do curso divergir de `numAulas` em todas as tentativas, em vez de prosseguir com a quantidade errada ou falhar com `error`. O evento SHALL carregar a quantidade obtida, a quantidade exigida e, quando a curadoria tiver sido executada, a quantidade de temas aprovados em `sess.catalogoTemas`, de modo que a decisão apresentada ao usuário seja acionável. Encerrado o stream, a UI SHALL exibir um painel de decisão que leva à Etapa 2.5 (curadoria de temas) e SHALL informar que, alterada a seleção de temas, o plano de ensino precisa ser regerado antes de voltar à Etapa 4. O evento `aulas_nao_cabem` SHALL NOT substituir o contrato de `error`: recusas de pré-condição continuam usando `error`.

A orientação do painel SHALL corresponder ao sinal da divergência. Com MAIS aulas
do que a carga horária comporta, o excesso vem do plano de ensino e o painel SHALL
orientar a **retirar** um tema. Com MENOS aulas do que a carga comporta, o plano
cobre menos conteúdo do que o curso contratou e o painel SHALL orientar a
**acrescentar** um tema. O painel SHALL NOT afirmar que há temas demais para as
aulas disponíveis quando faltam aulas.

#### Scenario: Divisão não fecha e a curadoria foi executada
- **WHEN** todas as tentativas de `planLessons()` retornam 22 aulas para um curso de 20
- **AND** `sess.catalogoTemas` existe com temas selecionados
- **THEN** o servidor emite `{ type: 'aulas_nao_cabem', obtido: 22, esperado: 20, temasAprovados: <n> }` e encerra o stream
- **AND** a UI mostra um painel dizendo quantas aulas sobraram e quantos temas foram aprovados
- **AND** o painel oferece ir para a Etapa 2.5 para ajustar os temas

#### Scenario: Divisão não fecha sem curadoria executada
- **WHEN** a divergência persiste e `sess.catalogoTemas` está ausente
- **THEN** o evento é emitido sem o campo de temas aprovados
- **AND** o painel continua informando a divergência e o caminho da curadoria, sem inventar um número de temas

#### Scenario: Sobram aulas e o painel manda retirar tema
- **WHEN** a divisão persiste em 22 aulas para um curso de 20
- **THEN** o painel diz que sobram 2 aulas
- **AND** orienta a retirar um tema na Etapa 2.5

#### Scenario: Faltam aulas e o painel manda acrescentar tema
- **WHEN** a divisão persiste em 19 aulas para um curso de 20
- **THEN** o painel diz que falta 1 aula para fechar a carga horária
- **AND** orienta a acrescentar um tema na Etapa 2.5
- **AND** NÃO diz que há temas demais para as aulas disponíveis

#### Scenario: O painel explica a ordem das etapas
- **WHEN** o painel de decisão é exibido
- **THEN** ele declara que alterar a seleção na Etapa 2.5 exige regerar o plano de ensino (Etapa 3) antes de executar a Etapa 4 de novo

#### Scenario: O evento não é tratado como erro nem como conclusão
- **WHEN** o cliente recebe `aulas_nao_cabem`
- **THEN** o log da etapa NÃO é marcado como concluído e a Etapa 4 NÃO é marcada como feita
- **AND** o stream é fechado sem reconexão automática
- **AND** o botão da Etapa 4 volta a ficar habilitado

#### Scenario: Nenhum token é gasto no laço de aulas
- **WHEN** a divergência persiste
- **THEN** nenhuma chamada `plano-aula.aula` é feita à OpenAI nessa execução
