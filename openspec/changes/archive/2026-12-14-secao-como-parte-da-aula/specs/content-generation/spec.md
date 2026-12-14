# Spec Delta

## ADDED Requirements

### Requirement: Orientações do instrutor têm escopo de aula
O bloco `## Orientações do Instrutor` SHALL ser injetado **uma única vez** em
cada prompt (hoje `secaoConteudoSkill` o injeta duas vezes no mesmo `user`).
Quando o prompt gerar uma seção e não a aula inteira, o bloco SHALL declarar que
as orientações descrevem a **aula completa** e que qualquer elemento de abertura
ou fechamento pedido nelas aparece uma única vez na aula, na seção indicada
pelas regras estruturais. A nota de escopo SHALL ser invariante entre as seções
da mesma aula, para não quebrar o prefixo estável do prompt. O texto livre do
instrutor SHALL NOT ser reescrito nem filtrado.

#### Scenario: Orientações aparecem uma única vez no prompt da seção
- **WHEN** `secaoConteudoSkill` é chamada com `orientacoes` preenchido
- **THEN** o prompt `user` contém exatamente uma ocorrência de "## Orientações do Instrutor"

#### Scenario: Nota de escopo acompanha a seção
- **WHEN** `secaoConteudoSkill` é chamada com `orientacoes` preenchido
- **THEN** o bloco informa que as orientações valem para a aula inteira, não para a seção isolada

#### Scenario: Orientação de fechamento não se repete por seção
- **WHEN** as orientações pedem um elemento de fechamento (por exemplo "termine com uma Dica de Ouro")
- **THEN** o prompt da seção de síntese traz a obrigação
- **AND** o prompt de cada seção de conteúdo traz a proibição correspondente

#### Scenario: Sem orientações o prompt não muda
- **WHEN** `secaoConteudoSkill` é chamada com `orientacoes` vazio ou ausente
- **THEN** nenhum bloco "## Orientações do Instrutor" é incluído
- **AND** nenhuma nota de escopo de orientações é incluída
