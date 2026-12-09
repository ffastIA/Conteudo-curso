## MODIFIED Requirements

### Requirement: Validação e correção automática da quantidade de aulas planejadas
O sistema SHALL tratar `numAulas` (carga horária × 60 ÷ duração por aula) como **alvo exato** da divisão do curso em aulas e SHALL validar, a cada resposta da IA em `planLessons()`, se a quantidade retornada corresponde a `numAulas`. Em caso de divergência, o sistema SHALL tentar novamente até um teto configurável de tentativas (padrão: 3 no total, contando a primeira). O sistema SHALL aceitar a divisão somente quando a quantidade for exatamente `numAulas`.

Cada retentativa SHALL receber a **divisão produzida na tentativa anterior** —
uma linha por aula, com título e módulo —, e não apenas a contagem obtida. Sem a
divisão em mãos, uma ordem de fundir ou desdobrar aulas não tem objeto sobre o
qual agir, e o modelo rederiva o curso inteiro a cada tentativa em vez de
corrigir o que produziu.

A instrução de correção SHALL corresponder ao sinal da divergência e SHALL
nomear quantas aulas mudar: sobrando aulas, fundir exatamente essa quantidade de
pares adjacentes do mesmo módulo; faltando aulas, desdobrar exatamente essa
quantidade de aulas. O sistema SHALL NOT instruir a fundir quando faltam aulas,
nem a desdobrar quando sobram. Em qualquer direção, a instrução SHALL proibir
remover tema ou reduzir escopo: o caminho natural do modelo para baixar a
contagem é descartar conteúdo, e tema aprovado na curadoria só sai por decisão
do usuário na Etapa 2.5.

Esgotadas as tentativas, o sistema SHALL conservar a tentativa mais próxima de
`numAulas`, e não a última obtida, desempatando pela que excede — essa é a
reconciliável. Persistindo a divergência, o sistema SHALL NOT gerar nenhum plano de aula individual e SHALL devolver a decisão ao usuário conforme o requisito "Divergência persistente devolve o curso à curadoria", ressalvado o que o requisito "Reconciliação determinística de um excesso pequeno" permite.

#### Scenario: IA acerta a quantidade de primeira
- **WHEN** a primeira chamada a `planLessonsSkill` retorna exatamente `numAulas` aulas
- **THEN** o sistema usa esse resultado diretamente, sem tentar novamente

#### Scenario: IA erra a quantidade e acerta numa retentativa
- **WHEN** uma chamada retorna uma quantidade diferente de `numAulas` e ainda há tentativas disponíveis
- **THEN** o sistema emite uma mensagem de progresso visível ao usuário indicando a nova tentativa, com a quantidade obtida e a exigida
- **THEN** o sistema tenta novamente informando à IA o erro da tentativa anterior e a divisão que ela produziu
- **THEN** se a nova tentativa retornar exatamente `numAulas`, esse resultado é usado e nenhuma tentativa adicional é feita

#### Scenario: A retentativa recebe a divisão anterior
- **WHEN** o prompt de correção é montado após uma tentativa divergente
- **THEN** ele contém a lista das aulas da tentativa anterior, com título e módulo de cada uma
- **AND** a lista é numerada, para que a instrução possa se referir a aulas específicas

#### Scenario: Sobrando aulas, a instrução manda fundir
- **WHEN** a tentativa anterior devolveu 22 aulas para um curso de 20
- **THEN** o prompt manda fundir exatamente 2 pares de aulas adjacentes do mesmo módulo
- **AND** manda manter as demais aulas como estão
- **AND** NÃO contém instrução de desdobrar aulas

#### Scenario: Faltando aulas, a instrução manda desdobrar
- **WHEN** a tentativa anterior devolveu 18 aulas para um curso de 20
- **THEN** o prompt manda desdobrar exatamente 2 aulas
- **AND** NÃO contém instrução de fundir nem de consolidar

#### Scenario: Nenhuma direção proíbe cortar conteúdo
- **WHEN** o prompt de correção é montado, em qualquer direção
- **THEN** ele proíbe remover tema aprovado e reduzir o escopo do curso

#### Scenario: A melhor tentativa é a conservada
- **WHEN** as tentativas devolvem 21, depois 18, para um curso de 20
- **THEN** o resultado conservado é o de 21 aulas, por estar mais perto de 20

#### Scenario: Empate entre faltar e sobrar fica com o que sobra
- **WHEN** as tentativas devolvem 19 e 21 para um curso de 20
- **THEN** o resultado conservado é o de 21 aulas, porque o excesso é reconciliável

#### Scenario: Divergência persiste até o teto de tentativas
- **WHEN** todas as tentativas permitidas retornam uma quantidade diferente de `numAulas`
- **THEN** o sistema registra um aviso no log do servidor com as quantidades obtidas em todas as tentativas
- **THEN** nenhum `plano_aula{NN}.txt` é gerado e nenhuma chamada do laço de aulas é paga
- **THEN** o manifesto `plano_aula_progresso.json` NÃO é gravado com a divisão divergente
- **THEN** o sistema reconcilia ou devolve a decisão ao usuário, conforme a direção e o tamanho da divergência

#### Scenario: Resposta vazia não dispara o fluxo de divergência
- **WHEN** uma chamada a `planLessonsSkill` retorna zero aula
- **THEN** o sistema trata o caso como falha de geração, não como divergência de quantidade

## ADDED Requirements

### Requirement: Reconciliação determinística de um excesso pequeno
O sistema SHALL fundir aulas para atingir `numAulas` quando, esgotadas todas as tentativas, a divisão exceder o alvo em no máximo `PLANO_AULA_TOLERANCIA_FUSAO` aulas (padrão 2), em vez de interromper a etapa. A fusão SHALL ocorrer entre aulas **adjacentes e do mesmo módulo**, escolhendo o par de maior similaridade textual, e SHALL preservar todo o conteúdo: o título da aula resultante une os dois títulos, os objetivos são concatenados e o módulo é mantido. O sistema SHALL emitir um evento SSE `warning` nomeando as aulas fundidas, de modo que a intervenção seja visível, e então SHALL prosseguir normalmente com a geração dos planos.

O sistema SHALL NOT reconciliar quando **faltam** aulas, qualquer que seja a
diferença: fundir redistribui conteúdo que já existe, enquanto completar uma
divisão curta exigiria inventar conteúdo que ninguém pediu. O sistema SHALL NOT
reconciliar excesso maior que a tolerância, porque nesse caso o excesso vem do
plano de ensino e a decisão é do usuário.

#### Scenario: Uma aula a mais é fundida e a etapa conclui
- **WHEN** todas as tentativas devolvem 21 aulas para um curso de 20
- **THEN** o sistema funde um par de aulas adjacentes do mesmo módulo
- **AND** emite um evento `warning` dizendo quais aulas foram fundidas
- **AND** a etapa segue para a geração dos planos e termina com `done`
- **AND** nenhum evento `aulas_nao_cabem` é emitido

#### Scenario: O conteúdo das duas aulas sobrevive à fusão
- **WHEN** duas aulas são fundidas
- **THEN** o título da aula resultante contém os títulos das duas
- **AND** os objetivos das duas aparecem nos objetivos da aula resultante
- **AND** o módulo das duas é preservado na aula resultante

#### Scenario: A fusão respeita a fronteira de módulo
- **WHEN** as aulas em excesso estão em módulos diferentes
- **THEN** só são fundidas aulas que pertencem ao mesmo módulo

#### Scenario: Excesso maior que a tolerância não é reconciliado
- **WHEN** todas as tentativas devolvem 24 aulas para um curso de 20, com tolerância 2
- **THEN** nenhuma fusão acontece
- **AND** o sistema emite `aulas_nao_cabem`

#### Scenario: Faltando aulas nunca há reconciliação
- **WHEN** todas as tentativas devolvem 19 aulas para um curso de 20
- **THEN** nenhuma fusão nem desdobramento acontece no servidor
- **AND** o sistema emite `aulas_nao_cabem`

#### Scenario: Tolerância zero desliga a reconciliação
- **WHEN** `PLANO_AULA_TOLERANCIA_FUSAO=0` e a divisão excede o alvo
- **THEN** nenhuma fusão acontece e o sistema emite `aulas_nao_cabem`
