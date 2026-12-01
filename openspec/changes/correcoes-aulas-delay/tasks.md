## 1. Bug 1 — Contagem de aulas

- [x] 1.1 Adicionar `numAulas` à assinatura de `planoEnsinoSkill` em `skills.js`
- [x] 1.2 Incluir "Total de aulas: N" no prompt de `planoEnsinoSkill`
- [x] 1.3 Calcular `numAulasEnsino` e passar ao `planoEnsinoSkill` no endpoint `/api/plano-ensino` (`server.js`)

## 2. Bug 2 — Delay entre aulas

- [x] 2.1 Adicionar `CONTEUDO_PAUSA_MS` (padrão 2000 ms, `Number(?? 2000)`) no `GET /api/conteudo`
- [x] 2.2 Aplicar pausa no `trabalhador()` após `processar(i)`, antes da próxima aula
- [x] 2.3 Documentar `CONTEUDO_PAUSA_MS` em `.env.example`

## 3. Testes

- [x] 3.1 Adicionar `process.env.CONTEUDO_PAUSA_MS = '0'` em `tests/setup-env.js`
- [x] 3.2 Atualizar nome/comentário do teste de timing em `geracao-retomavel.test.js`
- [x] 3.3 Confirmar 923/923 testes verdes
