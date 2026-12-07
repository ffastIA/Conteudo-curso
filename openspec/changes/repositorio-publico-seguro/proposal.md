## Why

O repositório `ffastIA/Conteudo-curso` é **público**. Duas consequências nunca
foram tratadas.

**1. O `.env.encrypted` está versionado, com seis versões no histórico.** A
criptografia é sólida (AES-256-GCM, passphrase de 32 bytes aleatórios,
PBKDF2-SHA256 com 100.000 iterações) — o problema não é o algoritmo, é a
exposição: ciphertext versionado é ciphertext publicado para sempre, e a
passphrase é a única coisa que o separa do texto em claro. O `.env.example`
piorava o risco ao sugerir distribuir essa passphrase por WhatsApp.

O próprio projeto previu este momento. A decisão registrada em `PROJECT.md`
sobre versionar o `.env.encrypted` termina com: "Reavaliar se o repositório
deixar de ser privado." O repositório deixou de ser privado e o gatilho nunca
foi acionado.

**2. Restos de funcionalidade removida.** As Etapas 8 (slides via Gamma), 9
(roteiros) e 10 (vídeo com avatar via HeyGen) saíram do produto no commit
`6a2470d`, mas deixaram para trás: duas chaves de API no `.env`, ~14 variáveis
no `.env.example`, declarações mortas em três arquivos de teste, cinco specs
descrevendo capacidades inexistentes, e documentação que ainda apresenta as
etapas como "✅ Implementado" — com tabelas de rotas que não existem mais.

A segunda consequência agrava a primeira: chaves de serviços que o produto não
usa mais continuavam válidas nos provedores, dentro de um ciphertext público.

## What Changes

- **O `.env.encrypted` sai do versionamento.** Passa ao `.gitignore`, junto de
  `.env` e `.env.key`. O transporte entre máquinas passa a ser por canal seguro
  — gerenciador de senhas compartilhado ou entrega presencial —, nunca por
  chat.

- **`scripts/env-crypto.js` continua existindo e fica mais estrito.** O aviso de
  "arquivo rastreado pelo git" passa a cobrir os três arquivos de segredo, não
  só o `.env.key`; o `keygen` grava a passphrase com modo `0600` e a mensagem
  passa a nomear os canais proibidos em vez de sugerir WhatsApp.

- **Gamma e HeyGen são eliminados do repositório.** Variáveis do `.env.example`,
  declarações nas suítes de teste e menções em JSDoc. As chaves são revogadas
  nos provedores — não basta apagar do `.env`.

- **Cinco specs de capacidade inexistente são aposentadas**: `slides-generation`,
  `video-avatar-generation`, `video-script-generation`, `heygen-avatar-listing`
  e `heygen-observability`.

- **A documentação deixa de descrever o que não existe.** `PROJECT.md` e
  `README.md` perdem as etapas, rotas, variáveis e integrações mortas.

- **O `CLAUDE.md` ganha política de segredos**, para que a regra fique escrita
  onde quem for mexer no projeto a encontra.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `env-encryption`: o ciphertext deixa de ser versionado; a detecção de arquivo
  rastreado cobre os três arquivos de segredo; o `keygen` grava com permissão
  restrita e orienta canal seguro nomeando o que é proibido.

### Removed Capabilities

- `slides-generation`, `video-avatar-generation`, `video-script-generation`,
  `heygen-avatar-listing`, `heygen-observability` — funcionalidade removida do
  produto em `6a2470d`; as specs descreviam código que não existe mais.

## Non-goals

- **Reescrever o histórico do git** (`filter-repo`/BFG). Depois da rotação das
  credenciais, as seis versões do `.env.encrypted` no histórico contêm apenas
  segredos mortos. Reescrever quebraria todo clone existente para resolver um
  problema que a rotação já resolveu.
- **Tornar o repositório privado.** Foi considerado e descartado.
- **Remover `scripts/env-crypto.js`.** O transporte criptografado entre máquinas
  continua útil; o que muda é o canal, não a ferramenta.
- **Remover `baixarParaArquivo`** (`server.js`), hoje sem chamador em produção
  desde a saída das Etapas 8 e 10. É código morto legítimo, mas tem oito testes
  e sai em outra change.
- Licenciamento do repositório público (`LICENSE` ausente, `package.json` sem
  `license`). Decisão separada.
- Nenhuma dependência npm nova.

## Impact

- `.gitignore`, `.env.example`, `scripts/env-crypto.js`
- `server.js` e `observabilidade.js` — apenas comentários JSDoc desatualizados
- `tests/setup-env.js`, `tests/integration/geracao-retomavel.test.js`,
  `tests/integration/observabilidade.test.js`, `tests/unit/observabilidade.test.js`
- `PROJECT.md`, `README.md`, `CLAUDE.md`
- Arquivos que saem do versionamento: `.env.encrypted`, `PromptRoteiro.docx`,
  `improve` (gitlink órfão, sem `.gitmodules`), `scripts/limpar-duplicacoes-secao.js`
