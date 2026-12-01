## MODIFIED Requirements

### Requirement: Plano de aula retomável
`/api/plano-aula` SHALL gravar `plano_aulaNN.txt` à medida que cada aula termina, consolidar `plano_de_aula.txt` e `.docx` apenas quando todas as aulas estiverem prontas, aplicar `max_tokens` e timeout de inatividade, e retomar de onde parou em uma nova execução. Quando a consolidação não puder ser feita (aulas faltando), SHALL enviar `done` com `incompleto: true`.

#### Scenario: Queda no meio
- **WHEN** o servidor cai após 4 de 10 aulas e a etapa é reiniciada
- **THEN** apenas as aulas 5 a 10 são geradas e o consolidado final contém as 10

#### Scenario: Aula falha com erro definitivo durante o loop
- **WHEN** `gerarComContinuacao` lança erro definitivo (ex. `STALL_EXHAUSTED`) na aula 43 de 60
- **THEN** as aulas 44 a 60 continuam sendo geradas, `done` é enviado com `incompleto: true`, e o manifesto e os arquivos individuais ficam em disco para permitir retomada

#### Scenario: Retomada após incompleto
- **WHEN** `/api/plano-aula` é chamado novamente após receber `done` com `incompleto: true`
- **THEN** as aulas já geradas são reaproveitadas e apenas as ausentes são regeradas; ao final, se todas estiverem completas, o consolidado é gravado normalmente
