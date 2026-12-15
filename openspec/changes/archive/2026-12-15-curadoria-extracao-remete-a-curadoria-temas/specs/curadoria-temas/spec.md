# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
