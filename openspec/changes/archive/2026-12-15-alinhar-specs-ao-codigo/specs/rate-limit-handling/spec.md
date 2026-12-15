# Spec Delta

## MODIFIED Requirements

### Requirement: Sem retry silencioso do SDK e sem pausa fixa
O cliente OpenAI SHALL ser criado com `maxRetries: 0`: retentativa do SDK é
invisível, não cancelável e não contabilizada no orçamento, e some do log.

As pausas **fixas** de 4 s entre aulas em geração, aplicação de melhorias e
realinhamento SHALL ser removidas depois de o helper estar aplicado nesses pontos.
Isso SHALL NOT ser lido como proibição de qualquer pausa: a geração de conteúdo
mantém uma pausa **configurável** entre aulas (`CONTEUDO_PAUSA_MS`, padrão 2 s),
que é requisito de `correcoes-aulas-delay` e pode ser zerada por configuração. O
que saiu foi o número fixo embutido no código, não o espaçamento entre aulas.

#### Scenario: Aulas consecutivas sem limite atingido
- **WHEN** duas aulas são geradas em sequência sem 429
- **THEN** a segunda não espera nenhuma pausa fixa de 4 s
- **THEN** o único espaçamento aplicado é o configurável de `correcoes-aulas-delay`, zerável por configuração

#### Scenario: Pausa configurável não é retentativa disfarçada
- **WHEN** `CONTEUDO_PAUSA_MS` está no padrão
- **THEN** a pausa entre aulas é visível no log da etapa e abortável junto com ela
