## 1. Backend — restauração lazy em GET /api/aulas

- [ ] 1.1 Em `server.js`, no handler `GET /api/aulas` (~linha 2426): adicionar bloco de restauração lazy antes do early-return — lê `projeto.json` via `courseScrDir(sess)` se `sess.aulas` vazio e `sess.config?.nome` presente; se ainda vazio, chama `reconstruirAulasApartirDosArquivos(sess)`.

## 2. Testes

- [ ] 2.1 Em `tests/integration/conteudo-secoes.test.js`: adicionar teste que verifica que `GET /api/aulas` restaura aulas do `projeto.json` quando `sess.aulas` é nulo mas o projeto está configurado na sessão.
- [ ] 2.2 Adicionar teste que verifica o retorno `[]` quando `sess.config.nome` está ausente (sessão completamente vazia).

## 3. Spec — sync delta para main spec

- [ ] 3.1 Atualizar `openspec/specs/aula-preview/spec.md` com os dois novos scenarios de restauração.

## 4. Verificação

- [ ] 4.1 Rodar `npm test` — todos os testes devem ficar verdes.
- [ ] 4.2 Rodar `npm run lint:docs` — sem avisos.
- [ ] 4.3 Rodar `npm run docs` — catálogo regenerado.
