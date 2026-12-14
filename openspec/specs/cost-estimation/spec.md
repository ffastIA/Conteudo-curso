# cost-estimation Specification

## Purpose
TBD - created by archiving change custo-e-logs. Update Purpose after archive.
## Requirements
### Requirement: Estimativa prévia de custo
O sistema SHALL calcular e exibir na UI, antes de iniciar uma etapa que chama a API — pesquisa do curso, curadoria de temas, pesquisa por módulo, conteúdo e revisão —, a estimativa de tokens e de custo usando a tabela de preços configurável. A estimativa de uma etapa SHALL poder somar mais de um perfil de
consumo, quando a etapa gasta em papéis diferentes, e SHALL apresentar o total
como uma única faixa.

#### Scenario: Estimativa exibida
- **WHEN** o usuário abre a Etapa 5 de um curso de 10 aulas
- **THEN** a UI mostra tokens e custo estimados antes de iniciar a geração

#### Scenario: Etapa que gasta em dois papéis
- **WHEN** a estimativa pedida é a da pesquisa do curso, que faz uma chamada de
  economia para ler os temas dos objetivos e N consultas com o modelo de pesquisa
- **THEN** o custo estimado soma os dois perfis, e a faixa apresentada é a do total

### Requirement: Soma de custo por projeto
O sistema SHALL somar o custo real por projeto a partir do `usage` de cada resposta, usando os mesmos números enviados à observabilidade.

#### Scenario: Soma consistente
- **WHEN** uma etapa termina
- **THEN** o custo acumulado do projeto aumenta pelo custo calculado do `usage` das chamadas da etapa

### Requirement: Trava de orçamento opcional
Quando algum teto de orçamento estiver definido (`ORCAMENTO_MAX_USD`, `ORCAMENTO_DIA_MAX_USD` ou `ORCAMENTO_ETAPA_MAX_USD`; `ORCAMENTO_USD` é aceita como sinônimo de `ORCAMENTO_MAX_USD`), o sistema SHALL barrar a chamada que ultrapassaria o teto, conforme `cost-budget` (reserva antes, acerto depois, alerta, pausa e retomada), e SHALL acionar um disjuntor após falhas consecutivas da API, conforme `cost-circuit-breaker`. Sem nenhum teto definido, nenhuma trava de orçamento SHALL ser aplicada.

#### Scenario: Teto atingido
- **WHEN** o custo acumulado mais a estimativa excede o teto de um escopo
- **THEN** a chamada não é feita, a etapa pausa com o evento `pausado_orcamento` informando custo e teto, e o trabalho já salvo é preservado

#### Scenario: Sem orçamento definido
- **WHEN** nenhum teto está definido
- **THEN** nenhuma trava é aplicada

### Requirement: Estimativa calibrada com o uso real
O sistema SHALL calibrar a estimativa por etapa multiplicando-a por um fator igual à média móvel da razão entre o custo real e o estimado, guardada em `scr/uso.json` e limitada à faixa de 0,5× a 3×. O fator SHALL registrar o **escopo** em que foi medido e SHALL ser aplicado apenas nesse escopo: `chamada` (razão de uma chamada acertada, usada para escalar a reserva de uma chamada) ou `unidade` (razão do custo real de uma unidade de trabalho inteira sobre a estimativa dela, usada para escalar `estimarEtapa`). Fora do seu escopo o fator SHALL valer 1. Uma etapa dividida em unidades SHALL calibrar somente no fim de cada unidade concluída, e SHALL NOT calibrar por chamada; unidade interrompida ou liberada pela decisão `continuar` SHALL NOT calibrar. Ao mudar de escopo, o fator SHALL recomeçar do neutro, descartando o valor medido na outra base. A reserva de orçamento SHALL somar ao estimado calibrado uma margem de segurança configurável (`ORCAMENTO_MARGEM_PCT`, padrão 15). A estimativa prévia (`GET /api/estimativa`) SHALL usar o mesmo fator e SHALL continuar rotulada como estimativa e apresentada em faixa.

#### Scenario: Fator ajustado pelo uso
- **WHEN** as últimas chamadas de uma etapa custaram em média 20% a mais que o estimado
- **THEN** a estimativa seguinte dessa etapa é multiplicada por um fator próximo de 1,2

#### Scenario: Fator limitado
- **WHEN** uma chamada atípica custa dez vezes o estimado
- **THEN** o fator de calibração não passa de 3×

#### Scenario: Fator medido por chamada não escala a estimativa de uma aula
- **WHEN** `scr/uso.json` tem o fator de `conteudo` medido por chamada e uma aula é estimada
- **THEN** a estimativa da aula usa fator 1, e não o fator por chamada

#### Scenario: Aula concluída calibra pelo custo da aula
- **WHEN** uma aula estimada em US$ 0,02 termina tendo custado US$ 0,03 em três chamadas
- **THEN** o fator de `conteudo` é atualizado uma vez, com escopo `unidade`, pela razão 1,5×

#### Scenario: Margem na reserva
- **WHEN** a estimativa calibrada de uma chamada é US$ 0,10 e a margem é 15%
- **THEN** a reserva é de US$ 0,115

#### Scenario: Estimativa prévia coerente
- **WHEN** o usuário consulta `GET /api/estimativa?etapa=conteudo`
- **THEN** a faixa usa o fator calibrado da etapa e a resposta mantém o rótulo de estimativa

### Requirement: Tarifa da busca web configurável
O custo de uma chamada de pesquisa SHALL poder incluir a cobrança por chamada da ferramenta de busca web, definida em `config/precos-modelos.json` (`buscaWebPorChamadaUsd`). O valor padrão SHALL ser 0. Enquanto o valor for 0, o painel de orçamento SHALL avisar que a tarifa da busca web não está configurada e que o custo da pesquisa pode estar subestimado.

#### Scenario: Tarifa configurada
- **WHEN** `buscaWebPorChamadaUsd` vale 0,01 e a pesquisa de um módulo faz 4 chamadas de busca
- **THEN** o custo da pesquisa soma US$ 0,04 além do custo dos tokens

#### Scenario: Tarifa não configurada
- **WHEN** `buscaWebPorChamadaUsd` vale 0
- **THEN** o custo soma só os tokens e o painel exibe o aviso de custo possivelmente subestimado

#### Scenario: Mesma conta no Langfuse
- **WHEN** a tarifa está configurada
- **THEN** o custo enviado ao Langfuse e o do painel incluem o mesmo valor

### Requirement: Desconto de tokens de entrada em cache
O cálculo do custo de uma chamada SHALL cobrar os tokens de entrada atendidos em cache pelo preço `entradaEmCache` do modelo, definido em `config/precos-modelos.json` (por milhão de tokens), e os demais tokens de entrada pelo preço de entrada. Para um modelo sem `entradaEmCache` configurado, todos os tokens de entrada SHALL ser cobrados pelo preço de entrada. A estimativa prévia SHALL NOT presumir cache: o desconto só aparece no custo real, e a calibração (média móvel de real sobre estimado) absorve a diferença.

#### Scenario: Cobrança com cache
- **WHEN** uma chamada ao `gpt-4o-mini` tem 10.000 tokens de entrada, dos quais 8.000 em cache, e 1.000 de saída, com entrada a US$ 0,15, entrada em cache a US$ 0,075 e saída a US$ 0,60 por milhão
- **THEN** o custo é 2.000 × 0,15 + 8.000 × 0,075 + 1.000 × 0,60 dividido por 1.000.000, isto é, US$ 0,0015

#### Scenario: Modelo sem preço de cache
- **WHEN** o modelo não tem `entradaEmCache` no arquivo de preços
- **THEN** todos os tokens de entrada são cobrados pelo preço de entrada

#### Scenario: Estimativa prévia
- **WHEN** a estimativa prévia de uma etapa é calculada
- **THEN** ela não aplica desconto de cache

### Requirement: Bloco fixo de tokens da busca nos modelos mini
O sistema SHALL poder somar ao custo de uma chamada de busca web em modelo mini (`gpt-4o-mini`, `gpt-4.1-mini`) o bloco fixo de tokens de entrada que a OpenAI cobra por chamada, configurado em `config/precos-modelos.json` (`buscaWebBlocoTokensMini`, 8.000 pela página de preços de 2026-10-25), somente enquanto o `usage` da resposta não o incluir. A ativação SHALL depender de verificação com uma chamada real, registrada na documentação.

#### Scenario: Pesquisa com modelo mini
- **WHEN** a pesquisa usa um modelo mini e o `usage` não inclui o bloco fixo
- **THEN** o custo da chamada soma 8.000 tokens de entrada ao preço de entrada do modelo, além da tarifa por chamada

#### Scenario: Pesquisa com gpt-4o
- **WHEN** a pesquisa usa `gpt-4o`
- **THEN** nenhum bloco fixo é somado

### Requirement: Unidade de estimativa da pesquisa do curso
A unidade de consumo da pesquisa do curso (Etapa 2) SHALL ser a **consulta**, e
a contagem SHALL ser o número de consultas que a etapa realmente abrirá: as
planejadas, limitadas pelo teto do perfil de custo ativo, mais a consulta de
referências educacionais quando a BNCC está ativa — que não conta no teto. A
estimativa SHALL incluir, além das consultas, a chamada de economia que lê os
temas dos objetivos.

#### Scenario: Perfil limita a conta
- **WHEN** o planejamento produz 6 consultas e o perfil ativo é o Econômico, que
  admite 2
- **THEN** a estimativa é de 2 consultas, não de 6

#### Scenario: BNCC ativa
- **WHEN** a BNCC está ativa no projeto
- **THEN** a contagem soma uma consulta ao teto do perfil

### Requirement: Unidade de estimativa da curadoria de temas
A unidade de consumo da curadoria (Etapa 2.5) SHALL ser a **consulta** na
extração e o **catálogo** na consolidação: a estimativa SHALL contar uma
extração por consulta com achados e uma consolidação, somando os dois perfis.

#### Scenario: Curadoria de uma pesquisa com quatro consultas
- **WHEN** a pesquisa do curso guardou achados de 4 consultas
- **THEN** a estimativa da curadoria é de 4 extrações mais 1 consolidação

#### Scenario: Sem pesquisa gravada
- **WHEN** não há pesquisa do curso no projeto
- **THEN** a estimativa da curadoria é zero unidades, e não um número inventado a
  partir do número de aulas

### Requirement: Etapa sem estimativa é recusada com nome
`GET /api/estimativa` SHALL recusar com HTTP 400 a etapa que não tiver perfil de
consumo, e a mensagem SHALL listar as etapas aceitas, para que uma etapa nova
sem perfil apareça como erro explícito e não como estimativa calculada sobre a
unidade errada.

#### Scenario: Etapa desconhecida
- **WHEN** a rota recebe `etapa=exportacao`
- **THEN** responde 400 com a lista das etapas que têm estimativa
