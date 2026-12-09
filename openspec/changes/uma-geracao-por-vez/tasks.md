## 1. Mecanismo da trava (`server.js`)

- [ ] 1.1 Criar o estado da trava na sessão (etapa em curso + referência à conexão dona, usando o contexto que `clientAbort` já devolve), com JSDoc em português descrevendo escopo e tempo de vida
- [ ] 1.2 Implementar `barrarEtapaEmCurso(sess, res, etapa)` no mesmo molde de `barrarSemProjeto`: devolve booleano, emite `{type:'error', message}` com HTTP 200 nomeando a etapa em curso e encerra o stream
- [ ] 1.3 Implementar a tomada de posse: se a conexão dona já está desconectada, a nova requisição assume a trava em vez de ser recusada
- [ ] 1.4 Registrar a liberação em `res.on('close')`, não em `finally`, de modo que conclusão, erro, desconexão e exceção soltem a trava
- [ ] 1.5 Registrar no `logger` a concessão, a recusa e a tomada de posse, sem dado de curso que identifique cliente

## 2. Aplicação nas rotas SSE geradoras (`server.js`)

- [ ] 2.1 Aplicar a guarda em `/api/plano-aula`, **antes** da remoção do manifesto e dos `plano_aula{NN}.txt` do caminho `refazer=1`
- [ ] 2.2 Aplicar a guarda em `/api/conteudo`, conferindo que a reconexão automática da Etapa 5 continua funcionando (tomada de posse)
- [ ] 2.3 Aplicar a guarda em `/api/plano-ensino`, `/api/pesquisa-modulos` e `/api/search`
- [ ] 2.4 Aplicar a guarda em `/api/curadoria/extrair`, `/api/curadoria/consolidar` e `/api/curadoria/pesquisa-complementar`
- [ ] 2.5 Aplicar a guarda em `/api/qualidade`, `/api/ppc`, `/api/revisao-qualidade` e `/api/aplicar-melhorias/confirmar`
- [ ] 2.6 Revisar a lista final contra `grep` de `sseHeaders(res)` em `server.js`, confirmando que nenhuma rota geradora ficou de fora e que nenhuma rota de leitura entrou

## 3. Cliente (`public/app.js`)

- [ ] 3.1 Em `executarPlanoAula()`, desabilitar `btnPlanoAulaRefazer` junto com `btnPlanoAula`, e reabilitar os dois em `onDone` e em `onError`
- [ ] 3.2 Revisar as demais etapas: todo botão que dispara geração (principal, "refazer", "retomar") desabilita e reabilita em par
- [ ] 3.3 Conferir que a recusa pela trava chega como `error` e reabilita os botões da etapa recusada

## 4. Documentação

- [ ] 4.1 JSDoc em português nas funções novas de `server.js`, com `@param`/`@returns` e `@example`
- [ ] 4.2 Rodar `npm run lint:docs` e `npm run docs`, incluindo `docs/tutoriais/catalogo-de-prompts.md` no commit

## 5. Testes

- [ ] 5.1 `tests/integration/` — segunda chamada da mesma rota com uma execução em curso é recusada com 200 + `text/event-stream` + evento `error` único, e o stream encerra
- [ ] 5.2 `tests/integration/` — `GET /api/plano-aula?refazer=1` recusado NÃO apaga o manifesto nem os `plano_aula{NN}.txt` (assertiva sobre o disco, não só sobre o evento)
- [ ] 5.3 `tests/integration/` — chamada de etapa **diferente** com outra em curso também é recusada
- [ ] 5.4 `tests/integration/` — sessões distintas não se bloqueiam
- [ ] 5.5 `tests/integration/` — liberação: após `done`, após `error` e após desconexão do cliente, a chamada seguinte prossegue
- [ ] 5.6 `tests/unit/` — tomada de posse: trava de conexão desconectada é concedida à nova requisição; trava de conexão viva é mantida
- [ ] 5.7 `tests/integration/` — a reconexão automática da Etapa 5 (`retomar-geracao-ui`) continua passando com a trava ativa
- [ ] 5.8 `tests/integration/` — cobertura rota a rota: cada uma das doze rotas listadas no spec recusa a segunda chamada
- [ ] 5.9 `npm test` verde (suíte inteira) e `npm run test:coverage` acima do gate de 70%
