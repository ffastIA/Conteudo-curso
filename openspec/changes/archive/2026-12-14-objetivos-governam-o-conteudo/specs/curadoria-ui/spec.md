# Spec Delta

## MODIFIED Requirements

### Requirement: Tela de curadoria humana de temas
O frontend SHALL exibir seção de Curadoria de Temas entre as Etapas 2 e 3, com tabela interativa
de temas, controles de seleção e filtros. A coluna de origem SHALL distinguir os três valores do
catálogo — `pesquisa`, `objetivo` e `complementar` — porque a procedência mais forte que um tema
pode ter, a de ter sido declarado nos objetivos do curso, é informação de decisão para o usuário.

#### Scenario: Tela exibida após consolidação concluída
- **WHEN** `/api/curadoria/consolidar` emite `done`
- **THEN** a seção de Curadoria de Temas é exibida com tabela contendo todos os temas do catálogo
- **THEN** cada linha exibe: nome do tema, nível (Básico/Intermediário/Avançado), frequência, fonte(s), origem, checkbox de seleção
- **THEN** temas com `sugerido: true` têm checkbox marcado por padrão
- **THEN** temas com `selecionado: false` têm checkbox desmarcado

#### Scenario: Selo de origem por procedência
- **WHEN** a tabela é renderizada
- **THEN** tema com `origem: "objetivo"` exibe selo próprio, distinto do de pesquisa
- **THEN** tema com `origem: "complementar"` exibe o selo de pesquisa complementar
- **THEN** tema com `origem: "pesquisa"` exibe o selo de pesquisa

#### Scenario: Filtros de visualização
- **WHEN** o usuário clica em "Todos / Sugeridos / Descartados"
- **THEN** a tabela exibe apenas os temas correspondentes ao filtro ativo

#### Scenario: Alerta ao desmarcar tema de alta frequência
- **WHEN** o usuário desmarca um tema com `frequencia >= 0.5`
- **THEN** o sistema exibe alerta inline: "Este tema aparece em X% da pesquisa. Descartá-lo pode reduzir a cobertura do curso."
- **THEN** o usuário pode confirmar ou cancelar a desseleção

#### Scenario: Alerta ao desmarcar tema dos objetivos
- **WHEN** o usuário desmarca um tema com `origem: "objetivo"`
- **THEN** o sistema exibe alerta inline dizendo que o tema foi declarado nos objetivos do curso
- **THEN** o usuário pode confirmar ou cancelar a desseleção

#### Scenario: Nível do tema editável
- **WHEN** o usuário altera o nível de um tema (dropdown Básico/Intermediário/Avançado)
- **THEN** o novo nível é salvo localmente (refletido na confirmação posterior)
