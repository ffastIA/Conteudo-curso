## 1. Rotação de credenciais (manual, só o dono do projeto)

**Concluída em 2026-12-07.** Era pré-requisito de tudo: enquanto as chaves
antigas fossem válidas, tirar o arquivo do git seria cosmético. Com as quatro
credenciais rotacionadas ou revogadas, as seis versões do `.env.encrypted` no
histórico público passaram a conter apenas segredos mortos — que é o que torna
desnecessário reescrever o histórico.

- [x] 1.1 Revogar `GAMMA_API_KEY` no painel do Gamma — revogada em 2026-12-07
- [x] 1.2 Revogar `HEYGEN_API_KEY` no painel do HeyGen — revogada em 2026-12-07
- [x] 1.3 Rotacionar `OPENAI_API_KEY` em platform.openai.com e substituir no `.env` — feito em 2026-12-07; autenticação verificada (HTTP 200 em `GET /v1/models`)
- [x] 1.4 Rotacionar `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` e substituir no `.env` — feito em 2026-12-07; autenticação verificada (HTTP 200 no host autohospedado)
- [x] 1.5 Remover as variáveis `GAMMA_*` e `HEYGEN_*` do `.env` local — 5 removidas, 8 variáveis vivas preservadas
- [x] 1.6 Gerar passphrase nova: `node scripts/env-crypto.js keygen` — a passphrase anterior podia ter sido distribuída por WhatsApp (o `.env.example` mandava), e era ela que protegia as chaves recém-rotacionadas
- [x] 1.7 Recriptografar: `npm run env:encrypt` — ciclo verificado: `decrypt(.env.encrypted)` reproduz o `.env` byte a byte, e passphrase errada não abre

## 2. Tirar o ciphertext do versionamento

- [x] 2.1 `git rm --cached .env.encrypted` (o arquivo continua em disco)
- [x] 2.2 `.gitignore` — acrescentar `.env.encrypted` com comentário explicando por quê
- [x] 2.3 `.env.example` — reescrever a seção "Deploy em múltiplas máquinas": o ciphertext não é commitado, o canal seguro é nomeado e WhatsApp/e-mail/Slack/Teams ficam explicitamente proibidos
- [x] 2.4 `scripts/env-crypto.js` — `warnIfKeyTracked` passa a cobrir `.env`, `.env.key` e `.env.encrypted`, com o comando de correção na mensagem
- [x] 2.5 `scripts/env-crypto.js` — `cmdKeygen` grava `.env.key` com `mode: 0o600` e a mensagem nomeia os canais proibidos
- [x] 2.6 `scripts/env-crypto.js` — cabeçalho do módulo registra que o ciphertext não é versionado
- [x] 2.7 `scripts/env-crypto.js` — mensagem de sucesso do `encrypt` dizia "pode ser commitado no git com segurança"; passou a dizer o contrário

## 3. Eliminar Gamma e HeyGen

- [x] 3.1 `.env.example` — remover as variáveis `GAMMA_*` e `HEYGEN_*`
- [x] 3.2 `tests/setup-env.js` — remover `HEYGEN_API_KEY` e `HEYGEN_SALDO_*`
- [x] 3.3 `tests/integration/geracao-retomavel.test.js` — remover `GAMMA_POLL_*` e `GAMMA_TEMPLATE_IDS`
- [x] 3.4 `tests/integration/observabilidade.test.js` — remover `HEYGEN_API_KEY` (lia a chave real do `.env` como fallback) e `HEYGEN_AVATAR_IDS`
- [x] 3.5 `server.js` — corrigir o JSDoc de `nomeSpanExterno` e de `fetchObs`
- [x] 3.6 `observabilidade.js` — corrigir o JSDoc de `registrarChamadaExterna`
- [x] 3.7 Aposentar as 5 specs via delta `## REMOVED Requirements`

## 4. Arquivos desnecessários

- [x] 4.1 `git rm --cached improve` — gitlink órfão, sem `.gitmodules`; fazia `git submodule status` falhar
- [x] 4.2 `.gitignore` — ignorar `improve/`
- [x] 4.3 `git rm --cached PromptRoteiro.docx` — template da Etapa 9, removida; remover a exceção `!PromptRoteiro.docx` do `.gitignore`
- [x] 4.4 Apagar `scripts/limpar-duplicacoes-secao.js` — script de uso único já executado, com caminho pessoal hardcoded
- [x] 4.5 Trocar o ID real de template Gamma por placeholder na change arquivada `2026-07-31-slides-template-gamma-customizado`

## 5. Documentação (CLAUDE.md §Documentação)

- [x] 5.1 `PROJECT.md` — remover as Etapas 8 e 10 do pipeline, do stack, da tabela de APIs externas, do modelo de dados, do mapa de arquivos e da observabilidade de custo — verificado: 0 linhas de Etapa 8/9/10 na tabela, 0 no stack, 0 campos mortos no modelo de dados
- [x] 5.2 `PROJECT.md` — reescrever a decisão "`.env.encrypted` versionado", cujo próprio gatilho ("reavaliar se o repositório deixar de ser privado") disparou — decisão "`.env.encrypted` fora do versionamento" substitui a anterior, citando o gatilho que ela mesma definia
- [x] 5.3 `PROJECT.md` — remover a descrição do `PromptRoteiro.docx` — verificado: 0 ocorrências de `PromptRoteiro` no PROJECT.md
- [x] 5.4 `README.md` — remover as linhas de rota de slides/HeyGen e a menção a `GAMMA_TEMPLATE_PROMPTS` — verificado: 0 ocorrências de slides/heygen/gamma/video-avatar no README.md
- [x] 5.5 `CLAUDE.md` — acrescentar a política de segredos em "Regras que sempre se aplicam" — seção "Segredos (o repositório é público)" acrescentada
- [x] 5.6 `npm run lint:docs && npm run docs && npm test` verdes; `docs/tutoriais/catalogo-de-prompts.md` no commit se mudar — lint:docs limpo, docs sem mudança no catálogo, 57 suítes / 876 testes
- [x] 5.7 `npx openspec validate --specs` sem falhas — 58 passed, 0 failed

## 6. Correção de segurança que precede o push (plano 009)

Publicar o commit `ae69897` (18 planos) expõe o `plans/009`, que descreve uma
falha ainda aberta. Corrigir antes, não depois.

- [x] 6.1 `public/app.js` — `escHtml` passa a escapar `"` e `'` e a tolerar não-string
- [x] 6.2 `public/app.js` — escapar `${domain}` no `<img>` das fontes da pesquisa
- [x] 6.3 `public/app.js` — escapar `c.stage` e `c.titulo` no `<option>` da importação
- [x] 6.4 Varredura dos 32 sinks `innerHTML`: só esses dois estavam sem escape
- [x] 6.5 `tests/unit/esc-html.test.js` — 7 testes, verificados contra o bug revertido
