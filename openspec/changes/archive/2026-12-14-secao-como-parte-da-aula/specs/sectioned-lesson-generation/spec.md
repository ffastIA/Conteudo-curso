# Spec Delta

## ADDED Requirements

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
