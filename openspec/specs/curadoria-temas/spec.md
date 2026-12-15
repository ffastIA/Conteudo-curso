# curadoria-temas Specification

## Purpose
Etapa intermediária entre a pesquisa web (Etapa 2) e o plano de ensino (Etapa 3): o sistema extrai tópicos de cada resultado de busca, consolida-os num catálogo único classificado por nível, e pausa o fluxo para que o usuário escolha por checkbox quais temas entram no curso — antes que qualquer plano seja gerado. Nenhum tema da pesquisa some sem visibilidade; o humano decide o escopo, o LLM propõe e classifica.

## Requirements

### Requirement: Extração de tópicos por pesquisa
O sistema SHALL executar `GET /api/curadoria/extrair` (SSE) que processa cada
resultado de busca (c1…cN) com uma chamada ao LLM (modelo de economia) e devolve
uma lista estruturada de tópicos com evidência textual e URL da fonte, gravando
o resultado em `scr/topicos_por_pesquisa.json`. A extração SHALL receber os
objetivos do curso e o `eixo` da consulta, e cada tópico SHALL carregar `eixo`:
`conteudo` quando descreve o que o aluno aprende, `didatica` quando descreve
como ensinar (metodologia, didática, avaliação, formação docente). Tópico de
didática SHALL ser marcado, nunca descartado.

A falha de uma consulta SHALL NOT cancelar a extração das demais: a consulta que
falhar SHALL ser omitida do resultado com aviso em log, e o evento `done` SHALL
informar quantas falharam. Perder uma consulta de N custa um pedaço do catálogo;
perder a extração inteira custa a etapa.

#### Scenario: Extração bem-sucedida
- **WHEN** a pesquisa web está completa e o endpoint é chamado
- **THEN** cada resultado de busca gera uma entrada em `topicos_por_pesquisa.json` com `pesquisa_id`, lista de `topicos` (nome, descrição, evidência, url_fonte, eixo)
- **THEN** o evento `done` é enviado ao final

#### Scenario: Granularidade correta
- **WHEN** o LLM extrai tópicos
- **THEN** cada tópico cobre um assunto que cabe em 1 a 3 aulas (ex.: "métodos de array"; não "JavaScript" genérico)
- **THEN** todos os tópicos técnicos citados são listados, mesmo que pareçam fora do nível do curso

#### Scenario: Execução paralela por pesquisa
- **WHEN** há múltiplos resultados de busca (c1…cN)
- **THEN** as chamadas LLM por pesquisa podem ser executadas em paralelo

#### Scenario: Falha parcial não cancela a extração
- **WHEN** uma das N consultas falha ao ser extraída (timeout ou erro do modelo)
- **THEN** as demais consultas continuam sendo processadas
- **THEN** a consulta com falha é omitida do resultado com log de aviso
- **THEN** o evento `done` informa o número de consultas com falha

#### Scenario: Tópico de didática num curso de assunto técnico
- **WHEN** a consulta é de eixo `didatica` e os objetivos do curso não tratam de ensino
- **THEN** os tópicos extraídos dela são marcados `eixo: didatica` e continuam presentes no arquivo

#### Scenario: Curso cujos objetivos tratam de ensino
- **WHEN** os objetivos do curso mencionam didática, metodologia ou formação docente
- **THEN** tópicos sobre ensino são marcados `eixo: conteudo`, porque são o assunto do curso

### Requirement: Consolidação e classificação do catálogo
O sistema SHALL executar `GET /api/curadoria/consolidar` (SSE) que recebe todas
as listas da extração, funde sinônimos num catálogo único e classifica cada tema
como básico, intermediário ou avançado, gravando `scr/catalogo_temas.json`. A
consolidação SHALL usar o **modelo de pesquisa** (`gpt-4o`), e não o modelo de
economia da extração: fundir sinônimos de N listas e classificar nível é a
decisão mais difícil da etapa, e roda uma vez por curso. Todo
tópico extraído deve aparecer em exatamente um tema consolidado. A `frequencia`
SHALL ser calculada apenas sobre as
consultas de eixo `conteudo`, cujo total SHALL ser informado ao modelo. O campo
`sugerido` SHALL seguir, em ordem: tema citado nos objetivos é sempre sugerido;
tema de eixo `conteudo` com `frequencia` ≥ 0,4 é sugerido; tema de eixo
`didatica` não é sugerido.

O campo `selecionado` SHALL ser decidido pelo servidor depois da resposta do
modelo, e SHALL NOT ser copiado de `sugerido`: tema de `origem: "objetivo"` entra
`selecionado: true` sempre; qualquer outro entra `selecionado: true` apenas se
for `sugerido` **e** o nível dele estiver entre os níveis pedidos pelo usuário
(ver "Filtro de níveis da consolidação"). É esse campo, e não `sugerido`, que
carrega a decisão: a tela marca o checkbox por ele.

#### Scenario: Fusão de sinônimos
- **WHEN** múltiplas pesquisas citam o mesmo conceito com nomes diferentes (ex.: "fetch()", "requisições HTTP", "GET/POST")
- **THEN** eles são consolidados num único tema com campo `sinonimos` preservando as variações

#### Scenario: Frequência como sinal de relevância
- **WHEN** um tema aparece em múltiplas pesquisas
- **THEN** o campo `frequencia` conta em quantas pesquisas distintas o tema foi citado

#### Scenario: Classificação de nível com critérios fixos
- **WHEN** o LLM classifica o nível de um tema
- **THEN** aplica critérios fixos: básico = sintaxe sem dependências; intermediário = exige 2+ tópicos básicos; avançado = arquitetura, performance, ferramentas de build
- **THEN** o campo `sugerido` indica inclusão recomendada (true/false) com `justificativa` curta

#### Scenario: Consolidação usa o modelo de pesquisa
- **WHEN** `GET /api/curadoria/consolidar` monta a chamada ao modelo
- **THEN** o modelo é o de pesquisa (`gpt-4o`), não o de economia usado na extração

#### Scenario: Validação de cobertura total
- **WHEN** a consolidação é concluída
- **THEN** todo tópico de `topicos_por_pesquisa.json` está representado em um tema de `catalogo_temas.json`
- **THEN** a instrução de cobertura é dada ao modelo no prompt da consolidação

#### Scenario: Schema do catálogo
- **WHEN** o catálogo é gravado
- **THEN** cada entrada tem: `id`, `tema`, `sinonimos`, `fontes`, `frequencia`, `nivel`, `sugerido`, `justificativa`, `origem` ("pesquisa" | "objetivo" | "complementar"), `eixo` ("conteudo" | "didatica"), `selecionado`
- **THEN** `selecionado` vem decidido pelo servidor, nunca nulo

#### Scenario: Frequência sobre o eixo de conteúdo
- **WHEN** um tema aparece em consultas de pesquisa
- **THEN** `frequencia` é a fração das consultas de eixo `conteudo` que o citam
- **THEN** tema citado apenas em consultas de eixo `didatica` recebe `frequencia: 0`

#### Scenario: Tema dos objetivos é sempre sugerido
- **WHEN** um tema é citado nos objetivos do curso
- **THEN** ele aparece no catálogo com `sugerido: true`, `selecionado: true` e `origem: "objetivo"`
- **THEN** isso vale mesmo que ele tenha sido encontrado em apenas uma consulta

#### Scenario: Tema de didática entra desmarcado
- **WHEN** o único lastro de um tema são consultas de eixo `didatica` e os objetivos não tratam de ensino
- **THEN** o tema aparece no catálogo com `sugerido: false` e justificativa que diz por quê
- **THEN** o tema NÃO é removido do catálogo

### Requirement: Tela de curadoria de temas
O sistema SHALL apresentar a UI de curadoria (step25) após a consolidação, pausando o fluxo antes do plano de ensino. A tela exibe o catálogo com checkboxes por tema, e o plano de ensino só é gerado após o usuário clicar em "Confirmar temas".

#### Scenario: Estado inicial dos checkboxes
- **WHEN** a tela de curadoria é aberta
- **THEN** cada checkbox é pré-marcado conforme o campo `sugerido` do catálogo
- **THEN** o usuário pode inverter qualquer checkbox individualmente

#### Scenario: Alerta de descarte de tema relevante
- **WHEN** o usuário desmarca um tema com `frequencia` ≥ 50% do total de pesquisas
- **THEN** o sistema exibe um alerta pedindo motivo opcional

#### Scenario: Indicador de carga estimada
- **WHEN** o usuário altera seleções
- **THEN** a tela mostra a soma estimada de horas dos temas marcados vs. a carga total do curso

#### Scenario: Confirmação grava decisão
- **WHEN** o usuário clica em "Confirmar temas"
- **THEN** `catalogo_temas.json` é atualizado com `selecionado`, `nivel` final e `motivo_exclusao`
- **THEN** a decisão é registrada em `curadoria_log.json` (timestamp e mudanças em relação à sugestão original)

### Requirement: Plano de ensino condicionado ao catálogo aprovado
`/api/plano-ensino` SHALL exigir que `catalogo_temas.json` exista e tenha ao menos um tema com `selecionado: true` antes de gerar o plano. O prompt do plano recebe a lista de temas aprovados (ids, nível, evidências) em vez do texto corrido da pesquisa.

#### Scenario: Catálogo ausente bloqueia o plano
- **WHEN** `/api/plano-ensino` é chamado sem `catalogo_temas.json` existente ou sem temas selecionados
- **THEN** a resposta é um erro SSE orientando a concluir a curadoria de temas primeiro

#### Scenario: Plano cobre todos os temas aprovados
- **WHEN** o plano de ensino é gerado a partir do catálogo
- **THEN** todo tema com `selecionado: true` é nomeado no plano, pelo nome ou por um sinônimo
- **THEN** a conferência é mecânica, sobre o texto do plano, e não depende de `id` por módulo
- **THEN** tema aprovado que falte dispara **uma** nova tentativa com esse tema nomeado no prompt (ver `plano-ensino-estruturado`)
- **THEN** faltando ainda, o plano é entregue com aviso nomeando os temas

#### Scenario: Rastreabilidade tema → módulo → aula
- **WHEN** o plano e o conteúdo são gerados
- **THEN** o `id` do tema é repassado ao plano de aula e ao conteúdo
- **THEN** o relatório de qualidade inclui a tabela tema → módulo → aulas

### Requirement: Pesquisa complementar por tema faltante
O sistema SHALL suportar pesquisa complementar sob demanda: o usuário digita um
ou mais temas ausentes, o sistema verifica duplicatas no catálogo, executa uma
busca focada de eixo `conteudo` e insere os novos temas na tela de curadoria com
`origem: "complementar"`, mantendo as seleções existentes.

Tema já presente SHALL ser recusado antes de qualquer busca, com evento `error`
levando `status: 409` e nomeando o tema existente — não se gasta uma pesquisa web
para devolver o que o catálogo já tem. A tela SHALL então apontar o tema: rolar
até a linha dele e realçá-la (ver `curadoria-ui`). Recusar sem apontar deixa o
usuário procurando numa tabela longa o tema que acabou de pedir.

#### Scenario: Deduplicação antes da pesquisa
- **WHEN** o usuário digita um tema para adicionar
- **THEN** o sistema compara o termo com nomes e sinônimos do catálogo (normalização + chamada curta ao mini)
- **THEN** se o tema já existe, nenhuma busca web é executada
- **THEN** a recusa chega como evento `error` com `status: 409`, a mensagem nomeando o tema e o tema existente no próprio evento
- **THEN** a tela rola até a linha desse tema e a realça

#### Scenario: Tema sem fonte
- **WHEN** a pesquisa complementar não encontra resultados para o tema pedido
- **THEN** o tema é adicionado mesmo assim com selo "sem fonte" e nível informado manualmente

#### Scenario: Seleções preservadas
- **WHEN** novos temas são inseridos via pesquisa complementar
- **THEN** as seleções já feitas pelo usuário nos temas existentes são mantidas intactas

#### Scenario: Nova pesquisa focada no conteúdo
- **WHEN** o tema não existe no catálogo
- **THEN** uma busca web é executada pedindo conteúdo, aplicações práticas e referências sobre o tema no contexto do curso
- **THEN** o resultado é salvo como nova entrada em `pesquisa.json` com `eixo: conteudo`
- **THEN** a extração roda só na nova pesquisa e funde os tópicos ao catálogo existente

### Requirement: Eixo da consulta de pesquisa
Toda consulta planejada para a pesquisa web SHALL declarar um `eixo`:
`conteudo` (o assunto que o curso ensina) ou `didatica` (como ensiná-lo). O eixo
SHALL ser persistido por achado em `pesquisa.json` e repassado à curadoria. As
consultas de referências didáticas e de referências educacionais SHALL ser
`didatica`; mercado, ferramentas, certificações, temas dos objetivos e
complementares SHALL ser `conteudo`. Achado gravado sem `eixo` (pesquisa
anterior a esta mudança) SHALL ser tratado como `conteudo`.

#### Scenario: Eixo declarado no planejamento
- **WHEN** as consultas da pesquisa geral são planejadas
- **THEN** cada uma carrega `eixo` igual a `conteudo` ou `didatica`
- **THEN** a consulta de referências didáticas carrega `didatica`

#### Scenario: Achado antigo sem eixo
- **WHEN** a curadoria processa um `pesquisa.json` gravado antes desta mudança
- **THEN** o achado sem `eixo` é tratado como `conteudo`, preservando o
  comportamento anterior

### Requirement: Consultas dos objetivos na extração
A extração da curadoria SHALL executar uma consulta web de eixo `conteudo` por
tema de conteúdo declarado nos objetivos do curso, usando os temas extraídos
conforme a capability `web-research` (requirement "Temas de conteúdo extraídos
dos objetivos"), e SHALL identificá-las como `c_obj1`…`c_objN`. Sem temas
disponíveis, SHALL executar uma única consulta com o texto integral dos
objetivos, como antes desta mudança.

#### Scenario: Um tema, uma consulta
- **WHEN** os objetivos declaram três temas de conteúdo
- **THEN** três consultas são executadas, `c_obj1`…`c_obj3`, cada uma com `eixo: conteudo`

#### Scenario: Temas indisponíveis
- **WHEN** a extração dos temas não está disponível (falhou ou objetivos vazios)
- **THEN** o comportamento é o anterior a esta mudança: nenhuma ou uma única consulta com o texto inteiro

### Requirement: Metodologia enquadrada como contexto na pesquisa
O prompt de pesquisa web SHALL continuar recebendo o contexto pedagógico por
`pedagCtxBlock(...)` e SHALL declarar explicitamente que a metodologia descreve
**como** o material será usado, não o assunto a pesquisar, e que a resposta deve
tratar do tema do curso.

#### Scenario: Metodologia presente e enquadrada
- **WHEN** o curso tem metodologia definida e uma consulta de conteúdo é montada
- **THEN** o prompt contém o bloco de metodologia e a instrução de que ela é
  contexto de uso, não assunto da pesquisa

### Requirement: Filtro de níveis da consolidação
A consolidação SHALL aceitar os níveis que o usuário quer no curso pelo parâmetro
`niveis` de `GET /api/curadoria/consolidar`, como lista separada por vírgula, com
padrão `basico`. Os níveis pedidos SHALL ser informados ao modelo e SHALL ser
gravados no catálogo (`niveis_selecionados`), para que a tela reabra mostrando a
escolha que produziu aquele catálogo.

Um tema sugerido cujo nível esteja fora dos pedidos SHALL entrar no catálogo com
`selecionado: false` — presente para o usuário marcar, sem vir marcado. A exceção
SHALL ser o tema de `origem: "objetivo"`, que entra marcado qualquer que seja o
nível: foi o usuário que declarou o escopo do curso, e o filtro de nível não pode
descartar o que ele próprio pediu.

#### Scenario: Níveis pedidos restringem o que vem marcado
- **WHEN** a consolidação roda com `?niveis=basico` e o modelo classifica um tema sugerido como `avancado`
- **THEN** o tema entra no catálogo com `sugerido: true` e `selecionado: false`

#### Scenario: Tema dos objetivos ignora o filtro de nível
- **WHEN** um tema de `origem: "objetivo"` é classificado fora dos níveis pedidos
- **THEN** ele entra com `selecionado: true` mesmo assim

#### Scenario: Padrão sem o parâmetro
- **WHEN** a consolidação é chamada sem `niveis`
- **THEN** o filtro usado é `basico`

#### Scenario: Níveis usados ficam gravados
- **WHEN** o catálogo é gravado
- **THEN** ele carrega `niveis_selecionados` com os níveis daquela geração
