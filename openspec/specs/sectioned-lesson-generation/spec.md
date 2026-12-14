# sectioned-lesson-generation Specification

## Purpose
TBD - created by archiving change conteudo-completo-por-secoes. Update Purpose after archive.
## Requirements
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

#### Scenario: Meta declarada como limite, não como alvo aproximado
- **WHEN** o prompt de uma seção é montado
- **THEN** a meta aparece como limite superior ("no máximo N palavras"), não como aproximação

#### Scenario: Teto da chamada deriva da meta da seção
- **WHEN** duas seções da mesma aula têm metas diferentes
- **THEN** cada chamada recebe um teto de saída proporcional ao teto da sua própria faixa

#### Scenario: Meta declarada como faixa, não só como limite
- **WHEN** o prompt de uma seção é montado
- **THEN** a meta aparece como faixa, com piso e teto explícitos
- **AND** o piso é apresentado como obrigatório, não como sugestão

#### Scenario: O piso pedido é o mesmo que a verificação cobra
- **WHEN** o prompt de uma seção declara o piso da faixa
- **THEN** esse piso é igual ao mínimo que a verificação de completude exige para não marcar a seção como curta

### Requirement: Continuação automática em truncamento
Quando uma seção terminar com `finish_reason: 'length'`, o sistema SHALL continuar a geração automaticamente por até 2 tentativas, também na geração inicial.

#### Scenario: Seção cortada
- **WHEN** uma seção termina com `finish_reason: 'length'`
- **THEN** uma continuação é solicitada e o texto resultante é concatenado

### Requirement: Aula incompleta nunca é aceita
Se após as continuações a aula continuar incompleta, o sistema SHALL marcá-la `incompleta` em `projeto.json`, gravar o texto parcial em `aulaNN_conteudo.partial.txt` (nunca no `.txt` oficial) e SHALL bloquear o avanço da Etapa 5 até a aula ser regenerada. O bloqueio SHALL cobrir também as rotas que produzem o entregável final, não apenas as etapas intermediárias.

#### Scenario: Continuação esgotada
- **WHEN** a segunda continuação ainda termina com `length`
- **THEN** o `.partial.txt` é gravado, o `.txt` oficial não é criado ou alterado e o avanço é bloqueado

#### Scenario: Entregável final bloqueado por aula incompleta
- **WHEN** `POST /api/finalizar-conteudo` é chamado com alguma aula marcada `incompleta`
- **THEN** a rota é recusada pelo mesmo gate das etapas intermediárias, e `conteudo_final.txt`/`conteudo_final.docx` não são escritos

#### Scenario: Export da Etapa 5 bloqueado por aula incompleta
- **WHEN** o export da Etapa 5 é solicitado com alguma aula marcada `incompleta`
- **THEN** a rota é recusada pelo gate, e nenhum `.docx` com conteúdo parcial é entregue ao usuário

#### Scenario: Rotas de diagnóstico e retomada continuam abertas
- **WHEN** há aula `incompleta` e o usuário consulta o estado das aulas ou recarrega o projeto
- **THEN** essas rotas respondem normalmente, porque são o que permite diagnosticar e retomar

### Requirement: Verificação mecânica de completude
O sistema SHALL verificar, independentemente do modelo, se todas as seções
planejadas estão presentes, se síntese e referências estão ao final, se não há
bloco de código ou lista abertos e se a contagem de palavras atinge o mínimo da
meta; abaixo do mínimo, uma passada de expansão SHALL refazer apenas as seções
curtas. A posição da síntese SHALL ser conferida pelo TIPO da seção, e não pelo
seu título, que é o critério com que o roteiro a colocou no fim — sob pena de as
duas verificações discordarem e condenarem uma aula correta pelo nome do fecho.
O evento de progresso da expansão SHALL dizer o que levou a seção de volta ao
modelo: prosa abaixo do mínimo, exemplos declarados e não entregues (ver
"Verificação mecânica dos exemplos declarados") ou as duas coisas.

#### Scenario: Seção ausente
- **WHEN** uma seção planejada não aparece no texto
- **THEN** a aula é marcada incompleta ou a seção é regenerada

#### Scenario: Síntese com nome escolhido pelo modelo
- **WHEN** a última seção é do tipo síntese mas tem título sem a palavra "síntese"
- **THEN** a aula fecha normalmente, porque a posição da síntese é conferida pelo
  tipo da seção — o mesmo critério que o roteiro usou para colocá-la no fim

#### Scenario: Seção curta
- **WHEN** uma seção tem menos palavras que o mínimo da meta
- **THEN** uma passada de expansão refaz somente essa seção
- **AND** o progresso informa que a seção está curta

#### Scenario: Seção na meta, sem o exemplo declarado
- **WHEN** uma seção atinge o mínimo de palavras mas entra na expansão por faltar exemplo
- **THEN** o progresso informa que faltam os exemplos declarados, e não que a seção está curta

### Requirement: Estado visível por aula
A UI SHALL mostrar por aula um selo de estado (`completa`, `curta`, `incompleta`) no lugar do aviso que hoje some do log.

#### Scenario: Aula incompleta
- **WHEN** a aula é marcada incompleta
- **THEN** a UI mostra o selo "incompleta" e o botão de regenerar

### Requirement: Localização do bloco de aula sem truncamento
`extractLessonBlock` SHALL localizar o bloco pelo número capturado no cabeçalho `# Aula N:` e SHALL falhar com mensagem clara quando o plano não tiver cabeçalhos, sem devolver `truncate(texto, 1500)`.

#### Scenario: Plano sem cabeçalhos
- **WHEN** o plano de aula não contém `# Aula N:`
- **THEN** a função falha com mensagem clara em vez de devolver o início do texto

### Requirement: Registro de geração e modelo configurável
O sistema SHALL registrar `finish_reason`, tokens de saída e palavras por aula em `scr/geracao_log.json` e SHALL permitir escolher o modelo de conteúdo por `OPENAI_CONTENT_MODEL`, com padrão `gpt-4o-mini`.

#### Scenario: Log de geração
- **WHEN** uma aula termina
- **THEN** `geracao_log.json` contém `finish_reason`, `completionTokens` e `palavras` dessa aula

### Requirement: Tipo da seção normalizado em fonte única
O sistema SHALL determinar o tipo de uma seção por uma única função pura,
`tipoDaSecao(secao)` em `conteudo-secoes.js`, que devolve `'sinótico'`,
`'sintese'` ou `'conteudo'` e SHALL NOT devolver `null`. A função SHALL usar
`secao.tipo` quando ele normalizar para um dos três valores e, quando o campo
estiver ausente ou fora do enum, SHALL deduzir o tipo do título (`ehSintese`
para a síntese, "quadro sinótico" para o sinótico). A ausência de tipo SHALL
significar seção de conteúdo, nunca síntese. O caso "aula inteira" (modo legado
`CONTEUDO_MODO=unico`) SHALL ser expresso pelo chamador passando `secao = null`,
e não por tipo ausente.

#### Scenario: Tipo explícito é respeitado
- **WHEN** a seção tem `tipo: "sinótico"`
- **THEN** `tipoDaSecao` devolve `'sinótico'`

#### Scenario: Tipo ausente é deduzido do título
- **WHEN** a seção tem título "Síntese da Aula" e nenhum campo `tipo`
- **THEN** `tipoDaSecao` devolve `'sintese'`

#### Scenario: Tipo fora do enum cai no título
- **WHEN** a seção tem `tipo: "teorica"` e título "Quadro Sinótico — Revisão da Aula Anterior"
- **THEN** `tipoDaSecao` devolve `'sinótico'`

#### Scenario: Seção comum sem tipo é seção de conteúdo
- **WHEN** a seção tem título "Fundamentos da Lógica" e nenhum campo `tipo`
- **THEN** `tipoDaSecao` devolve `'conteudo'`
- **AND** NÃO é tratada como síntese da aula

### Requirement: Posição garantida do Quadro Sinótico
`parseRoteiroAula(resposta, { primeiraAula })` SHALL garantir mecanicamente a
posição da seção sinótica, do mesmo modo que já garante a síntese ao final:
quando houver seção de tipo `sinótico`, ela SHALL ser a primeira do roteiro;
quando `primeiraAula` for verdadeiro, qualquer seção sinótica SHALL ser removida
(não há aula anterior a revisar). O parâmetro SHALL ser opcional, preservando o
comportamento das chamadas de um argumento. O tipo de cada seção devolvida SHALL
estar normalizado por `tipoDaSecao`.

#### Scenario: Sinótico fora de posição é movido para o início
- **WHEN** o roteiro devolve a seção sinótica na terceira posição
- **THEN** `parseRoteiroAula` a move para a primeira posição
- **AND** a síntese permanece ao final

#### Scenario: Primeira aula não tem Quadro Sinótico
- **WHEN** `parseRoteiroAula` recebe `{ primeiraAula: true }` e o roteiro traz uma seção sinótica
- **THEN** essa seção é removida do roteiro
- **AND** as demais seções permanecem na ordem original

#### Scenario: Tipo normalizado no roteiro devolvido
- **WHEN** o roteiro devolve uma seção com `tipo: "SINTESE"` ou sem `tipo`
- **THEN** a seção devolvida por `parseRoteiroAula` carrega o tipo normalizado por `tipoDaSecao`

### Requirement: A seção é escrita como parte de uma aula contínua
`secaoConteudoSkill` SHALL declarar no prompt que a chamada redige UMA seção de
uma aula contínua, sendo a aula a unidade didática e a seção um subconjunto
dela. O prompt SHALL instruir a NÃO recapitular a aula anterior (papel exclusivo
da seção de Quadro Sinótico), a NÃO apresentar nem encerrar a aula, a NÃO
anunciar a próxima aula e a continuar de onde as seções anteriores pararam sem
redefinir o que já foi definido. Esse bloco SHALL ficar no prefixo estável do
prompt, por ser invariante entre as seções da mesma aula, preservando o cache de
prompt. O servidor SHALL propagar o campo `tipo` do roteiro para o objeto de
seção entregue à skill.

#### Scenario: Prompt de seção declara o escopo
- **WHEN** `secaoConteudoSkill` é chamada para qualquer seção
- **THEN** o prompt `user` contém o bloco de escopo identificando a seção como parte de uma aula contínua

#### Scenario: Tipo chega à skill
- **WHEN** o roteiro planeja uma seção com `tipo: "sinótico"` e a geração por seções é executada
- **THEN** o objeto passado a `secaoConteudoSkill` em `secao` preserva `tipo: "sinótico"`

#### Scenario: Bloco de escopo não quebra o prefixo estável
- **WHEN** duas seções da mesma aula são montadas
- **THEN** o bloco de escopo é idêntico nas duas e permanece no prefixo compartilhado do prompt

### Requirement: Escopo dos elementos de fechamento por tipo de seção
`estruturaFixaBlock(ctx, secao)` e `orientacoesRegras(orientacoes, secao)` SHALL
decidir as regras pelo tipo devolvido por `tipoDaSecao`, e SHALL NOT tratar tipo
ausente como síntese. As regras SHALL ser:

- seção `conteudo`: "✅ Verificação de Aprendizagem" obrigatória ao final, com 2
  questões sobre o conteúdo desta seção; "💡 Dica de Ouro", "📌 Na Próxima Aula"
  e qualquer encerramento ou síntese da aula explicitamente proibidos;
- seção `sinótico`: nenhum dos três elementos, e proibição explícita dos três;
- seção `sintese` (e o caso aula inteira, `secao = null`): "✅ Verificação de
  Aprendizagem", "💡 Dica de Ouro" quando as orientações a pedirem, e
  "📌 Na Próxima Aula" referindo-se à aula seguinte do mapa do curso, omitida
  quando `ctx.index >= ctx.total - 1`.

`expandirSecaoSkill` SHALL receber as mesmas regras de escopo e o contexto de
posição da aula, para que a seção reescrita não perca nem invente elementos de
fechamento.

#### Scenario: Seção de conteúdo não fecha a aula
- **WHEN** `secaoConteudoSkill` é chamada para uma seção de tipo `conteudo`
- **THEN** o prompt exige "✅ Verificação de Aprendizagem"
- **AND** proíbe nominalmente "💡 Dica de Ouro" e "📌 Na Próxima Aula"

#### Scenario: Quadro Sinótico não recebe fechamentos nem subseções técnicas
- **WHEN** `secaoConteudoSkill` é chamada para a seção de tipo `sinótico`
- **THEN** o prompt pede um quadro resumo da aula anterior em tabela ou lista
- **AND** NÃO contém "### Fundamentação técnica"
- **AND** proíbe "✅ Verificação de Aprendizagem", "💡 Dica de Ouro" e "📌 Na Próxima Aula"

#### Scenario: Síntese encerra a aula
- **WHEN** `secaoConteudoSkill` é chamada para a seção de síntese de uma aula que não é a última do curso
- **THEN** o prompt exige "📌 Na Próxima Aula" referindo-se à aula seguinte

#### Scenario: Última aula do curso não anuncia próxima aula
- **WHEN** a síntese é gerada com `ctx.index === ctx.total - 1`
- **THEN** o prompt instrui a NÃO incluir "📌 Na Próxima Aula"

#### Scenario: Seção expandida mantém o escopo
- **WHEN** uma seção abaixo da meta é reescrita por `expandirSecaoSkill`
- **THEN** o prompt de expansão carrega as mesmas regras de escopo da seção original

### Requirement: Limpeza mecânica dos fechamentos fora de escopo
O sistema SHALL dispor de `limparFechamentosForaDeEscopo(secoes, { ultimaAula })`
em `conteudo-secoes.js`, função pura e idempotente que remove do texto de cada
seção os blocos de fechamento não permitidos para o tipo dela, do marcador até o
próximo cabeçalho (`##` ou `###`) ou o fim do texto. O reconhecimento do marcador
SHALL ser tolerante a negrito, caixa, acento e variação de emoji, e SHALL exigir
que o marcador esteja em início de linha, para não cortar menção em texto
corrido. A função SHALL devolver a lista do que removeu.

`gerarAulaPorSecoes` SHALL aplicá-la logo após o laço de seções, antes da
verificação de completude que seleciona as seções a expandir, e novamente após o
laço de expansão. Havendo remoções, o servidor SHALL emitir evento SSE `warning`
identificando a aula e as seções afetadas, e registrar o mesmo no log.

#### Scenario: Fechamento em seção de conteúdo é removido
- **WHEN** o modelo escreve "📌 Na Próxima Aula" ao final de uma seção de tipo `conteudo`
- **THEN** o bloco é removido do texto dessa seção
- **AND** a "✅ Verificação de Aprendizagem" da mesma seção é preservada

#### Scenario: Quadro Sinótico é limpo dos três elementos
- **WHEN** o modelo acrescenta Dica de Ouro, Verificação e Na Próxima Aula à seção sinótica
- **THEN** os três blocos são removidos dessa seção

#### Scenario: Síntese preserva os fechamentos
- **WHEN** a seção de síntese traz os três blocos e a aula não é a última do curso
- **THEN** nenhum dos três é removido

#### Scenario: Última aula do curso não mantém a prévia
- **WHEN** a limpeza roda com `{ ultimaAula: true }` e a síntese traz "📌 Na Próxima Aula"
- **THEN** esse bloco é removido
- **AND** "💡 Dica de Ouro" e "✅ Verificação de Aprendizagem" são preservados

#### Scenario: Limpeza é idempotente
- **WHEN** `limparFechamentosForaDeEscopo` é aplicada duas vezes às mesmas seções
- **THEN** a segunda aplicação não altera nenhum texto e não reporta remoções

#### Scenario: Remoção avisa o usuário
- **WHEN** ao menos um bloco é removido durante a geração de uma aula
- **THEN** o cliente recebe evento SSE `warning` identificando a aula e as seções afetadas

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
