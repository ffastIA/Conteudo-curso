# Tarefas

## 1. Guarda de recarga automática (`server.js`)
- [x] 1.1 `sobSupervisorDeRecarga()`: lê `WATCH_REPORT_DEPENDENCIES`; ausência libera.
- [x] 1.2 `PERMITIR_GERACAO_SOB_WATCH` como escotilha explícita.
- [x] 1.3 `barrarSobWatch(res, etapa)` no molde de `barrarSemProjeto` (emite `error`, encerra, devolve `true`).
- [x] 1.4 Chamar a guarda no topo de cada rota SSE geradora, ao lado de `barrarSemProjeto`.
- [x] 1.5 `registrarSubida()` marca a subida feita sob supervisor.
- [x] 1.6 Exportar `sobSupervisorDeRecarga` e `barrarSobWatch` para os testes.
- [x] 1.7 Documentar `PERMITIR_GERACAO_SOB_WATCH` no `.env.example`.

## 2. `/api/aulas` entra na detecção (`server.js`)
- [x] 2.1 Acrescentar `semProjeto: true` à resposta quando `!temProjeto(sess)`, mantendo 200 e `aulas: []`.
- [x] 2.2 Alinhar a guarda da restauração lazy a `temProjeto` (`nome` **ou** `pastaProjeto`).

## 3. Mensagem certa e recuperação (`public/app.js`, `public/index.html`)
- [x] 3.1 `abrirModalSelecionarAula`: separar sessão perdida, falha de comunicação e Etapa 4 ausente.
- [x] 3.2 `buscarEstadoAulas`: acender o banner ao ver `semProjeto`.
- [x] 3.3 Guardar `pastaProjeto` no `localStorage` ao salvar a Etapa 1 e ao carregar projeto.
- [x] 3.4 Botão "Recarregar projeto" no `#bannerSessaoPerdida`, reusando `carregarProjetoPorPasta`.
- [x] 3.5 Sem pasta guardada, o botão não aparece.

## 4. Documentação
- [x] 4.1 `CLAUDE.md`: a regra do `--watch` passa a ser aplicada pelo servidor.
- [ ] 4.2 `PROJECT.md`: contagem de capabilities 59 → 60 **no arquivamento**, não
      agora: a capability só passa a existir em `openspec/specs/` quando a change
      for arquivada, e `tests/unit/docs-sincronizadas.test.js` conta o que existe.

## 5. Testes
- [x] 5.1 `tests/unit/guarda-sob-watch.test.js`: detecção, ausência libera, escotilha.
- [x] 5.2 `tests/integration/aulas-sem-projeto.test.js`: `semProjeto` em `/api/aulas`; rotas geradoras recusadas sob watch; rotas de leitura intactas.
- [x] 5.3 `tests/unit/sessao-perdida-ui.test.js`: banner com ação, três casos do modal, `localStorage`.
- [x] 5.4 Sabotagem: remover `semProjeto`, neutralizar a guarda — conferir que os testes pegam.
- [x] 5.5 `npm test`, `npm run lint:docs`, `npm run docs` verdes; catálogo no commit.
