## Purpose

Gerar o conteúdo técnico detalhado de cada aula (Etapa 5) via streaming, com
controles de robustez (retry de quantidade de aulas, timeouts, renderização
client-side eficiente) e adequação ao nível, modalidade e proporção
teórico/prático do curso.

## Requirements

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

### Requirement: Pausa entre chamadas sequenciais na geração de conteúdo por aula
O endpoint `GET /api/conteudo` SHALL aguardar um intervalo mínimo de 4 segundos entre o início da geração de uma aula e o início da geração da aula seguinte, a partir da segunda aula, para reduzir a probabilidade de disparar rate-limit da OpenAI em cursos com muitas aulas.

#### Scenario: Geração de curso com múltiplas aulas
- **WHEN** o endpoint `GET /api/conteudo` processa a aula de índice N (N > 0) no loop de geração
- **THEN** o sistema aguarda ao menos 4 segundos após o término do processamento da aula anterior antes de iniciar a chamada à OpenAI para a aula N

### Requirement: Timeout de inatividade em chamadas de streaming à OpenAI
A função `streamSkillToClient` SHALL abortar uma chamada de streaming à OpenAI se nenhum dado (`delta`) for recebido por um intervalo configurado de inatividade, evitando que o loop de geração fique preso indefinidamente aguardando uma chamada travada, sem impor um limite à duração total de uma geração legítima que continua recebendo dados normalmente.

#### Scenario: Chamada de streaming trava sem retornar dados
- **WHEN** uma chamada de streaming à OpenAI para gerar o conteúdo de uma aula para de emitir novos deltas por mais que o intervalo de inatividade configurado
- **THEN** a chamada é abortada
- **THEN** o sistema emite um evento SSE `error` identificando a aula afetada
- **THEN** a conexão SSE é encerrada, em vez de permanecer presa indefinidamente

#### Scenario: Geração longa porém ativa não é interrompida
- **WHEN** uma chamada de streaming continua recebendo deltas normalmente, mesmo que a geração completa da aula leve vários minutos
- **THEN** a chamada NÃO é abortada por timeout, desde que o intervalo entre deltas consecutivos permaneça abaixo do limite de inatividade configurado

### Requirement: Timeout em chamadas não-streaming de conteúdo com busca web
A função `streamSkillToClient` SHALL aplicar um timeout fixo às chamadas não-streaming (`web_search_options`) à OpenAI usadas na geração de conteúdo, análogo ao já aplicado em `tentarPesquisaWeb`, mas dimensionado para respostas mais longas.

#### Scenario: Chamada não-streaming trava
- **WHEN** uma chamada não-streaming à OpenAI com `web_search_options` não retorna dentro do timeout configurado
- **THEN** a chamada é abortada
- **THEN** o sistema emite um evento SSE `error` ao cliente

---

### Requirement: Renderização client-side responsiva durante streaming SSE
O cliente SHALL exibir o texto recebido via SSE (`streamSSE` em `public/app.js`, usado por plano de aula, conteúdo e demais etapas que consomem streaming) sem bloquear o thread principal do navegador de forma contínua e sem re-render completo por evento `token` recebido. O sistema SHALL agrupar (coalescer) múltiplos eventos `token` recebidos entre frames de renderização em uma única atualização de DOM, de modo que o custo total de renderização não cresça de forma quadrática com o volume de texto acumulado ao longo de uma sessão de streaming. Ao término do streaming (evento `done`), o sistema SHALL exibir o texto final completo, idêntico ao produzido por `renderMarkdown` sobre o texto consolidado enviado pelo servidor.

#### Scenario: Geração de curso com muitas aulas não trava o navegador
- **WHEN** o usuário inicia a geração de plano de aula ou conteúdo para um curso com 20 aulas
- **THEN** o navegador permanece responsivo (não exibe o diálogo de "página não responde") durante toda a geração
- **THEN** a mensagem de progresso "Gerando aula N de 20" é atualizada normalmente conforme cada aula é processada

#### Scenario: Múltiplos tokens chegam entre frames de renderização
- **WHEN** o servidor emite vários eventos `token` para a mesma etapa antes do próximo frame de renderização do navegador
- **THEN** o cliente acumula o texto de todos esses eventos
- **THEN** o cliente executa no máximo uma atualização de DOM (`renderMarkdown` + atualização da área de resultado) para cobrir todos os eventos acumulados naquele frame

#### Scenario: Conteúdo final idêntico ao comportamento anterior
- **WHEN** o evento `done` é recebido, com o texto completo consolidado da etapa
- **THEN** o cliente renderiza imediatamente esse texto final, sem esperar o próximo frame agendado
- **THEN** o HTML exibido é equivalente ao produzido por `renderMarkdown(fullText)` sobre o texto final, para o mesmo conteúdo de entrada

### Requirement: Regex de agrupamento de lista sem backtracking catastrófico
A função `renderMarkdown` SHALL processar listas markdown (`- item` / `* item`) sem usar um padrão de regex com quantificador repetido envolvendo um grupo que contém `.*` (formato suscetível a backtracking catastrófico), preservando o agrupamento de itens consecutivos em um único elemento `<ul>`.

#### Scenario: Texto com muitos itens de lista não degrada performance
- **WHEN** o texto acumulado contém dezenas de itens de lista (`<li>...</li>`) consecutivos, como listas de objetivos/materiais em planos de aula
- **THEN** `renderMarkdown` processa o texto em tempo proporcional ao tamanho do texto, sem backtracking exponencial
- **THEN** o HTML resultante agrupa os itens consecutivos em um único `<ul>`, preservando o comportamento visual atual

---

### Requirement: Geração de conteúdo técnico por aula
O sistema SHALL gerar conteúdo técnico detalhado para cada aula individualmente via SSE streaming, mantendo os mecanismos de escopo e consciência sequencial (ajustes 1–4). O sistema SHALL persistir cada aula em `aula{NN}_conteudo.docx` e `scr/aula{NN}_conteudo.txt`. O sistema SHALL manter `sess.conteudo` em memória (concatenação das aulas) para consumidores downstream (PPC, finalizar-conteudo), mas SHALL NOT persistir o arquivo consolidado `conteudo.docx` nem `scr/conteudo.txt` em disco. O sistema SHALL emitir evento `done` ao concluir todas as aulas, sem executar nenhuma análise de qualidade ou deduplicação pós-geração.

#### Scenario: Geração concluída com sucesso
- **WHEN** o loop de geração de aulas em `GET /api/conteudo` termina
- **THEN** os arquivos `aula{NN}_conteudo.docx` e `scr/aula{NN}_conteudo.txt` existem para cada aula
- **THEN** `sess.conteudo` está populado em memória com o texto concatenado de todas as aulas
- **THEN** NÃO existe `conteudo.docx` nem `scr/conteudo.txt` no diretório do projeto

#### Scenario: Geração de melhoria concluída com sucesso
- **WHEN** o loop de aplicação de melhorias em `GET /api/aplicar-melhorias/confirmar` termina
- **THEN** os arquivos `aula{NN}_conteudo.docx` são atualizados com o conteúdo melhorado
- **THEN** `sess.conteudo` está atualizado em memória
- **THEN** NÃO existe novo `conteudo.docx` nem `scr/conteudo.txt` gerado pelo ciclo de melhorias

#### Scenario: Restore de sessão após restart
- **WHEN** o servidor é reiniciado e o usuário retorna ao projeto
- **THEN** `sess.conteudoPorAula` é restaurado a partir dos arquivos individuais de aula em disco
- **THEN** `sess.conteudo` é reconstruído concatenando os textos de `sess.conteudoPorAula`
- **THEN** os consumidores downstream (PPC, finalizar-conteudo) funcionam normalmente

#### Scenario: Conclusão do stream sem análise adicional
- **WHEN** todas as aulas foram geradas pelo endpoint `/api/conteudo`
- **THEN** o sistema emite evento `done` com o texto consolidado
- **THEN** nenhuma skill adicional (`revisaoCoerenciaSkill`, `conteudoRegenSkill`) é invocada
- **THEN** o arquivo `revisao_coerencia.txt` não é gerado neste endpoint

#### Scenario: Geração normal com os quatro mecanismos de escopo
- **WHEN** o sistema gera conteúdo para a aula N
- **THEN** o prompt inclui apenas o trecho específico desta aula no plano de aulas (`extractLessonBlock`)
- **THEN** o prompt inclui o mapa enxuto das demais aulas (`summarizeLessons`) para consciência sequencial
- **THEN** o prompt inclui os limites de escopo explícitos da aula
- **THEN** o campo `modulo` de `LessonMeta` é referenciado para rastreamento ao plano de ensino

---

### Requirement: Conteúdo e planos refletem a modalidade do curso
As skills de geração do pipeline (`ementaSkill`, `planoEnsinoSkill`, `planLessonsSkill`, `planoAulaSkill`, `conteudoSkill`) SHALL receber a modalidade do curso e gerar atividades, recursos didáticos, formas de interação e instrumentos de avaliação compatíveis com ela, conforme as diretrizes de `MODALIDADE_DIRETRIZES`.

#### Scenario: Plano de aula presencial
- **WHEN** o plano de aula é gerado para um curso com `modalidade: "presencial"`
- **THEN** as atividades propostas assumem sala/laboratório físico e interação síncrona em turma (dinâmicas em grupo, prática supervisionada em laboratório)

#### Scenario: Conteúdo EaD
- **WHEN** o conteúdo de uma aula é gerado para um curso com `modalidade: "EaD"`
- **THEN** o texto propõe atividades autoinstrucionais e assíncronas, recursos de AVA e formas de avaliação aplicáveis a distância, sem depender de presença física

#### Scenario: Divisão em aulas de curso híbrido
- **WHEN** `planLessonsSkill` divide o curso com `modalidade: "híbrido"` em aulas
- **THEN** o planejamento pode distinguir momentos presenciais e a distância, coerentes com a proporção teórico/prático configurada

#### Scenario: Mesmo curso, modalidades diferentes, saídas diferentes
- **WHEN** o mesmo curso é gerado uma vez como `presencial` e outra como `EaD`
- **THEN** ementa, plano de ensino, plano de aula e conteúdo apresentam diferenças observáveis em atividades, recursos e avaliação coerentes com cada modalidade

---

### Requirement: Cabeçalho de identificação com a modalidade nos documentos gerados
Os documentos gerados de ementa, plano de ensino e plano de aula SHALL iniciar com um cabeçalho de identificação contendo, no mínimo: nome do curso, carga horária e **Modalidade** (presencial, EaD ou híbrido). Os prompts das skills correspondentes SHALL instruir explicitamente o modelo a produzir esse cabeçalho.

#### Scenario: Ementa com cabeçalho de modalidade
- **WHEN** a ementa é gerada para um curso com `modalidade: "EaD"`
- **THEN** o documento inicia com cabeçalho de identificação exibindo `Modalidade: EaD` antes do texto da ementa

#### Scenario: Plano de ensino e plano de aula com cabeçalho
- **WHEN** o plano de ensino ou um plano de aula é gerado
- **THEN** o documento inicia com o cabeçalho de identificação incluindo a modalidade do curso

#### Scenario: Modalidade ausente (projeto legado)
- **WHEN** o projeto não possui `modalidade` configurada
- **THEN** a linha de modalidade é omitida do cabeçalho, sem erro

---

### Requirement: Diretrizes de nível governam a geração de todas as etapas
As skills de geração que recebem o parâmetro `nivel` (`metodologiaSkill`, `ementaSkill`, `planoEnsinoSkill`, `planLessonsSkill`, `planoAulaSkill`, `conteudoSkill`, `estiloVisualSkill`) SHALL injetar no prompt o bloco `## Diretrizes de Nível` correspondente ao nível declarado (`NIVEL_DIRETRIZES`), definindo profundidade, vocabulário, pré-requisitos assumíveis, tipo de exemplos/atividades e nível-alvo da Taxonomia de Bloom. O lookup SHALL ser tolerante a caixa e acentuação e SHALL omitir o bloco (sem erro) quando o nível estiver ausente ou fora do enum.

#### Scenario: Conteúdo de nível básico
- **WHEN** o conteúdo de uma aula é gerado para um curso com `nivel: "Básico"`
- **THEN** o prompt contém as diretrizes de nível básico (definir todos os termos técnicos, não assumir pré-requisitos, exemplos cotidianos, Bloom: lembrar/entender/aplicar, evitar aprofundar internals)

#### Scenario: Conteúdo de nível avançado
- **WHEN** o conteúdo da mesma aula é gerado com `nivel: "Avançado"`
- **THEN** o prompt contém as diretrizes de nível avançado (uso livre de vocabulário técnico, pré-requisitos assumidos, exemplos de cenários reais complexos, Bloom: analisar/avaliar/criar, evitar gastar tempo em fundamentos)

#### Scenario: Nível ausente ou não reconhecido (projeto legado)
- **WHEN** qualquer skill é chamada com `nivel` vazio, nulo ou fora do enum
- **THEN** o bloco de diretrizes é omitido e o prompt permanece como antes desta change, sem erro

#### Scenario: Mesmo curso, níveis diferentes, saídas diferentes
- **WHEN** o mesmo curso é gerado uma vez como `Básico` e outra como `Avançado`
- **THEN** ementa, plano de ensino, plano de aula e conteúdo apresentam diferenças observáveis de profundidade, vocabulário e complexidade de atividades

#### Scenario: Nível com peso alto declarado no system prompt
- **WHEN** `ementaSkill`, `planoEnsinoSkill`, `planoAulaSkill` ou `conteudoSkill` é chamada com nível reconhecido
- **THEN** o prompt `system` da skill declara explicitamente que o nível configurado é um fator de PESO ALTO na definição de profundidade, vocabulário e complexidade do conteúdo, subordinado apenas à Metodologia Pedagógica definida

---

### Requirement: Cabeçalho de identificação com o nível nos documentos gerados
Os documentos gerados de ementa, plano de ensino e plano de aula SHALL exibir no cabeçalho de identificação o **Nível** configurado (Básico, Intermediário ou Avançado), ao lado dos demais dados do curso. Os prompts das skills correspondentes SHALL instruir explicitamente o modelo a produzir essa linha (hoje o nível é apenas dado de entrada do prompt, sem garantia de aparecer no documento).

#### Scenario: Documentos exibem o nível no cabeçalho
- **WHEN** a ementa, o plano de ensino ou um plano de aula é gerado para um curso com `nivel: "Intermediário"`
- **THEN** o documento inicia com cabeçalho de identificação exibindo `Nível: Intermediário`

#### Scenario: Nível ausente (projeto legado)
- **WHEN** o projeto não possui `nivel` reconhecido
- **THEN** a linha de nível é omitida do cabeçalho, sem erro

---

### Requirement: Pesquisa web direcionada pelo nível
As skills `pesquisaWebSkill` e `pesquisaFallbackSkill` SHALL injetar a variante `pesquisa` das diretrizes de nível, direcionando o tipo de fonte e material buscado.

#### Scenario: Pesquisa para curso básico
- **WHEN** a pesquisa web é executada para um curso com `nivel: "Básico"`
- **THEN** o prompt orienta a busca a priorizar guias introdutórios, fundamentos e materiais didáticos de entrada

#### Scenario: Pesquisa para curso avançado
- **WHEN** a pesquisa web é executada para um curso com `nivel: "Avançado"`
- **THEN** o prompt orienta a busca a priorizar documentação avançada, benchmarks, tendências de ponta e certificações profissionais avançadas

---

### Requirement: Orçamento de saída derivado da meta declarada
Toda chamada de geração de conteúdo SHALL derivar seu `max_tokens` do tamanho declarado no próprio pedido, por um fator de conversão palavra→token e uma margem de segurança documentados, e SHALL NOT ser emitida com orçamento acima do teto de saída do modelo configurado. Quando a resposta terminar com `finish_reason: length`, o sistema SHALL emitir aviso SSE (`warning`) e registrar o corte via `logger`.

#### Scenario: Orçamento proporcional ao pedido
- **WHEN** uma seção com meta de 600 palavras e outra com meta de 2.160 palavras são geradas
- **THEN** cada chamada recebe `max_tokens` derivado da sua própria meta, e ambas ficam com a mesma margem relativa de folga

#### Scenario: Teto do modelo nunca é ultrapassado
- **WHEN** o orçamento derivado de uma meta excederia o teto de saída do modelo
- **THEN** o valor é limitado ao teto antes da chamada, e o sistema avisa em vez de emitir um pedido que não cabe

#### Scenario: Corte continua sendo sinalizado
- **WHEN** uma geração termina com `finish_reason: length` apesar da margem
- **THEN** o cliente recebe evento `warning` informando possível conteúdo incompleto e o corte é registrado no log

#### Scenario: Nenhum pedido é emitido sem tamanho declarado
- **WHEN** uma chamada de geração de conteúdo é construída
- **THEN** existe um tamanho declarado no pedido do qual o orçamento deriva; não há chamada cujo teto seja escolhido independentemente do que foi pedido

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

### Requirement: Divergência persistente devolve o curso à curadoria
O sistema SHALL encerrar `GET /api/plano-aula` com um evento SSE `aulas_nao_cabem` quando a divisão do curso divergir de `numAulas` em todas as tentativas, em vez de prosseguir com a quantidade errada ou falhar com `error`. O evento SHALL carregar a quantidade obtida, a quantidade exigida e, quando a curadoria tiver sido executada, a quantidade de temas aprovados em `sess.catalogoTemas`, de modo que a decisão apresentada ao usuário seja acionável. Encerrado o stream, a UI SHALL exibir um painel de decisão que leva à Etapa 2.5 (curadoria de temas) e SHALL informar que, alterada a seleção de temas, o plano de ensino precisa ser regerado antes de voltar à Etapa 4. O evento `aulas_nao_cabem` SHALL NOT substituir o contrato de `error`: recusas de pré-condição continuam usando `error`.

A orientação do painel SHALL corresponder ao sinal da divergência. Com MAIS aulas
do que a carga horária comporta, o excesso vem do plano de ensino e o painel SHALL
orientar a **retirar** um tema. Com MENOS aulas do que a carga comporta, o plano
cobre menos conteúdo do que o curso contratou e o painel SHALL orientar a
**acrescentar** um tema. O painel SHALL NOT afirmar que há temas demais para as
aulas disponíveis quando faltam aulas.

#### Scenario: Divisão não fecha e a curadoria foi executada
- **WHEN** todas as tentativas de `planLessons()` retornam 22 aulas para um curso de 20
- **AND** `sess.catalogoTemas` existe com temas selecionados
- **THEN** o servidor emite `{ type: 'aulas_nao_cabem', obtido: 22, esperado: 20, temasAprovados: <n> }` e encerra o stream
- **AND** a UI mostra um painel dizendo quantas aulas sobraram e quantos temas foram aprovados
- **AND** o painel oferece ir para a Etapa 2.5 para ajustar os temas

#### Scenario: Divisão não fecha sem curadoria executada
- **WHEN** a divergência persiste e `sess.catalogoTemas` está ausente
- **THEN** o evento é emitido sem o campo de temas aprovados
- **AND** o painel continua informando a divergência e o caminho da curadoria, sem inventar um número de temas

#### Scenario: Sobram aulas e o painel manda retirar tema
- **WHEN** a divisão persiste em 22 aulas para um curso de 20
- **THEN** o painel diz que sobram 2 aulas
- **AND** orienta a retirar um tema na Etapa 2.5

#### Scenario: Faltam aulas e o painel manda acrescentar tema
- **WHEN** a divisão persiste em 19 aulas para um curso de 20
- **THEN** o painel diz que falta 1 aula para fechar a carga horária
- **AND** orienta a acrescentar um tema na Etapa 2.5
- **AND** NÃO diz que há temas demais para as aulas disponíveis

#### Scenario: O painel explica a ordem das etapas
- **WHEN** o painel de decisão é exibido
- **THEN** ele declara que alterar a seleção na Etapa 2.5 exige regerar o plano de ensino (Etapa 3) antes de executar a Etapa 4 de novo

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

### Requirement: Nível do curso como fator de peso alto
As skills geradoras SHALL declarar no `system` que o nível configurado do curso
é fator de PESO ALTO na definição de profundidade, vocabulário e complexidade do
que produzem. A declaração SHALL nomear a dimensão em que a Metodologia
Pedagógica prevalece sobre o nível — a forma do ensino: sequência, atividades,
recursos, avaliação e formato da aula — e SHALL NOT declarar a metodologia como
autoridade sobre a escolha do assunto, que vem dos objetivos do curso e dos
temas aprovados na curadoria.

#### Scenario: Nível com peso alto declarado no system prompt
- **WHEN** `ementaSkill`, `planoEnsinoSkill`, `planoAulaSkill` ou `conteudoSkill` é chamada com nível reconhecido
- **THEN** o prompt `system` da skill declara explicitamente que o nível configurado é um fator de PESO ALTO na definição de profundidade, vocabulário e complexidade do conteúdo
- **THEN** a declaração limita a precedência da Metodologia Pedagógica à forma do ensino, sem estendê-la à seleção do assunto

#### Scenario: Mesmo curso, níveis diferentes, saídas diferentes
- **WHEN** o mesmo curso é gerado uma vez como `Básico` e outra como `Avançado`
- **THEN** ementa, plano de ensino, plano de aula e conteúdo apresentam diferenças observáveis de profundidade, vocabulário e complexidade de atividades

### Requirement: Plano de ensino ancorado nos objetivos e nos temas aprovados
O prompt do plano de ensino SHALL manter a exigência de coerência com a ementa e
SHALL declarar que a ementa é a expressão formal dos objetivos do curso — não uma
autoridade paralela. Um tema aprovado na curadoria SHALL entrar no plano mesmo
que a ementa não o nomeie, e a ementa SHALL continuar valendo contra ampliação de
escopo que não venha dos objetivos nem dos temas aprovados.

#### Scenario: Tema aprovado ausente da ementa
- **WHEN** um tema com `selecionado: true` não aparece na ementa gerada na Etapa 1
- **THEN** o plano de ensino inclui esse tema em ao menos um módulo
- **THEN** a instrução de coerência com a ementa não é usada para excluí-lo

#### Scenario: Escopo que não vem dos objetivos nem da curadoria
- **WHEN** o modelo tende a introduzir um assunto ausente dos objetivos, dos temas aprovados e da ementa
- **THEN** o prompt o impede, como antes desta mudança
