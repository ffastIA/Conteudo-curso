# Spec Delta

## MODIFIED Requirements

### Requirement: Plano de ensino exige catálogo de temas confirmado
O sistema SHALL verificar a existência de `scr/catalogo_temas.json` antes de executar
`/api/plano-ensino`, recusando com erro orientativo quando ausente.

A recusa SHALL chegar como evento `error` em resposta 200, e SHALL NOT ser status
4xx: a rota é consumida por `EventSource`, que não lê corpo de resposta não-200,
então o usuário veria "Erro de conexão com o servidor" em vez da orientação (ver
`sse-error-contract`).

#### Scenario: Catálogo ausente bloqueia geração do plano
- **WHEN** o usuário aciona `/api/plano-ensino` sem `scr/catalogo_temas.json`
- **THEN** a resposta é 200 com um evento `error` e a mensagem "Catálogo de temas não encontrado. Execute a Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino."
- **THEN** nenhum token é consumido

#### Scenario: Catálogo sem temas selecionados bloqueia geração
- **WHEN** `catalogo_temas.json` existe mas nenhum tema tem `selecionado: true`
- **THEN** a resposta é 200 com um evento `error` e a mensagem "Nenhum tema selecionado no catálogo. Confirme ao menos um tema na Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino."

#### Scenario: Catálogo com temas selecionados permite geração
- **WHEN** `catalogo_temas.json` contém ao menos um tema com `selecionado: true`
- **THEN** `/api/plano-ensino` prossegue normalmente para `planoEnsinoSkill`
