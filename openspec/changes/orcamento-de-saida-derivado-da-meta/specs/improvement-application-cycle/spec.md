# Spec Delta

## ADDED Requirements

### Requirement: Reescrita integral só quando couber no orçamento
O sistema SHALL determinar, antes de montar o prompt de `aplicarMelhoriasSkill`, se uma reescrita integral da aula caberia no orçamento de saída disponível, usando a contagem de palavras do texto atual, o fator de conversão e a margem. Quando não couber, o prompt SHALL ser montado **sem** a autorização de reescrita integral, obrigando o formato de patch por seção.

#### Scenario: Aula curta mantém a opção de reescrita integral
- **WHEN** a aula atual cabe no orçamento mesmo considerando expansão
- **THEN** o prompt inclui a autorização de reescrita integral para melhorias estruturais, como hoje

#### Scenario: Aula longa força patch por seção
- **WHEN** a aula atual não caberia no orçamento de saída numa reescrita integral
- **THEN** o prompt é montado sem a autorização de reescrita integral, e o modelo só pode devolver blocos `<<<SECAO:>>>`

#### Scenario: A decisão é tomada antes da chamada, não depois
- **WHEN** o sistema decide qual forma de prompt usar
- **THEN** a decisão é determinística, baseada em contagem de palavras e no orçamento, e ocorre antes de qualquer token ser gasto
