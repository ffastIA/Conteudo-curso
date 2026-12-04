## 1. Backend — Persist incremental de estadoAulas

- [x] 1.1 Em `server.js`, dentro da função `processar(i)`, após `persistStage` para aulas com estado `completa` ou `curta` (~linha 4545), adicionar chamada a `saveProject(sess)` — somente quando `!preview`
- [x] 1.2 Confirmar que a chamada incremental NÃO duplica a chamada final de `saveProject` na linha ~4598 (ambas devem permanecer; a incremental garante progresso por aula, a final é o commit completo)

## 2. Backend — Lazy restore de estadoAulas em GET /api/conteudo

- [x] 2.1 Em `server.js`, antes da linha `if (!preview && alvo) restoreConteudoPorAula(sess)` (~linha 4391), adicionar bloco de lazy restore: se `!preview && !refazer && (!sess.estadoAulas || !Object.keys(sess.estadoAulas).length) && sess.config?.nome`, ler `projeto.json` via `fs.readFileSync` em `courseScrDir(sess)` e, se `proj.estadoAulas` existir, atribuir a `sess.estadoAulas`
- [x] 2.2 Envolver o bloco em try/catch silencioso (projeto pode não existir ainda); não lançar erro se o arquivo não existir

## 3. Frontend — Banner "Retomar geração" na Etapa 5

- [x] 3.1 Em `public/app.js`, na função `renderEstadosAulas` ou no handler de carregamento da Etapa 5, adicionar lógica para detectar se `state.estadoAulas` tem aulas `completa` ou `curta`, se a geração não está ativa e se `bannerDone` não está visível
- [x] 3.2 Quando a condição for verdadeira, exibir um elemento de banner com botão "↻ Retomar geração" acima dos botões da Etapa 5 (usar o padrão de elemento existente no DOM; não adicionar dependência nova)
- [x] 3.3 Ao clicar no botão "Retomar geração", ocultar o banner e chamar `executarConteudo({})` (sem `refazer`)
- [x] 3.4 Ocultar o banner quando a geração é iniciada (botão Gerar clicado) e quando `bannerDone` fica ativo

## 4. Testes e verificação

- [x] 4.1 Executar `npm test` e confirmar que a suíte continua verde
- [x] 4.2 Executar `npm run lint:docs` e confirmar sem avisos
- [x] 4.3 Executar `npm run docs` e incluir `docs/tutoriais/catalogo-de-prompts.md` no commit
