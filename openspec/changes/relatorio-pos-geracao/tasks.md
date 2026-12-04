## 1. Backend — Limpeza do disjuntor ao concluir geração

- [x] 1.1 Em `server.js`, após `saveProject(sess)` (linha ~4598) e antes de `const incompletas = aulasIncompletas(sess)`, adicionar: se `sess.uso?.disjuntor` existir, zerar para `null` e chamar `governanca.gravarUso(sess)`
- [x] 1.2 Verificar que `governanca` está acessível no escopo do handler de `GET /api/conteudo` (já usado em outras partes do arquivo)

## 2. Frontend — Relatório resumido no log da Etapa 5

- [x] 2.1 Em `public/app.js`, na função `onDone` de `executarConteudo` (~linha 1168), após a chamada a `renderEstadosAulas`, calcular totais (`nCompletas`, `nCurtas`, `nIncompletas`) a partir de `Object.values(msg?.estadoAulas || {})`
- [x] 2.2 Emitir mensagem de log via `addLog(logPanel, ...)` com total de aulas e contadores por estado (omitir linha do contador se for zero); executar somente quando `!msg?.preview`

## 3. Testes e verificação

- [x] 3.1 Executar `npm test` e confirmar que a suíte continua verde
- [x] 3.2 Executar `npm run lint:docs` e confirmar sem avisos
- [x] 3.3 Executar `npm run docs` e incluir `docs/tutoriais/catalogo-de-prompts.md` no commit
