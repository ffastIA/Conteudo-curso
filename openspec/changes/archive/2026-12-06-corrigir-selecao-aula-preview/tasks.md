## 1. Servidor — estabilidade do plano de aulas

- [x] 1.1 `server.js` — `saveProject()` preserva `projeto.aulas` quando `sess.aulas` está vazio
- [x] 1.2 `server.js` `/api/conteudo` — reaproveitar `sess.aulas` com `>= numAulasEsperado` em vez de `===`
- [x] 1.3 `server.js` `/api/conteudo` — em `preview=1`, nunca chamar `planLessons`; sem plano, emitir `error`

## 2. Servidor — índice de preview e disjuntor

- [x] 2.1 `server.js` `/api/conteudo` — `aulaIdx` fora do intervalo emite `error` SSE em vez de cair para 0; ausência do parâmetro mantém 0
- [x] 2.2 `server.js` `/api/conteudo` — limpar `sess.uso.disjuntor` no `done` de sucesso do preview

## 3. Cliente — modal de seleção e overlay de orçamento

- [x] 3.1 `public/app.js` `abrirModalSelecionarAula` — auto-selecionar só com `length === 1`; com 0 aulas, avisar e abortar
- [x] 3.2 `public/orcamento.js` `decidirDisjuntor` — esconder `orcamentoOverlay` e `orcamentoDecisao` após a decisão (helper `fecharAposDecisao`)
- [x] 3.3 `public/orcamento.js` `decidirPausaOrcamento` — mesmo fechamento do painel

## 4. Documentação e testes

- [x] 4.1 JSDoc em português atualizado: `abrirModalSelecionarAula`, `decidirDisjuntor`, `decidirPausaOrcamento`, novo `fecharAposDecisao`; comentário de bloco de `GET /api/conteudo` e de `saveProject`
- [x] 4.2 Testes em `tests/integration/conteudo-secoes.test.js`: plano com mais aulas não é replanejado; preview sem plano responde `error`; `saveProject` preserva aulas; `aulaIdx` fora do intervalo e não numérico respondem `error`; preview sem `aulaIdx` usa a aula 1; preview concluído libera o disjuntor
- [x] 4.3 `npm run lint:docs` sem avisos
- [x] 4.4 `npm run docs` executado
- [x] 4.5 `npm test` verde — 54 suítes, 812 testes
