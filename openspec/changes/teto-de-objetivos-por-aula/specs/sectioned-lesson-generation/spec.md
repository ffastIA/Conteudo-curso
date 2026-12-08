# Spec Delta

## ADDED Requirements

### Requirement: Teto de objetivos por aula
O sistema SHALL limitar o número de seções de objetivo do roteiro a um teto
configurável (`MAX_OBJETIVOS_POR_AULA`, padrão 12), contando apenas as seções de
tipo `conteudo` — a síntese e o quadro sinótico NÃO contam nesse limite. O teto
SHALL ser declarado ao modelo no prompt do roteiro, e não apenas conferido depois
da resposta. Independentemente do valor configurado, o sistema SHALL recusar um
roteiro cujo número bruto de seções exceda um limite absoluto não configurável,
tratando-o como resposta degenerada.

#### Scenario: Aula no teto, com síntese e quadro sinótico
- **WHEN** o roteiro declara exatamente o número máximo de objetivos, mais uma
  síntese e um quadro sinótico
- **THEN** o roteiro é aceito, ainda que o total de seções exceda o teto

#### Scenario: Objetivos acima do teto
- **WHEN** o roteiro declara mais seções de objetivo que o teto configurado
- **THEN** o roteiro é recusado

#### Scenario: Teto declarado ao modelo
- **WHEN** o prompt do roteiro é montado
- **THEN** ele informa o número máximo de seções de objetivo e que síntese e
  quadro sinótico não contam nesse limite

#### Scenario: Resposta degenerada
- **WHEN** o roteiro traz um número de seções acima do limite absoluto
- **THEN** ele é recusado mesmo que o teto configurado seja maior que esse número

### Requirement: Retentativa guiada do roteiro
O sistema SHALL guiar a retentativa de um roteiro recusado por exceder o teto de
objetivos, informando ao modelo quantas seções de objetivo ele declarou e qual é
o máximo, e instruindo-o a agrupar objetivos correlatos sem descartar nenhum. A
retentativa de um roteiro recusado por formato inválido NÃO SHALL receber essa
correção.

#### Scenario: Excesso corrigido na segunda tentativa
- **WHEN** o primeiro roteiro excede o teto e o segundo respeita o limite
- **THEN** a aula é gerada por seções, sem cair na passada única, e o segundo
  prompt contém o número declarado na tentativa anterior e o máximo

#### Scenario: Primeira tentativa sem correção
- **WHEN** o primeiro roteiro de uma aula é solicitado
- **THEN** o prompt não menciona tentativa anterior

#### Scenario: Aviso ao desistir por excesso de objetivos
- **WHEN** o roteiro excede o teto nas duas tentativas
- **THEN** o aviso enviado ao cliente nomeia o número de objetivos, o limite, o
  parâmetro que o controla e que a aula sairá em passada única

### Requirement: Meta do roteiro expressa por objetivo
O prompt do roteiro SHALL apresentar a meta de palavras como meta de **cada**
seção de objetivo, e não como total da aula distribuído entre as seções, em
coerência com o dimensionamento por objetivo de aprendizagem.

#### Scenario: Meta apresentada por seção
- **WHEN** o prompt do roteiro é montado com uma meta de palavras
- **THEN** o texto declara essa meta como sendo de cada seção de objetivo
