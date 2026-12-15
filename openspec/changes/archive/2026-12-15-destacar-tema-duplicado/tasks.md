## 1. Tela aponta o tema existente

- [x] 1.1 `public/style.css`: classe `.tema-realcado`, com o comentário do porquê
- [x] 1.2 `public/app.js`: no ramo `msg.status === 409`, achar `tr[data-id]` pelo `id` do tema do evento, `scrollIntoView` e aplicar a classe
- [x] 1.3 `public/app.js`: remover a classe depois de alguns segundos, para o realce não virar estado da linha
- [x] 1.4 `public/app.js`: linha ausente não quebra nada — a mensagem sai do mesmo jeito

## 2. Specs

- [x] 2.1 Delta `curadoria-temas` MODIFIED: deduplicação é recusa 409 nomeando o tema, sem busca, com realce na tela
- [x] 2.2 Delta `curadoria-temas`: remover o cenário "Nova pesquisa focada" (o de "como ensinar")
- [x] 2.3 Delta `curadoria-ui` MODIFIED: localizar, rolar até e realçar; cenário da linha ausente

## 3. Testes

- [x] 3.1 `tests/unit/`: arquivo novo com bloco `@module`
- [x] 3.2 Teste: o ramo do 409 procura a linha pelo `id` vindo do evento (não por índice nem por nome)
- [x] 3.3 Teste: o ramo do 409 rola até a linha e aplica a classe de realce
- [x] 3.4 Teste: a classe de realce existe em `public/style.css`
- [x] 3.5 Teste: o realce é removido depois (não fica preso na linha)
- [x] 3.6 Sabotagem: tirar o `scrollIntoView` derruba 3.3; tirar a classe do CSS derruba 3.4

## 4. Verificação

- [x] 4.1 `openspec validate --all` sem erros
- [x] 4.2 `npm run lint:docs` sem avisos
- [x] 4.3 `npm test` verde
