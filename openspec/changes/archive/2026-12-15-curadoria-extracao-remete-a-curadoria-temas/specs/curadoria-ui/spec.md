# Spec Delta

## MODIFIED Requirements

### Requirement: Tela de curadoria humana de temas
O frontend SHALL exibir seção de Curadoria de Temas entre as Etapas 2 e 3, com tabela interativa
de temas, controles de seleção e filtros. A coluna de origem SHALL distinguir os três valores do
catálogo — `pesquisa`, `objetivo` e `complementar` — porque a procedência mais forte que um tema
pode ter, a de ter sido declarado nos objetivos do curso, é informação de decisão para o usuário.

O estado inicial de cada checkbox SHALL seguir o campo `selecionado` do catálogo,
e SHALL NOT seguir `sugerido`. São coisas diferentes: `sugerido` é a recomendação
do modelo, `selecionado` é a decisão do servidor depois de aplicar o filtro de
níveis e a exceção dos temas dos objetivos. Marcar por `sugerido` reintroduziria
na tela o tema que o filtro de nível tinha deixado de fora. Pelo mesmo motivo o
filtro "Sugeridos" SHALL separar as linhas por `selecionado`.

Os alertas ao desmarcar um tema SHALL ser informativos: a desseleção já
aconteceu, e o usuário a desfaz remarcando o checkbox.

#### Scenario: Tela exibida após consolidação concluída
- **WHEN** `/api/curadoria/consolidar` emite `done`
- **THEN** a seção de Curadoria de Temas é exibida com tabela contendo todos os temas do catálogo
- **THEN** cada linha exibe: nome do tema, nível (Básico/Intermediário/Avançado), frequência, fonte(s), origem, checkbox de seleção
- **THEN** temas com `selecionado: true` têm checkbox marcado
- **THEN** temas com `selecionado: false` têm checkbox desmarcado, mesmo que tenham `sugerido: true`

#### Scenario: Filtros de visualização
- **WHEN** o usuário clica em "Todos / Sugeridos / Descartados"
- **THEN** a tabela exibe apenas os temas correspondentes ao filtro ativo
- **THEN** "Sugeridos" mostra as linhas com checkbox marcado e "Descartados" as demais

#### Scenario: Alerta ao desmarcar tema de alta frequência
- **WHEN** o usuário desmarca um tema cuja frequência exibida é de 50% ou mais
- **THEN** o sistema exibe alerta inline dizendo que percentual das consultas da pesquisa aquele tema cobre
- **THEN** o alerta some quando nenhum tema de alta frequência está desmarcado

#### Scenario: Nível do tema editável
- **WHEN** o usuário altera o nível de um tema (dropdown Básico/Intermediário/Avançado)
- **THEN** o novo nível é salvo localmente (refletido na confirmação posterior)

#### Scenario: Selo de origem por procedência
- **WHEN** a tabela é renderizada
- **THEN** tema com `origem: "objetivo"` exibe selo próprio, distinto do de pesquisa
- **THEN** tema com `origem: "complementar"` exibe o selo de pesquisa complementar
- **THEN** tema com `origem: "pesquisa"` exibe o selo de pesquisa

#### Scenario: Alerta ao desmarcar tema dos objetivos
- **WHEN** o usuário desmarca um tema com `origem: "objetivo"`
- **THEN** o sistema exibe alerta inline dizendo que o tema foi declarado nos objetivos do curso
- **THEN** esse alerta tem precedência sobre o de alta frequência
