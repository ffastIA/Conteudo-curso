## Context

`aulaJaCompleta(sess, aula, i)` exige dois critérios simultâneos: (1) entrada em
`sess.estadoAulas[numero]`; (2) arquivo `.txt` existente em disco. O `saveProject` que
grava `estadoAulas` em `projeto.json` é chamado apenas ao final de TODAS as aulas
(linha 4598) — há um save incremental para aulas **incompletas** (~linha 4539), mas
não para completas. Resultado: após restart do servidor, `sess.estadoAulas` fica vazio,
o critério (1) falha para todas as aulas e a geração recomeça do zero mesmo com todos
os arquivos `.txt` em disco.

## Goals / Non-Goals

**Goals:**
- Garantir que um restart do servidor não force regeneração de aulas já completas
- Exibir botão "Retomar geração" quando há progresso salvo em disco

**Non-Goals:**
- Reconexão SSE automática sem intervenção do usuário
- Retomada de plano de aula (já coberta por `resumable-generation`)

## Decisions

**D1 — Save incremental por aula completa (server.js ~linha 4545)**
Chamar `saveProject(sess)` após `persistStage` de cada aula completa (assim como já
ocorre para aulas incompletas em ~linha 4539). Mantém `projeto.json` sempre atualizado
com o progresso real, sem nova dependência ou mudança de schema.

**D2 — Lazy restore de `estadoAulas` em `GET /api/conteudo` (~linha 4391)**
Antes do loop de geração, se `sess.estadoAulas` estiver vazio e `sess.config.nome`
estiver definido, tentar ler `projeto.json` e preencher `sess.estadoAulas`. Padrão
análogo ao lazy restore de `sess.aulas` já implementado em `GET /api/aulas`. Executar
somente quando `!preview && !refazer` para não interferir com cenários intencionais.

**D3 — Banner "Retomar geração" na UI (public/app.js)**
Condição: `estadoAulas` tem pelo menos uma aula `completa/curta`, geração não está ativa
e `bannerDone` não está visível. O botão chama `executarConteudo({})` sem `refazer`,
delegando ao servidor a decisão de quais aulas pular.

**Alternativa descartada — Reconstruir `estadoAulas` a partir dos arquivos `.txt`**
Reconstruir sem `projeto.json` implicaria inferir o `estado` apenas pela existência do
arquivo, perdendo a assinatura (`assinaturaAula`) que valida se a aula está atualizada.
O save incremental (D1) torna essa alternativa desnecessária.

## Risks / Trade-offs

- [Save incremental aumenta escritas em disco] → `saveProject` é I/O síncrono; para cursos com 20+ aulas isso adiciona 20 gravações. Mitigação: aceitável dado o custo de regeneração por falta de persistência; nenhuma mudança de schema.
- [Lazy restore com `projeto.json` desatualizado] → Se o servidor caiu antes de salvar a aula mais recente, a aula não constará em `estadoAulas` mas o `.txt` existirá. Resultado: a aula é regenerada (comportamento correto — o save incremental resolve isso prospectivamente).
