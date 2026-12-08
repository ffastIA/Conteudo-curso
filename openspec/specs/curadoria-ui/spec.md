# curadoria-ui Specification

## Purpose

Tela de curadoria humana de temas (Etapa 2.5): permite ao usuário revisar, selecionar, ajustar
e confirmar os temas educacionais extraídos pela pesquisa web antes de gerar o plano de ensino.

## Requirements

### Requirement: Tela de curadoria humana de temas
O frontend SHALL exibir seção de Curadoria de Temas entre as Etapas 2 e 3, com tabela interativa
de temas, controles de seleção e filtros.

#### Scenario: Tela exibida após consolidação concluída
- **WHEN** `/api/curadoria/consolidar` emite `done`
- **THEN** a seção de Curadoria de Temas é exibida com tabela contendo todos os temas do catálogo
- **THEN** cada linha exibe: nome do tema, nível (Básico/Intermediário/Avançado), frequência, fonte(s), checkbox de seleção
- **THEN** temas com `sugerido: true` têm checkbox marcado por padrão
- **THEN** temas com `selecionado: false` têm checkbox desmarcado

#### Scenario: Filtros de visualização
- **WHEN** o usuário clica em "Todos / Sugeridos / Descartados"
- **THEN** a tabela exibe apenas os temas correspondentes ao filtro ativo

#### Scenario: Alerta ao desmarcar tema de alta frequência
- **WHEN** o usuário desmarca um tema com `frequencia >= 0.5`
- **THEN** o sistema exibe alerta inline: "Este tema aparece em X% da pesquisa. Descartá-lo pode reduzir a cobertura do curso."
- **THEN** o usuário pode confirmar ou cancelar a desseleção

#### Scenario: Nível do tema editável
- **WHEN** o usuário altera o nível de um tema (dropdown Básico/Intermediário/Avançado)
- **THEN** o novo nível é salvo localmente (refletido na confirmação posterior)

### Requirement: Confirmação das decisões de curadoria
O sistema SHALL persistir as decisões humanas de curadoria em `catalogo_temas.json` e registrar
em `curadoria_log.json` ao confirmar. O arquivo SHALL ser próprio da curadoria: o
`revisao_log.json` pertence à revisão de qualidade (Etapa 5★), guarda um objeto e é
sobrescrito por ela.

#### Scenario: Confirmação bem-sucedida
- **WHEN** o usuário clica em "Confirmar Temas" após fazer suas seleções
- **THEN** o frontend envia `POST /api/curadoria/confirmar` com `{ temas: [{ id, selecionado, nivel, motivo_exclusao? }] }`
- **THEN** o backend atualiza `scr/catalogo_temas.json` com os valores recebidos
- **THEN** o backend acrescenta entrada em `scr/curadoria_log.json` com timestamp e resumo das decisões
- **THEN** o frontend exibe confirmação de sucesso e habilita o botão de Etapa 3

#### Scenario: Confirmação sem nenhum tema selecionado bloqueada
- **WHEN** o usuário tenta confirmar com todos os temas desmarcados
- **THEN** o sistema exibe erro: "Selecione ao menos um tema para continuar."
- **THEN** o `POST /api/curadoria/confirmar` não é enviado

#### Scenario: Confirmação com motivo de exclusão
- **WHEN** o usuário desmarca um tema e preenche campo de motivo opcional
- **THEN** o `motivo_exclusao` é incluído no payload de confirmação
- **THEN** o campo `motivo_exclusao` é gravado no `catalogo_temas.json` para o tema descartado

### Requirement: Botão para adicionar tema faltante
O frontend SHALL permitir ao usuário solicitar pesquisa complementar para um tema não coberto
pela pesquisa inicial.

#### Scenario: Adição de tema complementar com sucesso
- **WHEN** o usuário clica em "Adicionar tema" e digita nome do tema
- **THEN** o frontend aciona SSE `/api/curadoria/pesquisa-complementar?tema=<nome>`
- **THEN** exibe progresso de busca web em tempo real
- **THEN** ao concluir, o novo tema aparece na tabela com badge "Complementar"

#### Scenario: Tentativa de adicionar tema duplicado
- **WHEN** o usuário digita nome de tema já existente no catálogo
- **THEN** o sistema retorna `409` e o frontend exibe: "Tema já existe no catálogo: '<nome_existente>'"
- **THEN** nenhum item novo é adicionado à tabela
