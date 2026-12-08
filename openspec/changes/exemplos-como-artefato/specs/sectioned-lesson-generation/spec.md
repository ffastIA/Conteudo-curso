# Spec Delta

## ADDED Requirements

### Requirement: Quantidade e escopo de exemplos escolhidos pelo criador do curso
O sistema SHALL oferecer, na Etapa 5, um controle de escolha única para o escopo
dos exemplos (`por objetivo` ou `por aula`) e um seletor de quantidade de 0 a 3,
com padrão `por objetivo` e `1`. As duas opções SHALL ser persistidas na
configuração do projeto e restauradas ao reabri-lo. A quantidade `0` SHALL
preservar o comportamento anterior à mudança: a subseção de exemplos práticos
continua sendo produzida em prosa, sem artefatos numerados.

#### Scenario: Padrão de um projeto novo
- **WHEN** a Etapa 5 é exibida sem escolha prévia
- **THEN** o escopo vem marcado como `por objetivo` e a quantidade como 1

#### Scenario: Escolha exclusiva
- **WHEN** o usuário marca um escopo
- **THEN** o outro é desmarcado

#### Scenario: Persistência
- **WHEN** o projeto é salvo e reaberto
- **THEN** o escopo e a quantidade escolhidos são restaurados

#### Scenario: Quantidade zero
- **WHEN** a quantidade escolhida é 0
- **THEN** nenhuma instrução de artefato numerado é enviada ao modelo e a
  contagem de palavras da seção é idêntica à do comportamento anterior

### Requirement: Artefato de exemplo delimitado e contável
O sistema SHALL instruir o modelo a produzir cada exemplo como um bloco
delimitado por um cabeçalho `#### Exemplo N` dentro da subseção de exemplos
práticos, e SHALL contar esses blocos mecanicamente. O delimitador SHALL ser
independente do domínio do curso, servindo a algoritmo, receita, procedimento ou
qualquer outro artefato que o aluno acompanhe.

#### Scenario: Exemplos pedidos ao modelo
- **WHEN** uma seção deve conter N exemplos, com N maior que zero
- **THEN** o prompt da seção exige N blocos `#### Exemplo N`

#### Scenario: Contagem dos artefatos presentes
- **WHEN** o texto de uma seção contém blocos `#### Exemplo N`
- **THEN** o sistema conta quantos existem, sem depender de cercas de código

### Requirement: Artefato não penaliza a extensão da seção
O sistema SHALL excluir os blocos de exemplo da contagem de palavras usada para
decidir se uma seção ficou curta, e SHALL preservar nessa contagem o restante da
subseção de exemplos práticos. A passada de expansão NÃO SHALL acrescentar
exemplos além da quantidade declarada para a seção.

#### Scenario: Seção rica em exemplo não é marcada curta por causa deles
- **WHEN** uma seção atinge a meta em prosa e contém blocos de exemplo
- **THEN** ela não é marcada `curta`

#### Scenario: Prosa da subseção continua contando
- **WHEN** a subseção de exemplos práticos contém prosa fora dos blocos
  numerados
- **THEN** essa prosa continua contando para a meta da seção

### Requirement: Orçamento de saída cobre os exemplos
O sistema SHALL incluir a parcela de exemplos no orçamento de saída de cada
chamada, de modo que `metaDeProsa + exemplos × palavrasPorExemplo` nunca exceda
o que cabe no teto do modelo. Quando a soma exceder, o sistema SHALL reduzir a
meta de prosa e registrar que limitou.

#### Scenario: Soma dentro do teto
- **WHEN** a meta de prosa e a parcela de exemplos somadas cabem no teto
- **THEN** a meta de prosa é aplicada sem redução

#### Scenario: Soma acima do teto
- **WHEN** a soma excede o que cabe no teto do modelo
- **THEN** a meta de prosa é reduzida para que a soma caiba, e isso é registrado

### Requirement: Distribuição dos exemplos por escopo
O sistema SHALL atribuir a quantidade escolhida a cada seção de objetivo quando
o escopo for `por objetivo`, sem consultar o modelo. Quando o escopo for `por
aula`, o roteiro SHALL declarar quantos exemplos cada seção recebe, e o sistema
SHALL recusar o roteiro cuja soma divergir da quantidade escolhida, guiando a
retentativa com o total declarado e o esperado. Um roteiro sem o campo de
exemplos NÃO SHALL ser recusado por essa razão.

#### Scenario: Escopo por objetivo
- **WHEN** o escopo é `por objetivo` com quantidade N
- **THEN** cada seção de objetivo recebe N exemplos e o roteiro não é consultado
  a respeito

#### Scenario: Escopo por aula com soma correta
- **WHEN** o escopo é `por aula` com quantidade N e o roteiro distribui N
  exemplos entre as seções
- **THEN** o roteiro é aceito

#### Scenario: Escopo por aula com soma divergente
- **WHEN** o roteiro distribui um total diferente de N
- **THEN** o roteiro é recusado e a retentativa informa ao modelo o total
  declarado e o esperado

#### Scenario: Roteiro de projeto anterior
- **WHEN** o roteiro não traz o campo de exemplos
- **THEN** ele é aceito e a distribuição segue o escopo configurado

### Requirement: Verificação mecânica dos exemplos declarados
O sistema SHALL comparar, por seção, a quantidade de blocos de exemplo
presentes com a quantidade declarada para aquela seção. A seção que não
entregar os exemplos declarados SHALL ser rebaixada ao estado `curta`, e NÃO ao
estado `incompleta`: incompleta designa saída quebrada e bloqueia as etapas
seguintes, enquanto exemplo faltando é ambição declarada e não alcançada. A
passada de expansão SHALL ser disparada também para essas seções, pedindo os
artefatos que faltam.

#### Scenario: Exemplos faltando
- **WHEN** uma seção declara 2 exemplos e o texto contém 1
- **THEN** a aula é marcada `curta`, a seção entra na lista de seções sem
  exemplos, e nenhum motivo de incompletude é registrado

#### Scenario: Expansão pede o artefato que falta
- **WHEN** uma seção declarou mais exemplos do que entregou
- **THEN** o prompt de expansão informa quantos faltam e quantos existem

#### Scenario: Seção sem exemplos declarados
- **WHEN** uma seção declara 0 exemplos
- **THEN** a ausência de blocos de exemplo não altera o estado da aula
