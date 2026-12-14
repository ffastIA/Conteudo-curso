## 1. Servidor — manter a conexão viva

- [x] 1.1 `server.js` — helper `heartbeatSSE(res, ms = 15_000)` devolvendo `parar()`, com JSDoc em português
- [x] 1.2 Aplicar em `GET /api/conteudo`, com `parar()` no `finally`
- [x] 1.3 Aplicar em `GET /api/plano-aula` e `GET /api/aplicar-melhorias/confirmar`
- [x] 1.4 `GET /api/revisao-qualidade` passa a usar o helper no lugar do `setInterval` inline
- [x] 1.5 `app.listen` — capturar o retorno e definir `requestTimeout`, `headersTimeout` e `keepAliveTimeout`, com comentário explicando

## 2. Servidor — não perder o trabalho da aula em curso

- [x] 2.1 `gerarAulaPorSecoes` — gravar `.partial` também quando a interrupção for desconexão, não só erro de governança
- [x] 2.2 `GET /api/conteudo` — log de desconexão com tempo decorrido e aula em que parou
- [x] 2.3 `GET /api/aulas` devolve `estadoAulas` — sem isso a UI não tem como mostrar o progresso real depois de uma queda (não há evento `done`)

## 3. Cliente — reconexão automática com teto

- [x] 3.1 `public/app.js` — `calcularEsperaReconexao(tentativa)`: 2 s dobrando, teto 30 s (função pura, testável)
- [x] 3.2 `streamSSE` — opção de reconexão; `onerror` encerra o spinner, avisa, espera e refaz a chamada
- [x] 3.3 `streamSSE` — contador de falhas consecutivas, zerado ao primeiro evento da nova conexão
- [x] 3.4 `streamSSE` — `onerror` passa a tratar `decisaoPendente` em vez de descartá-la
- [x] 3.5 `streamSSE` — teto esgotado: `errLog` com orientação e `onError`, sem novas tentativas

## 4. Cliente — retomada correta e sem duplicar stream

- [x] 4.1 `parametrosDaRetomada({ aulas, refazer }, estadoAulas)`: `refazer` vira sem parâmetro; lista alvo perde as aulas já prontas (função pura, testável)
- [x] 4.2 `executarConteudo` — usar `parametrosDaRetomada` na reconexão
- [x] 4.3 Rastrear o `EventSource` ativo e recusar abrir um segundo stream
- [x] 4.4 `executarConteudo` — no erro definitivo, chamar `sincronizarEstadoAulas()` (selos + banner) além de reabilitar o botão

## 5. Documentação e testes

- [x] 5.1 JSDoc em português nas funções novas (`heartbeatSSE`, `calcularEsperaReconexao`, `parametrosDaRetomada`, `buscarEstadoAulas`, `sincronizarEstadoAulas`, `estadoAulasAtual`) e nas alteradas (`streamSSE`, `executarConteudo`, `gerarAulaPorSecoes`)
- [x] 5.2 Testes unitários de `calcularEsperaReconexao` (2→4→8→16→30, satura em 30)
- [x] 5.3 Testes unitários de `parametrosDaRetomada` (os três casos da tabela do design)
- [x] 5.4 Teste de integração: `/api/conteudo` emite `: ping` e as quatro rotas longas encerram o ciclo
- [x] 5.5 Teste da desconexão: o ramo de `gerarAulaPorSecoes` grava o parcial e devolve sem marcar a aula (verificação estrutural — como em `sse.test.js`, o mock da OpenAI não permite derrubar o cliente no meio do stream de forma determinística)
- [x] 5.6 Teste de integração: a aula já completa continua sendo pulada na requisição seguinte (regressão da retomada)
- [x] 5.7 `npm run lint:docs` sem avisos
- [x] 5.8 `npm run docs`
- [x] 5.9 `npm test` verde

## 6. Correções da revisão de código

- [x] 6.1 `parametrosDaRetomada` devolve `null` quando a lista alvo já está inteiramente pronta — `{}` fazia a retomada varrer o curso e gerar aulas não solicitadas
- [x] 6.2 `executarConteudo` — retomada sem nada pendente encerra a etapa (log, botão reabilitado, selos e banner) em vez de reabrir o stream
- [x] 6.3 `GET /api/conteudo` recusa sessão sem curso configurado (servidor reiniciado) com evento `error` claro, antes de chegar em `planLessons`
- [x] 6.4 `gerarAulaPorSecoes` recebe `preview` e não grava `.partial` em pré-visualização (desconexão e governança)
- [x] 6.5 Testes das três correções e specs atualizadas (`retomar-geracao-ui`, `sse-client-disconnect`)

## 7. Verificação manual

- [ ] 7.1 Curso longo: passar das 5 primeiras aulas sem queda (teste do heartbeat)
- [ ] 7.2 Derrubar só a conexão no meio da aula 3 (desligar a rede/Wi-Fi por ~10 s, mantendo `node server.js` rodando): o log avisa a espera, o spinner para, e a geração continua da aula 3 sem refazer 1 e 2
- [ ] 7.3 Deixar a conexão caída até esgotar o teto: erro claro, botão habilitado e banner "↻ Retomar geração" visível com as aulas preservadas
- [x] 7.4 Reiniciar o servidor no meio da geração: a reconexão recebe "a sessão do curso não está mais ativa", a etapa encerra e nenhuma aula nova é gerada — verificado em 08/12/2026, sem querer: o servidor caiu durante a aula 2 de uma geração real; o log mostrou "Conexão perdida — retomando em 2s (tentativa 1 de 5)", depois a recusa da sessão, e nenhuma aula nova foi gerada
