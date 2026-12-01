## 1. Invalidação do conteúdo ao regenerar pesquisa por módulo (server.js)

- [x] 1.1 Adicionar função `pesquisaModulosFingerprint(sess)` em server.js (antes de `assinaturaAula`): lê `pesquisa_modulos.json` via `lerPesquisaModulos(sess)`, retorna `m.geradoEm` se `m?.completo && !m?.pulada`, senão `''`; cacheia em `sess._modFP`
- [x] 1.2 Incluir `pesquisaModulosFingerprint(sess)` no array JSON de `assinaturaAula` (server.js ~linha 4725), como último elemento
- [x] 1.3 Adicionar `delete sess._modFP` ao final do handler de `/api/pesquisa-modulos` em server.js, logo após gravar o arquivo `pesquisa_modulos.json` (antes do evento `done`)

## 2. Regra anti-alucinação numérica (skills.js)

- [x] 2.1 Adicionar nova linha ao array de regras de citação em `pesquisaBlock` (skills.js, `citar=true`, após a linha "Ao longo do texto, apoie-se em pelo menos 2 fontes..."): `Se não houver achado no dossiê que sustente um dado numérico ou estatístico específico, prefira formulação qualitativa ("tipicamente", "em geral", "na maioria dos contextos"). Nunca apresente número específico sem [F#] correspondente.`

## 3. Testes

- [x] 3.1 Adicionar teste de integração em `tests/integration/geracao-retomavel.test.js`: gerar conteúdo de N aulas → simular regeneração da pesquisa por módulo (novo `geradoEm`) → verificar que `aulaJaCompleta` retorna `false` para todas as aulas (nenhuma é pulada)
- [x] 3.2 Executar `npm test` e confirmar que todos os testes passam (suite verde) — 926/926
