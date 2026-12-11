## MODIFIED Requirements

### Requirement: Geração em duas passadas
O sistema SHALL gerar cada aula em duas passadas: primeiro um roteiro em JSON com as seções planejadas (um bloco por objetivo, mais síntese e referências) e meta de palavras por seção; depois a redação de cada seção em chamada própria em streaming, recebendo o dossiê de fontes, o resumo das seções já escritas e o mapa das demais aulas. A meta de palavras de cada seção SHALL ser declarada ao modelo como **faixa**, com piso e teto, e o teto de saída da chamada SHALL ser derivado do teto dessa faixa — nunca um valor fixo escolhido independentemente dela.

O piso da faixa SHALL ser derivado do mesmo fator que a verificação de completude usa para reprovar uma seção curta. Pedir só o teto e cobrar o piso é contradição: em 10/12/2026 o prompt mandava escrever "no máximo 4.500 palavras" e a verificação reprovava abaixo de 3.600, e as 20 aulas do curso terminaram marcadas curtas com o modelo tendo obedecido ao que lhe foi pedido.

O teto SHALL continuar sendo o único valor a dimensionar o orçamento de saída: derivar o orçamento do piso devolveria o problema que a derivação pela meta resolveu.

#### Scenario: Aula gerada por seções
- **WHEN** a Etapa 5 gera uma aula
- **THEN** ocorre uma chamada de roteiro e uma chamada por seção planejada, e o texto final contém todas as seções

#### Scenario: Roteiro inválido
- **WHEN** o JSON do roteiro não é válido após 1 retentativa
- **THEN** a aula é gerada em passada única e submetida à verificação de completude

#### Scenario: Meta declarada como faixa, não só como limite
- **WHEN** o prompt de uma seção é montado
- **THEN** a meta aparece como faixa, com piso e teto explícitos
- **AND** o piso é apresentado como obrigatório, não como sugestão

#### Scenario: O piso pedido é o mesmo que a verificação cobra
- **WHEN** o prompt de uma seção declara o piso da faixa
- **THEN** esse piso é igual ao mínimo que a verificação de completude exige para não marcar a seção como curta

#### Scenario: Teto da chamada deriva da meta da seção
- **WHEN** duas seções da mesma aula têm metas diferentes
- **THEN** cada chamada recebe um teto de saída proporcional ao teto da sua própria faixa

### Requirement: Meta do roteiro expressa por objetivo
O prompt do roteiro SHALL apresentar a meta de palavras como meta de **cada**
seção de objetivo, e não como total da aula distribuído entre as seções, em
coerência com o dimensionamento por objetivo de aprendizagem. A meta SHALL ser
apresentada como faixa, com piso e teto, pela mesma razão que vale na redação
da seção.

O teto padrão SHALL estar dentro do que o modelo de redação entrega por chamada,
medido, e a medição que o sustenta SHALL estar registrada junto da constante.
Um teto fora de alcance não produz texto maior: produz aula reprovada e chamadas
de expansão gastas à toa.

A meta de prosa SHALL descontar os artefatos de exemplo que a seção se
compromete a entregar. O artefato não é texto extra: ele sai do mesmo total que
o modelo escreve numa chamada, e a verificação de completude mede só a prosa.
Medido em 11/12/2026: com 2 artefatos por seção, o total de 1.192 palavras se
repartiu em 892 de prosa e 296 de artefato, e 88% das seções foram reprovadas
pela prosa que os artefatos consumiram.

#### Scenario: Meta apresentada por seção
- **WHEN** o prompt do roteiro é montado com uma meta de palavras
- **THEN** o texto declara essa meta como sendo de cada seção de objetivo
- **AND** declara piso e teto, não um número aproximado

#### Scenario: Teto padrão cabe na entrega medida
- **WHEN** o teto padrão por objetivo é lido da configuração ou do código
- **THEN** ele não excede o total que o modelo entrega por chamada, registrado na medição

#### Scenario: Mais artefatos, menos prosa pedida
- **WHEN** a quantidade de exemplos por seção aumenta
- **THEN** a meta de prosa da seção de objetivo diminui na proporção do que os
  artefatos consomem
- **AND** o sistema avisa uma vez que limitou o teto configurado na medição

### Requirement: Peso da consolidação não paga pelos artefatos
A meta da síntese e do quadro sinótico SHALL ser derivada da capacidade de prosa de uma chamada **sem** reserva de artefato, e não da meta já descontada da seção de objetivo. Essas seções não carregam artefato de exemplo: fazer o desconto alcançá-las encurta texto que o modelo escreveria.

Medido em 11/12/2026: com o peso aplicado sobre a meta do objetivo, as duas seções pediam 675 palavras e entregavam 676 — presas ao teto —, enquanto sem teto entregavam ~1.018.

#### Scenario: Seção de objetivo com artefatos, consolidação sem
- **WHEN** a aula pede artefatos de exemplo nas seções de objetivo
- **THEN** a meta da síntese e do quadro sinótico não é reduzida por esses artefatos

#### Scenario: A consolidação continua pedindo menos que o objetivo
- **WHEN** as metas de uma aula são calculadas sobre a mesma base
- **THEN** a meta da síntese e do quadro sinótico é menor que a da seção de objetivo

## ADDED Requirements

### Requirement: Meta inalcançável é denunciada, não perseguida em silêncio
O sistema SHALL avisar, na tela e no log, quando a maioria das seções de uma aula voltar curta, indicando que a meta configurada está acima do que o modelo entrega e nomeando o parâmetro que a controla. O aviso SHALL sair uma vez por geração, não uma vez por aula.

A passada de expansão existe para a seção que saiu curta por acaso. Quando ela dispara em quase todas, o que está errado é a meta — e o sistema gasta uma chamada extra por seção sem nenhuma chance de sucesso. Em 10/12/2026 isso rodou em 108 das 127 seções de um curso, dobrando o custo da etapa, e nada na tela disse ao usuário o que estava acontecendo.

#### Scenario: Maioria das seções curta
- **WHEN** metade ou mais das seções de uma aula é reprovada por tamanho
- **THEN** a tela recebe um aviso dizendo que a meta está acima do que o modelo entrega
- **AND** o aviso nomeia o parâmetro que controla a meta

#### Scenario: Poucas seções curtas não acusam a meta
- **WHEN** menos da metade das seções de uma aula é reprovada por tamanho
- **THEN** nenhum aviso de meta desalinhada é emitido
- **AND** a passada de expansão roda normalmente

#### Scenario: O aviso não se repete a cada aula
- **WHEN** a condição se repete em várias aulas da mesma geração
- **THEN** o aviso é emitido uma única vez
