## 1. Helper do contrato SSE

- [x] 1.1 `server.js`: estender `sseError(res, message, extras = {})` para mesclar campos extras no evento, mantendo `type` e `message` sempre presentes; atualizar o JSDoc (`@param extras`, `@example` com o 409)

## 2. Converter as nove recusas

- [x] 2.1 `server.js` — `GET /api/curadoria/extrair`: converter as recusas de "Pesquisa não encontrada…" e "Nenhum resultado de pesquisa disponível…" para `sseError`, com as mensagens inalteradas
- [x] 2.2 `server.js` — `GET /api/curadoria/consolidar`: converter "Tópicos extraídos não encontrados…"
- [x] 2.3 `server.js` — `GET /api/curadoria/pesquisa-complementar`: converter "Informe o parâmetro ?tema=NomeDoTema" e "Catálogo de temas não encontrado…"
- [x] 2.4 `server.js` — `GET /api/curadoria/pesquisa-complementar`: converter a recusa por duplicata com `{ status: 409, tema: duplicata }`
- [x] 2.5 `server.js` — `GET /api/plano-ensino`: converter as três recusas (catálogo ausente, catálogo inválido, nenhum tema selecionado)

## 3. Frontend

- [x] 3.1 `public/app.js`: criar `unmarkDone(step)` ao lado de `markDone`, com JSDoc
- [x] 3.2 `public/app.js`: dar `else` ao bloco do catálogo em `carregarProjetoPorPasta` — zerar `catalogoLocal`, esvaziar `#tbodyCatalogo`, esconder `#catalogoCard` e `#btnRegenerarCatalogo`, desmarcar a Etapa 2.5
- [x] 3.3 `public/app.js`: conferir que o ramo `msg.status === 409` de `adicionarTemaComplementar` exibe a mensagem certa agora que o evento chega

## 4. Documentação

- [x] 4.1 `PROJECT.md`: registrar que as quatro rotas respondem recusa por evento SSE (seção de rotas/§4 SSE Events), se houver menção a 4xx nessas rotas

## 5. Testes

- [x] 5.1 `tests/unit/`: teste de guarda que varre o `server.js` e falha se uma rota que chama `sseHeaders` recusar com `res.status(4xx).json` antes
- [x] 5.2 `tests/integration/recusa-sse-chega-ao-usuario.test.js`: um teste por recusa convertida (9), conferindo status 200, `content-type` `text/event-stream` e a mensagem exata
- [x] 5.3 `tests/integration/recusa-sse-chega-ao-usuario.test.js`: a recusa por duplicata leva `status: 409` e o tema existente no evento
- [x] 5.4 `tests/unit/`: teste de UI — projeto sem catálogo limpa tabela/cartão/seleção e desmarca a Etapa 2.5; projeto com catálogo continua renderizando
- [x] 5.5 Sabotagens: reverter uma recusa para `res.status(400).json` (devem cair a guarda e a integração da rota) e remover o `else` do catálogo (deve cair o teste de UI)
- [x] 5.6 `npm run lint:docs`, `npm run docs`, `npm test` e `openspec validate --all` verdes

## 6. Verificação na tela (requer o usuário)

- [ ] 6.1 Na Etapa 2.5 de um projeto sem catálogo, pedir tema complementar e ver a mensagem que explica o que falta, não "Erro de conexão"
- [ ] 6.2 Pedir um tema que já está no catálogo e ver "⚠️ Tema já existe no catálogo."
- [ ] 6.3 Carregar um projeto sem catálogo com outro exibido na tela e ver a tabela sumir
