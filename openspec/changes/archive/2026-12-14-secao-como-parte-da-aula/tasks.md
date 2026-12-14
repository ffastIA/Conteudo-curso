## 1. `conteudo-secoes.js` — tipo e limpeza

- [x] 1.1 `tipoDaSecao(secao)` — devolve `'sinótico' | 'sintese' | 'conteudo'`, nunca `null`; deduz do título quando `tipo` falta ou está fora do enum
- [x] 1.2 `parseRoteiroAula(resposta, { primeiraAula } = {})` — normaliza o `tipo` de cada seção, move a sinótica para a primeira posição e a remove quando `primeiraAula`
- [x] 1.3 `limparFechamentosForaDeEscopo(secoes, { ultimaAula } = {})` — remove por tipo os blocos não permitidos, do marcador até o próximo heading ou o fim; idempotente; devolve `{ removidos }`
- [x] 1.4 Exportar `tipoDaSecao` e `limparFechamentosForaDeEscopo`

## 2. `skills.js` — escopo da seção no prompt

- [x] 2.1 Importar `./conteudo-secoes` (sem ciclo: ele não importa `skills.js`)
- [x] 2.2 `orientacoesBlock(orientacoes, { escopo } = {})` — nota de escopo de aula quando `escopo: 'secao'`
- [x] 2.3 `orientacoesRegras(orientacoes, secao)` — decidir por `tipoDaSecao`, sem tratar tipo ausente como síntese
- [x] 2.4 `estruturaFixaBlock(ctx, secao)` — regras por tipo (`conteudo` / `sinótico` / `sintese` / aula inteira), com proibições nominais
- [x] 2.5 `secaoConteudoSkill` — bloco "ESCOPO DESTA CHAMADA" no prefixo estável; remover a injeção duplicada de `orientacoesBlock`; `sintese`/`sinótico` passam a usar `tipoDaSecao`
- [x] 2.6 `expandirSecaoSkill` — receber `secao` com tipo e o contexto de posição; concatenar `orientacoesRegras` e `estruturaFixaBlock`

## 3. `server.js` — propagação e limpeza

- [x] 3.1 `gerarAulaPorSecoes` — `parseRoteiroAula(…, { primeiraAula: i === 0 })`
- [x] 3.2 `gerarAulaPorSecoes` — propagar `tipo: s.tipo` no objeto da seção (a correção central)
- [x] 3.3 `gerarAulaPorSecoes` — aplicar a limpeza após o laço de seções e após o laço de expansão, acumulando `removidos`
- [x] 3.4 `gerarAulaPorSecoes` — emitir evento SSE `warning` e `logger.warn` quando houver remoções (o `server.js` não usa `console.*` solto — `tests/integration/custo-logs.test.js` impede)
- [x] 3.5 `gerarAulaPorSecoes` — passar `orientacoes`, `index` e `total` a `expandirSecaoSkill`

## 4. Documentação e testes

- [x] 4.1 JSDoc em português nas funções novas (`tipoDaSecao`, `limparFechamentosForaDeEscopo`) e nas alteradas (`parseRoteiroAula`, `orientacoesBlock`, `orientacoesRegras`, `estruturaFixaBlock`, `secaoConteudoSkill`, `expandirSecaoSkill`, `gerarAulaPorSecoes`)
- [x] 4.2 `PROJECT.md` §5 — acrescentar `orientacoesBlock`, `orientacoesRegras` e `estruturaFixaBlock` à lista de helpers de prompt
- [x] 4.3 Testes unitários de `tipoDaSecao` (tipo explícito, deduzido do título, fora do enum, seção comum)
- [x] 4.4 Testes unitários de `parseRoteiroAula` (sinótico movido para o início, removido na primeira aula, síntese segue por último)
- [x] 4.5 Testes unitários de `limparFechamentosForaDeEscopo` (conteúdo, sinótico, síntese, última aula, idempotência, variação de emoji e negrito)
- [x] 4.6 `tests/unit/prompt-prefixo.test.js` — proibições na seção de conteúdo, obrigação na síntese, sinótico sem subseções técnicas, `## Orientações do Instrutor` uma única vez
- [x] 4.7 `tests/integration/conteudo-secoes.test.js` — mock que devolve fechamentos em toda seção: o texto final só os mantém na síntese e um `warning` é emitido
- [x] 4.8 `npm run lint:docs` sem avisos
- [x] 4.9 `npm run docs` (o catálogo de prompts muda e entra no commit)
- [x] 4.10 `npm test` verde

## 5. Verificação manual

- [ ] 5.1 Com `node server.js`, gerar a prévia da aula 7 do curso do relato e conferir: Quadro Sinótico em tabela sem subseções técnicas nem fechamentos; seções intermediárias terminando só com a Verificação; Dica de Ouro e "📌 Na Próxima Aula" uma única vez, na Síntese, referindo-se à aula 8
