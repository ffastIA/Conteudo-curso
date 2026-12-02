## Context

`GET /api/aulas` serve a lista de aulas para o modal de seleção de preview (Etapa 5). O endpoint lê diretamente `sess.aulas` — que é preenchido apenas por `GET /api/plano-aula` ou por `POST /api/carregar-projeto`. Se a sessão foi criada sem passar por essas rotas (reinício do servidor, sessão expirada, navegação direta à Etapa 5 sem carregar projeto), `sess.aulas` é `null` e o endpoint devolve `[]`.

A cascata de restauração correta já existe em `restoreConteudoPorAula` (server.js, linha 1652): lê `projeto.json` → tenta `reconstruirAulasApartirDosArquivos`. Essa cascata é chamada pelo `GET /api/conteudo` mas não pelo `GET /api/aulas`.

## Goals / Non-Goals

**Goals:**
- `GET /api/aulas` retorna as aulas corretas sempre que o projeto está configurado na sessão, mesmo após reinício do servidor.

**Non-Goals:**
- Restaurar toda a sessão a partir do disco (responsabilidade de `carregar-projeto`).
- Alterar comportamento quando `sess.config.nome` está ausente (sessão completamente vazia).
- Modificar `restoreConteudoPorAula` ou o fluxo de carregamento de conteúdo.

## Decisions

**Cascata de restauração inline no `GET /api/aulas`** — duplica o bloco de lines 1655–1670 de `restoreConteudoPorAula` diretamente no handler do `GET /api/aulas`, condicionado a `!sess.aulas?.length && sess.config?.nome`.

Alternativa considerada: chamar `restoreConteudoPorAula(sess)` completo — rejeitada porque a função também popula `sess.conteudoPorAula` (lê todos os arquivos de conteúdo em disco), operação pesada e desnecessária só para obter a lista de títulos.

**Sem `saveProject`** — a restauração no `GET /api/aulas` não persiste o resultado. O padrão do projeto é só gravar em pontos estáveis (fim de etapas); uma restauração de leitura não constitui um ponto estável.

## Risks / Trade-offs

| Risco | Mitigação |
|---|---|
| `courseScrDir(sess)` lança exceção se `sess.config.pastaProjeto` e `sess.config.nome` estão ambos vazios | O bloco já é guardado por `sess.config?.nome`; `courseScrDir` tem fallback para pasta padrão |
| `projeto.json` corrompido | try/catch existente absorve; fallback para `reconstruirAulasApartirDosArquivos` |
| Curso com 0 aulas persistidas | Retorna `[]` como antes — comportamento inalterado |
