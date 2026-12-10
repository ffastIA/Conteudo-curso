# Tarefas

## 1. A guarda do watch fala primeiro (`server.js`)
- [x] 1.1 Mover `barrarSobWatch(res, '<etapa>')` para antes de `barrarSemProjeto(sess, res)` nas 11 rotas em que as duas linhas são adjacentes.
- [x] 1.2 Fazer o mesmo em `/api/metodologia`, onde há um comentário entre as duas.
- [x] 1.3 Conferir que `/api/conteudo` já está correta (não usa `barrarSemProjeto`).

## 2. A recusa cobre o passo seguinte (`server.js`)
- [x] 2.1 A mensagem de `barrarSobWatch` avisa que parar o servidor apaga a sessão, que o projeto precisará ser recarregado e que nada se perde em disco.

## 3. O aviso acompanha a rolagem (`public/index.html`)
- [x] 3.1 `position:sticky; top:0` e `z-index` no `#bannerSessaoPerdida`.

## 4. Testes
- [x] 4.1 `tests/unit/guarda-sob-watch.test.js`: trocar o invariante de ordem — a guarda vem antes de `barrarSemProjeto` **e** de `barrarEtapaEmCurso`.
- [x] 4.2 Caso novo: sob watch e sem projeto, a recusa é a do watch.
- [x] 4.3 Caso novo: a mensagem fala do custo do reinício.
- [x] 4.4 `tests/integration/sessao-sem-projeto.test.js`: apagar `WATCH_REPORT_DEPENDENCIES` no bloco que exige `semProjeto` (fragilidade latente) e cobrir a precedência.
- [x] 4.5 `tests/unit/sessao-perdida-ui.test.js`: a faixa é fixa e não há rolagem automática.
- [x] 4.6 Sabotagem: devolver a ordem antiga; tirar o `sticky`.
- [x] 4.7 `npm test`, `npm run lint:docs`, `npm run docs` verdes.
