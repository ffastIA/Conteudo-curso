## 1. PROJECT.md — Etapa 2.5

- [x] 1.1 Linha na tabela do pipeline (§2.1) com as 4 rotas e o status
- [x] 1.2 Texto após a tabela: a etapa é obrigatória, o plano de ensino depende do catálogo
- [x] 1.3 Tabela de skills: `extrairTopicosSkill` e `consolidarCatalogoSkill`
- [x] 1.4 Modelo de dados da sessão: `catalogoTemas`
- [x] 1.5 Mapa de arquivos: `scr/topicos_por_pesquisa.json` e `scr/catalogo_temas.json`

## 2. PROJECT.md — as três rotas restantes e o G07

- [x] 2.1 `/api/aulas` e `/api/orientacoes` nos endpoints transversais
- [x] 2.2 `/api/conteudo/preview/aprovar` na Etapa 5
- [x] 2.3 Gap G07: trocar "63 suítes e 923 testes em 2026-11-05" pelo número atual, explicando a queda

## 3. Teste que fecha o buraco

- [x] 3.1 `tests/unit/docs-sincronizadas.test.js` — asserção de que toda rota do servidor aparece no `PROJECT.md`
- [x] 3.2 Verificar que a asserção pega o bug: removendo uma rota do `PROJECT.md`, o teste falha

## 4. Spec

- [x] 4.1 Delta de `project-documentation`: PROJECT.md cobre todas as rotas
- [x] 4.2 Delta de `project-documentation`: requisito do README deixa de exigir Etapas 9 e 10
- [x] 4.3 `npx openspec validate` da change sem falhas

## 5. Fechamento

- [x] 5.1 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 5.2 Sincronizar o delta e arquivar a change
