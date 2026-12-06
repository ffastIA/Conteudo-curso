## 1. Servidor — decisão `continuar` e liberação por unidade

- [x] 1.1 `orcamento.js` `usoVazio()` — acrescentar `liberadas: {}`
- [x] 1.2 `orcamento.js` `DECISOES` — acrescentar `'continuar'`
- [x] 1.3 `orcamento.js` `ajustar()` — ramo `continuar`: grava `uso.liberadas[d.unidade]`, sem tocar em `uso.limites`
- [x] 1.4 `orcamento.js` `verificarUnidade()` — sair cedo quando a unidade está liberada
- [x] 1.5 `orcamento.js` — exportar `unidadeLiberada` e `limparLiberadas`
- [x] 1.6 `server.js` — descartar `uso.liberadas` junto com `uso.disjuntor` ao concluir a geração completa e o preview

## 2. Cliente — painel do disjuntor

- [x] 2.1 `public/orcamento.js` `motivoDoDisjuntor()` — "por que parou" com gasto real × previsto
- [x] 2.2 `public/orcamento.js` `blocoSituacaoDisjuntor()` / `limiteVigente()` — limite vigente, perfil ativo, gasto/saldo do projeto (linhas sem dado são omitidas); novo parâmetro `detalhes` em `mostrarDecisaoOrcamento`
- [x] 2.3 `public/orcamento.js` — ação "Continuar <unidade>" (só motivo `custo`), enviando `decisao: 'continuar'`
- [x] 2.4 `public/orcamento.js` `acaoDecisaoHtml()` / `hintAumentarLimite()` — rótulos orientados ao resultado com os números reais
- [x] 2.5 `public/orcamento.js` — botão "Parar por agora" (`concluirDecisao(false)`, sem chamar o servidor)
- [x] 2.6 `public/style.css` — `.orcamento-situacao` e `.orcamento-acao`

## 3. Cliente — retomada automática

- [x] 3.1 `public/app.js` `streamSSE` — opção `onRetomar`, acionada quando a decisão resolve `true`
- [x] 3.2 `public/app.js` — `onRetomar` em `executarPreview`, `executarConteudo` e na aplicação de melhorias

## 4. Documentação e testes

- [x] 4.1 JSDoc em português nas funções novas (`orcFator`, `motivoDoDisjuntor`, `limiteVigente`, `blocoSituacaoDisjuntor`, `acaoDecisaoHtml`, `hintAumentarLimite`, `unidadeLiberada`, `limparLiberadas`) e nas alteradas (`decidirDisjuntor`, `mostrarDecisaoOrcamento`, `streamSSE`, `ajustar`, `verificarUnidade`, `usoVazio`)
- [x] 4.2 Testes em `tests/unit/orcamento.test.js`: `continuar` grava `liberadas` e não altera `limites`; unidade liberada não dispara; aula seguinte continua protegida; `continuar` sem disparo pendente é recusada
- [x] 4.3 `tests/integration/conteudo-secoes.test.js` — `uso.liberadas` vazio após preview concluído
- [x] 4.4 `npm run lint:docs` sem avisos
- [x] 4.5 `npm run docs`
- [x] 4.6 `npm test` verde — 54 suítes, 816 testes

## Nota de verificação

A renderização do painel foi validada fora do navegador, com DOM simulado: HTML
balanceado, sem `undefined`/`NaN`, e as ações corretas por motivo (com `continuar`
e `pular` apenas quando há unidade). **Falta conferir estilo e espaçamento reais
no navegador**, com o servidor reiniciado — para forçar o disparo, use
`"limites": { "fatorCusto": 0.01 }` no `scr/uso.json` de um curso descartável.
