## MODIFIED Requirements

### Requirement: Validação e correção automática da quantidade de aulas planejadas
O sistema SHALL tratar `numAulas` (carga horária × 60 ÷ duração por aula) como **alvo exato** da divisão do curso em aulas e SHALL validar, a cada resposta da IA em `planLessons()`, se a quantidade retornada corresponde a `numAulas`. Em caso de divergência, o sistema SHALL tentar novamente até um teto configurável de tentativas (padrão: 3 no total, contando a primeira), informando à IA a quantidade incorreta da tentativa anterior, a quantidade exata exigida e a instrução de **consolidar** o conteúdo nesse total — fundindo tópicos em aulas —, nunca de descartar tema aprovado. O sistema SHALL aceitar a divisão somente quando a quantidade for exatamente `numAulas`. Persistindo a divergência após a última tentativa, o sistema SHALL NOT gerar nenhum plano de aula individual e SHALL devolver a decisão ao usuário conforme o requisito "Divergência persistente devolve o curso à curadoria".

#### Scenario: IA acerta a quantidade de primeira
- **WHEN** a primeira chamada a `planLessonsSkill` retorna exatamente `numAulas` aulas
- **THEN** o sistema usa esse resultado diretamente, sem tentar novamente

#### Scenario: IA erra a quantidade e acerta numa retentativa
- **WHEN** uma chamada retorna uma quantidade diferente de `numAulas` e ainda há tentativas disponíveis
- **THEN** o sistema emite uma mensagem de progresso visível ao usuário indicando a nova tentativa, com a quantidade obtida e a exigida
- **THEN** o sistema tenta novamente informando à IA o erro da tentativa anterior e pedindo a consolidação do conteúdo no total exigido
- **THEN** se a nova tentativa retornar exatamente `numAulas`, esse resultado é usado e nenhuma tentativa adicional é feita

#### Scenario: Retentativa pede consolidação, não corte
- **WHEN** o prompt de correção é montado após uma tentativa divergente
- **THEN** ele instrui o modelo a redistribuir e fundir os tópicos para caber em exatamente `numAulas` aulas
- **THEN** ele NÃO autoriza o modelo a remover tema aprovado na curadoria nem a reduzir o escopo do curso

#### Scenario: Divergência persiste até o teto de tentativas
- **WHEN** todas as tentativas permitidas retornam uma quantidade diferente de `numAulas`
- **THEN** o sistema registra um aviso no log do servidor com as quantidades obtidas em todas as tentativas
- **THEN** nenhum `plano_aula{NN}.txt` é gerado e nenhuma chamada do laço de aulas é paga
- **THEN** o manifesto `plano_aula_progresso.json` NÃO é gravado com a divisão divergente
- **THEN** o sistema devolve a decisão ao usuário em vez de prosseguir

#### Scenario: Resposta vazia não dispara o fluxo de divergência
- **WHEN** uma chamada a `planLessonsSkill` retorna zero aula
- **THEN** o sistema trata o caso como falha de geração, não como divergência de quantidade

### Requirement: Reaproveitamento do plano de aulas já existente
`GET /api/conteudo` SHALL reaproveitar `sess.aulas` sempre que a lista já tiver pelo menos `numAulasEsperado` aulas, chamando `planLessons()` apenas quando a lista estiver ausente, vazia ou mais curta que o esperado. Uma lista com MAIS aulas que `numAulasEsperado` SHALL ser reaproveitada como está e SHALL provocar um evento SSE `warning` apontando a divergência e a Etapa 4: `numAulasEsperado` é o alvo exato do curso, mas replanejar aqui descartaria em silêncio o plano que a Etapa 4 já gravou em disco e invalidaria os arquivos de aula já gerados. Em modo preview (`preview=1`) o sistema SHALL NOT replanejar em nenhuma hipótese: o preview SHALL usar exatamente a lista que o cliente consultou em `GET /api/aulas`, e SHALL emitir evento SSE `error` quando não houver plano de aulas disponível.

#### Scenario: Plano com mais aulas que o esperado é mantido, com aviso
- **WHEN** `sess.aulas` tem 8 aulas e `numAulasEsperado` é 7
- **THEN** as 8 aulas são usadas como estão
- **AND** o cliente recebe um evento `warning` dizendo que o plano tem 8 aulas para um curso de 7 e que a Etapa 4 deve ser refeita para corrigir
- **AND** `planLessons()` não é chamado
- **AND** nenhuma chamada à OpenAI é feita para replanejar

#### Scenario: Plano com a quantidade exata não gera aviso
- **WHEN** `sess.aulas` tem 7 aulas e `numAulasEsperado` é 7
- **THEN** as 7 aulas são usadas como estão e nenhum evento `warning` de quantidade é emitido

#### Scenario: Plano mais curto que o esperado é replanejado
- **WHEN** `sess.aulas` tem 3 aulas e `numAulasEsperado` é 7
- **THEN** `planLessons()` é chamado e o resultado substitui `sess.aulas`

#### Scenario: Índices permanecem estáveis entre o modal e o SSE
- **WHEN** o usuário escolhe a aula 7 no modal de seleção
- **AND** em seguida a UI chama `GET /api/conteudo?preview=1&aulaIdx=6`
- **THEN** a aula de índice 6 na requisição SSE é a mesma aula 7 listada no modal

#### Scenario: Preview sem plano de aulas responde erro
- **WHEN** o cliente chama `GET /api/conteudo?preview=1` e `sess.aulas` está vazio
- **THEN** o servidor emite evento SSE `error` pedindo que o plano de aulas seja gerado antes
- **AND** não chama `planLessons()`

## ADDED Requirements

### Requirement: Divergência persistente devolve o curso à curadoria
O sistema SHALL encerrar `GET /api/plano-aula` com um evento SSE `aulas_nao_cabem` quando a divisão do curso divergir de `numAulas` em todas as tentativas, em vez de prosseguir com a quantidade errada ou falhar com `error`. O evento SHALL carregar a quantidade obtida, a quantidade exigida e, quando a curadoria tiver sido executada, a quantidade de temas aprovados em `sess.catalogoTemas`, de modo que a decisão apresentada ao usuário seja acionável. Encerrado o stream, a UI SHALL exibir um painel de decisão que leva à Etapa 2.5 (curadoria de temas) e SHALL informar que, retirado um tema, o plano de ensino precisa ser regerado antes de voltar à Etapa 4. O evento `aulas_nao_cabem` SHALL NOT substituir o contrato de `error`: recusas de pré-condição continuam usando `error`.

#### Scenario: Divisão não fecha e a curadoria foi executada
- **WHEN** todas as tentativas de `planLessons()` retornam 22 aulas para um curso de 20
- **AND** `sess.catalogoTemas` existe com temas selecionados
- **THEN** o servidor emite `{ type: 'aulas_nao_cabem', obtido: 22, esperado: 20, temasAprovados: <n> }` e encerra o stream
- **AND** a UI mostra um painel dizendo quantas aulas sobraram e quantos temas foram aprovados
- **AND** o painel oferece ir para a Etapa 2.5 para retirar um tema

#### Scenario: Divisão não fecha sem curadoria executada
- **WHEN** a divergência persiste e `sess.catalogoTemas` está ausente
- **THEN** o evento é emitido sem o campo de temas aprovados
- **AND** o painel continua informando a divergência e o caminho da curadoria, sem inventar um número de temas

#### Scenario: O painel explica a ordem das etapas
- **WHEN** o painel de decisão é exibido
- **THEN** ele declara que retirar um tema na Etapa 2.5 exige regerar o plano de ensino (Etapa 3) antes de executar a Etapa 4 de novo

#### Scenario: O evento não é tratado como erro nem como conclusão
- **WHEN** o cliente recebe `aulas_nao_cabem`
- **THEN** o log da etapa NÃO é marcado como concluído e a Etapa 4 NÃO é marcada como feita
- **AND** o stream é fechado sem reconexão automática
- **AND** o botão da Etapa 4 volta a ficar habilitado

#### Scenario: Nenhum token é gasto no laço de aulas
- **WHEN** a divergência persiste
- **THEN** nenhuma chamada `plano-aula.aula` é feita à OpenAI nessa execução

### Requirement: Retomada do manifesto segue a mesma regra de quantidade
O sistema SHALL aceitar o manifesto `plano_aula_progresso.json` como retomada válida quando a quantidade de aulas registrada nele for exatamente `numAulas`, a mesma regra que `planLessons()` aplica ao aceitar uma divisão. Um manifesto gravado antes desta change com quantidade divergente SHALL ser descartado com uma mensagem de progresso explicando que o plano anterior não fechava a carga horária, em vez de ser silenciosamente replanejado a cada execução.

#### Scenario: Manifesto com a quantidade certa retoma
- **WHEN** existe um manifesto com 20 aulas e `numAulas` é 20
- **THEN** a divisão é reaproveitada e nenhuma chamada de planejamento é feita

#### Scenario: Manifesto legado com quantidade divergente
- **WHEN** existe um manifesto com 22 aulas e `numAulas` é 20
- **THEN** o manifesto é descartado
- **AND** o cliente recebe uma mensagem de progresso dizendo que o plano anterior tinha 22 aulas para um curso de 20 e será refeito
- **AND** o planejamento recomeça sob a regra de alvo exato
