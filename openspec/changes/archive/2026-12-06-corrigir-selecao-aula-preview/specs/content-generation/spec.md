# Spec Delta

## ADDED Requirements

### Requirement: Reaproveitamento do plano de aulas já existente
`GET /api/conteudo` SHALL reaproveitar `sess.aulas` sempre que a lista já tiver pelo menos `numAulasEsperado` aulas, chamando `planLessons()` apenas quando a lista estiver ausente, vazia ou mais curta que o esperado. Um plano com MAIS aulas que `numAulasEsperado` é válido (a fórmula `carga × 60 ÷ duração` é um mínimo estimado) e SHALL NOT provocar replanejamento. Em modo preview (`preview=1`) o sistema SHALL NOT replanejar em nenhuma hipótese: o preview SHALL usar exatamente a lista que o cliente consultou em `GET /api/aulas`, e SHALL emitir evento SSE `error` quando não houver plano de aulas disponível.

#### Scenario: Plano com mais aulas que a fórmula é mantido
- **WHEN** `sess.aulas` tem 8 aulas e `numAulasEsperado` é 7
- **THEN** as 8 aulas são usadas como estão
- **AND** `planLessons()` não é chamado
- **AND** nenhuma chamada à OpenAI é feita para replanejar

#### Scenario: Plano mais curto que o esperado é replanejado
- **WHEN** `sess.aulas` tem 3 aulas e `numAulasEsperado` é 7
- **THEN** `planLessons()` é chamado e o resultado substitui `sess.aulas`

#### Scenario: Índices permanecem estáveis entre o modal e o SSE
- **WHEN** o usuário escolhe a aula 7 no modal de seleção
- **AND** em seguida a UI chama `GET /api/conteudo?preview=1&aulaIdx=6`
- **THEN** a aula de índice 6 na requisição SSE é a mesma aula 7 listada no modal

#### Scenario: Preview sem plano de aulas responde erro
- **WHEN** o cliente chama `GET /api/conteudo?preview=1` e `sess.aulas` está vazio
- **THEN** o servidor emite evento SSE `error` pedindo que o plano de aulas seja gerado antes
- **AND** não chama `planLessons()`
