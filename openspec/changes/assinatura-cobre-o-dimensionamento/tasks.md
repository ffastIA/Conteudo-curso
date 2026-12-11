## 1. O dimensionamento aplicado

- [x] 1.1 `server.js`: `dimensionamentoAula(sess)` → `{ objetivo, consolidacao, exemplos, escopo }`, com JSDoc explicando por que são os números aplicados e não as constantes
- [x] 1.2 `server.js`: incluir o dimensionamento em `assinaturaAula`, ao lado do fingerprint da pesquisa, com o motivo no comentário

## 2. Gravar para poder explicar

- [x] 2.1 `server.js`: gravar `dimensionamento` em `estadoAulas[NN]`, junto de `assinatura`
- [x] 2.2 `server.js`: mensagem por aula refeita quando o dimensionamento registrado difere do atual, nomeando a meta anterior e a atual
- [x] 2.3 `server.js`: aula sem dimensionamento registrado produz mensagem própria, sem inventar número

## 3. Documentação

- [x] 3.1 `PROJECT.md`: registrar que a assinatura cobre o dimensionamento e o que isso invalida

## 4. Testes

- [x] 4.1 `tests/unit/`: arquivo novo com bloco `@module`
- [x] 4.2 Teste: mudar a meta de prosa muda a assinatura; nível igual e meta igual não mudam
- [x] 4.3 Teste: mudar a quantidade de exemplos muda a assinatura; mudar o escopo também
- [x] 4.4 Teste: `aulaJaCompleta` devolve `false` para aula gravada sob outra meta, e `true` quando o dimensionamento é o mesmo
- [x] 4.5 Teste: aula gravada sem `dimensionamento` não conta como pronta
- [x] 4.6 Teste de integração: a Etapa 5 regenera a aula após recalibração e emite a mensagem com os dois números
- [x] 4.7 Teste: sem mudança nenhuma, a aula continua sendo pulada (não regredir a retomada)
- [x] 4.8 Sabotagens: tirar o dimensionamento da assinatura (cai 4.2/4.4); gravar sem o campo (cai 4.5); suprimir a mensagem (cai 4.6)

## 5. Fechamento

- [x] 5.1 `npm run lint:docs` sem avisos
- [x] 5.2 `npm run docs` e o catálogo no commit
- [x] 5.3 `npm test` verde
- [x] 5.4 `openspec validate --all`
- [ ] 5.5 Em curso real: reiniciar o servidor, rodar a Etapa 5 e confirmar que as aulas antigas são anunciadas como refeitas com os números certos
