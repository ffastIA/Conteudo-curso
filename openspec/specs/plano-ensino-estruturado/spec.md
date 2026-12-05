# plano-ensino-estruturado Specification

## Purpose

O plano de ensino passa a depender de um catálogo de temas curado (Etapa 2.5): a geração
só ocorre quando há temas selecionados, e esses temas são passados como lista estruturada
para `planoEnsinoSkill` garantir cobertura completa no plano.

## Requirements

### Requirement: Plano de ensino exige catálogo de temas confirmado
O sistema SHALL verificar a existência de `scr/catalogo_temas.json` antes de executar
`/api/plano-ensino`, retornando erro orientativo quando ausente.

#### Scenario: Catálogo ausente bloqueia geração do plano
- **WHEN** o usuário aciona `/api/plano-ensino` sem `scr/catalogo_temas.json`
- **THEN** o sistema responde `400 { error: 'Execute a Curadoria de Temas (Etapa 2.5) antes de gerar o Plano de Ensino.' }`
- **THEN** nenhum token é consumido

#### Scenario: Catálogo sem temas selecionados bloqueia geração
- **WHEN** `catalogo_temas.json` existe mas nenhum tema tem `selecionado: true`
- **THEN** o sistema responde `400 { error: 'Nenhum tema selecionado no catálogo. Confirme ao menos um tema na Curadoria de Temas.' }`

#### Scenario: Catálogo com temas selecionados permite geração
- **WHEN** `catalogo_temas.json` contém ao menos um tema com `selecionado: true`
- **THEN** `/api/plano-ensino` prossegue normalmente para `planoEnsinoSkill`

### Requirement: Skill de plano de ensino recebe temas estruturados
O sistema SHALL passar os temas curados como lista estruturada para `planoEnsinoSkill`,
além do bloco de pesquisa existente.

#### Scenario: Prompt inclui lista de temas aprovados
- **WHEN** `planoEnsinoSkill` é chamado com temas selecionados
- **THEN** o prompt contém bloco "## Temas aprovados para o plano" com lista de `{ tema, nivel, sinonimos }` dos temas com `selecionado: true`
- **THEN** o prompt instrui o modelo a garantir que todo tema aprovado apareça em ao menos um módulo

#### Scenario: Tema aprovado sem módulo detectado
- **WHEN** o plano de ensino gerado não contém módulo cobrindo tema com `selecionado: true`
- **THEN** o sistema loga aviso com o tema não coberto
- **THEN** o plano é entregue normalmente (sem regeneração automática — Jaccard só é informativo)

### Requirement: Carregamento de projeto restaura catálogo de temas
O sistema SHALL restaurar `sess.catalogoTemas` ao carregar um projeto que já passou pela curadoria.

#### Scenario: Projeto com curadoria concluída é carregado
- **WHEN** o usuário carrega um projeto que tem `scr/catalogo_temas.json`
- **THEN** `sess.catalogoTemas` é populado com o conteúdo do arquivo
- **THEN** a seção de Curadoria de Temas no frontend exibe os temas já curados

#### Scenario: Projeto sem curadoria é carregado
- **WHEN** o usuário carrega um projeto sem `scr/catalogo_temas.json`
- **THEN** `sess.catalogoTemas` permanece `null`
- **THEN** a seção de Curadoria de Temas exibe estado inicial (botão "Extrair Tópicos")
