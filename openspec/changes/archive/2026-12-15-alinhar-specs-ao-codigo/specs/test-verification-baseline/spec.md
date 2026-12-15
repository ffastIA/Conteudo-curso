# Spec Delta

## MODIFIED Requirements

### Requirement: Gate de cobertura executável e verde
O comando `npm run test:coverage` SHALL sair com código 0, com threshold global
de linhas de **70%** no `jest.config.js` — o valor em vigor, alcançado ao fim do
plano de 2026-10. Os degraus intermediários daquele plano (40%, depois 60%) não
valem mais e SHALL NOT aparecer como exigência: duas capabilities declarando
limiares diferentes deixam quem lê sem saber qual vale, e o único verificável é o
que está no `jest.config.js`.

#### Scenario: Gate passa no estado atual do repositório
- **WHEN** `npm run test:coverage` é executado na raiz do repositório
- **THEN** o processo termina com exit 0 e reporta cobertura global de linhas ≥ 70%

#### Scenario: O limiar da spec é o do arquivo de configuração
- **WHEN** o `jest.config.js` declara o threshold global de linhas
- **THEN** é esse o valor que esta capability exige, sem segundo limiar em outro requisito

## REMOVED Requirements

### Requirement: Cobertura acompanha o nível real
