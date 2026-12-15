# Spec Delta

## MODIFIED Requirements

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
