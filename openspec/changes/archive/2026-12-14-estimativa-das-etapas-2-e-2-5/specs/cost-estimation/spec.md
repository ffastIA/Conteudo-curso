# cost-estimation (delta)

## MODIFIED Requirements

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

## ADDED Requirements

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
