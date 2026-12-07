# Plan 020: Higiene das credenciais — checklist manual + ajuste no `keygen`

> **CONCLUÍDO em 2026-12-07** pela change OpenSpec `repositorio-publico-seguro`.
> O `.env.encrypted` saiu do versionamento, o `.env.example` foi reescrito, o
> `keygen` ganhou modo 0600 e mensagem sem canais inseguros, e o checklist
> manual foi executado inteiro: OpenAI e Langfuse rotacionadas, Gamma e HeyGen
> revogadas nos provedores, passphrase nova e `.env.encrypted` regerado. As
> versões antigas no histórico público contêm apenas credenciais mortas — ver
> tarefas 1.1 a 1.7 em `openspec/changes/repositorio-publico-seguro/tasks.md`.
> **Este plano fica como registro do diagnóstico; não há nada a executar.**


> **ATENÇÃO, EXECUTOR**: a maior parte deste plano **não é para você**. É um
> checklist que **o dono do projeto** executa à mão, porque envolve credenciais
> reais. Você executa **somente o Passo 5** (texto do `keygen` e permissão do
> arquivo). Não abra, não leia, não copie, não imprima e não mova `.env`,
> `.env.key` ou `.env.encrypted`. Não rode `npm run env:decrypt`. Não escreva
> nenhum valor de credencial em lugar nenhum — nem em log, nem em commit, nem no
> seu relatório.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- scripts/env-crypto.js`

## Status

- **Priority**: P1 (a parte manual), P3 (a parte de código)
- **Effort**: S (código) + M (checklist manual do usuário)
- **Risk**: LOW no código; a parte manual envolve rotação de chaves
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

Três fatos, todos verificados neste repositório, que só são preocupantes **juntos**:

1. **O repositório é público.** `gh repo view --json visibility` →
   `{"nameWithOwner":"ffastIA/Conteudo-curso","visibility":"PUBLIC"}`.
2. **`.env.encrypted` está commitado** nesse repositório público
   (`git ls-files | grep env` o lista) e contém todas as credenciais do projeto
   em forma cifrada. O histórico guarda várias versões dele
   (`git log --oneline -- .env.encrypted`).
3. **A única coisa que separa essas credenciais do mundo é o conteúdo de
   `.env.key`** — e o próprio script diz ao usuário para compartilhá-lo
   "via canal seguro (1Password, WhatsApp, etc.)".

A criptografia em si está **correta**: AES-256-GCM, passphrase de 32 bytes
aleatórios (`crypto.randomBytes(32)`), PBKDF2-SHA256. Ninguém quebra isso por
força bruta. O risco não é criptográfico — é de **manuseio da chave**:

- WhatsApp não é canal para a chave mestra de um arquivo cifrado **publicado**.
  Mensagem fica no histórico, no backup do aparelho, no backup em nuvem, no
  computador de quem recebeu. Se vazar um dia, vale para **todas** as versões já
  commitadas do `.env.encrypted` — inclusive as antigas, que continuam no
  histórico do git para sempre.
- O projeto vive dentro de uma pasta sincronizada com armazenamento em nuvem
  corporativo. Isso significa que `.env` (texto puro) e `.env.key` (a chave
  mestra), embora fora do git, estão **sincronizados para a nuvem** — e, se a
  pasta for compartilhada, para quem tiver acesso a ela.

Nada disso é uma invasão em curso. É uma folga grande demais entre "chave
privada" e "ciphertext público", e o conserto é barato.

## O que NÃO fazer

Esta seção registrava a regra *"não apague as chaves existentes no env, mesmo
que não sejam mais utilizadas"*. Ela foi **revogada pelo dono do projeto em
2026-12-07** para Gamma e HeyGen: as duas chaves foram revogadas nos provedores
e as variáveis saíram do `.env` e do `.env.example`.

O que continua valendo, e é o essencial para quem executar: **nenhum agente
toca em credencial.** Não abra, não leia, não copie, não imprima `.env`,
`.env.key` ou `.env.encrypted`; não rode `npm run env:decrypt`; não escreva
valor de credencial em log, commit ou relatório. A rotação é trabalho manual do
dono.

## Estado atual

Mecanismo de criptografia (`scripts/env-crypto.js:20-22` e `:64-71`):

```js
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = 'sha256';
...
function cmdKeygen() {
  warnIfKeyTracked();
  const passphrase = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(KEY_PATH, passphrase + '\n', 'utf-8');
  process.stdout.write(`✅ Passphrase gerada e gravada em .env.key\n`);
  process.stdout.write(`   Compartilhe este arquivo via canal seguro (1Password, WhatsApp, etc.)\n`);
  process.stdout.write(`   NUNCA commite .env.key no git.\n`);
}
```

Duas observações técnicas:

- `fs.writeFileSync(KEY_PATH, …)` grava com a permissão padrão (0666 & umask).
  Em Linux/macOS isso deixa a chave legível por outros usuários da máquina.
- 100.000 iterações de PBKDF2-SHA256 está abaixo da recomendação atual do OWASP
  (600.000). **Com uma passphrase de 256 bits aleatórios isso é irrelevante** —
  não há dicionário a percorrer. Só passaria a importar se alguém trocasse a
  passphrase gerada por uma escolhida à mão. É um detalhe a registrar, não um
  furo a corrigir às pressas.

O que já está certo e deve continuar:

- `.gitignore` cobre `.env` e `.env.key` (linhas 5 e 7).
- `warnIfKeyTracked()` avisa se `.env.key` entrar no git.
- A spec `openspec/specs/env-encryption/spec.md` registra o desenho.

Credenciais presentes (identificadas **por nome**, nunca por valor):
`OPENAI_API_KEY`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`,
`GAMMA_API_KEY`, `HEYGEN_API_KEY`.

## Parte 1 — Checklist manual (para o dono do projeto)

Nenhum agente executa esta parte. Cada item é uma decisão sua.

### 1.1 Decidir sobre a visibilidade do repositório

O repositório é público. Isso é intencional? Se for um projeto interno, torná-lo
privado remove de uma vez o problema do `.env.encrypted` publicado — inclusive
para o histórico já existente. Se for público de propósito, siga para 1.2.

### 1.2 Rotacionar as credenciais que já estiveram no `.env.encrypted` público

Como o ciphertext está público desde o primeiro commit do arquivo, a postura
segura é tratar a chave mestra como "não comprometida, mas exposta a um risco
que não precisa existir". Rotacione, no painel de cada serviço:

- [ ] `OPENAI_API_KEY` — platform.openai.com → nova chave, revogar a antiga
- [ ] `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`
- [ ] `GAMMA_API_KEY` — **revogar** (integração removida do produto)
- [ ] `HEYGEN_API_KEY` — **revogar** (integração removida do produto)

Para `OPENAI_API_KEY` e `LANGFUSE_*`: **substitua o valor** no `.env`. Para
Gamma e HeyGen: revogue no painel do provedor e **apague a linha** — a
integração não existe mais no código.

### 1.3 Gerar uma passphrase nova e recriptografar

```bash
node scripts/env-crypto.js keygen    # gera .env.key novo
npm run env:encrypt                  # regrava .env.encrypted com a chave nova
```

A chave antiga deixa de abrir o `.env.encrypted` novo. As versões antigas do
arquivo continuam no histórico do git abrindo com a chave antiga — por isso a
rotação de 1.2 é o que realmente resolve.

### 1.4 Combinar um canal para a chave

Decida e escreva no `README` (ou onde a equipe procura): a chave mestra se
compartilha **por gerenciador de senhas** (1Password, Bitwarden) — nunca por
WhatsApp, e-mail, Slack ou documento compartilhado. Se hoje ela só existe na sua
máquina, melhor ainda: não compartilhe.

### 1.5 Tirar os segredos em texto puro da pasta sincronizada

`.env` e `.env.key` estão dentro da pasta sincronizada. Opções, da mais simples
à mais trabalhosa:

- [ ] Excluir esses dois arquivos da sincronização, se o cliente de nuvem
      permitir arquivo a arquivo;
- [ ] Mover o projeto para fora da pasta sincronizada;
- [ ] Aceitar o risco conscientemente, registrando a decisão — se a pasta é
      pessoal e não compartilhada, o risco é bem menor.

Verifique também quem mais tem acesso à pasta sincronizada.

### 1.6 Conferir que nada mais vazou

```bash
git log --all --name-only --pretty=format: | sort -u | grep -iE "\.env($|\.)|\.key$|secret|credential"
```

O esperado é ver apenas `.env.encrypted` e `.env.example`. Qualquer outro nome
merece investigação.

## Parte 2 — Ajuste no código (este é o Passo 5, para o executor)

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Validar specs | `npx openspec validate --specs` | 0 failed |

## Escopo (da parte 2)

**Em escopo:**

- `scripts/env-crypto.js` — **apenas** `cmdKeygen`: a mensagem e a permissão do arquivo

**Fora de escopo — NÃO toque:**

- `.env`, `.env.key`, `.env.encrypted` — não abra, não leia, não mova, não
  reescreva, não rode `decrypt`.
- `.env.example` — e **jamais** remova variável dele (regra permanente do dono).
- `PBKDF2_ITERATIONS` — aumentar invalida todo `.env.encrypted` já existente em
  todas as máquinas. Se for para mudar, é com migração versionada do envelope
  (`envelope.v`), e isso é outro plano.
- O formato do envelope e `decryptEnv`.
- `.gitignore` — já está correto.
- Reescrever o histórico do git (`filter-repo`, `BFG`) — decisão do dono, com
  consequências para quem já clonou. Não é tarefa de agente.

## Git workflow

- Branch: `advisor/020-keygen-higiene`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passo 5: Corrigir a orientação e a permissão do `keygen`

Em `scripts/env-crypto.js:64-71`, substitua `cmdKeygen` por:

```js
function cmdKeygen() {
  warnIfKeyTracked();
  const passphrase = crypto.randomBytes(32).toString('base64url');
  // 0600: a chave mestra não deve ser legível por outros usuários da máquina.
  // Em Windows o modo é praticamente ignorado — a proteção ali é a ACL da pasta.
  fs.writeFileSync(KEY_PATH, passphrase + '\n', { encoding: 'utf-8', mode: 0o600 });
  try { fs.chmodSync(KEY_PATH, 0o600); } catch { /* sistema sem permissões POSIX */ }
  process.stdout.write(`✅ Passphrase gerada e gravada em .env.key\n`);
  process.stdout.write(`   Compartilhe SOMENTE por gerenciador de senhas (1Password, Bitwarden).\n`);
  process.stdout.write(`   NUNCA por WhatsApp, e-mail, Slack ou documento compartilhado: o\n`);
  process.stdout.write(`   .env.encrypted é versionado, então quem tiver esta passphrase abre\n`);
  process.stdout.write(`   todas as credenciais do projeto, inclusive versões antigas do arquivo.\n`);
  process.stdout.write(`   NUNCA commite .env.key no git.\n`);
}
```

O `chmodSync` depois do `writeFileSync` é redundante em arquivo novo e
necessário quando o arquivo **já existia** com outra permissão — `mode` só vale
na criação.

**Verify**:

```bash
grep -n "WhatsApp" scripts/env-crypto.js
# Esperado: só a linha que diz NUNCA por WhatsApp
npm test && npm run lint:docs
```

**NÃO rode `node scripts/env-crypto.js keygen`** para testar: isso sobrescreveria
a chave real do usuário e tornaria o `.env.encrypted` atual indecifrável.
Se quiser exercitar o comando, faça-o em uma cópia descartável do script, em
diretório temporário fora do repositório, com `KEY_PATH` apontando para lá.

### Passo 6: Refletir a orientação na spec

Em `openspec/specs/env-encryption/spec.md`, no requisito que descreve `keygen`,
acrescente uma frase dizendo que a passphrase SHALL ser compartilhada apenas por
gerenciador de senhas e que o arquivo SHALL ser gravado com permissão restrita
onde o sistema suportar. Mantenha a frase com SHALL na **primeira linha** do
corpo do requisito.

Como isso altera uma spec já publicada, abra uma change OpenSpec
(`openspec/changes/keygen-higiene/`) com o delta em `## MODIFIED Requirements`,
no mesmo formato de `openspec/changes/reconexao-sse-geracao/specs/`, e depois
sincronize com a spec principal.

**Verify**:

```bash
npx openspec validate keygen-higiene   # change valid
npx openspec validate --specs          # 0 failed
```

### Passo 7: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Nenhum teste novo** que toque em credencial. Se quiser cobertura do
  `keygen`, o único teste aceitável usa um diretório temporário e um `KEY_PATH`
  falso — e `scripts/**` está fora do lint e da cobertura hoje, então isso é
  opcional e provavelmente não vale a pena.
- **Verificação**: `npm test` → exit 0, sem mudança de números.

## Critérios de conclusão

**Parte 2 (executor):**

- [ ] `grep -n "WhatsApp" scripts/env-crypto.js` → só a linha de proibição
- [ ] `grep -n "0o600" scripts/env-crypto.js` → 2 ocorrências (`mode` + `chmodSync`)
- [ ] `git diff --stat` mostra **apenas** `scripts/env-crypto.js` e os arquivos
      da change OpenSpec
- [ ] `git status` **não** lista `.env`, `.env.key` nem `.env.encrypted` como
      modificados
- [ ] Nenhum valor de credencial aparece no diff, no relatório ou em qualquer log
- [ ] `npm test` exit 0
- [ ] `npx openspec validate --specs` → 0 failed
- [ ] Linha do plano 020 atualizada em `plans/README.md`

**Parte 1 (dono do projeto):** os itens 1.1 a 1.6, marcados por ele.

## STOP conditions

- Qualquer passo que exija **ler** o conteúdo de `.env`, `.env.key` ou
  `.env.encrypted`. Pare imediatamente.
- `git status` mostrar `.env*` modificado depois do seu trabalho.
- Vontade de rodar `keygen`, `env:encrypt` ou `env:decrypt` no repositório real.
- Vontade de remover variável de `.env.example` "porque não é usada" — proibido
  por regra permanente do dono.
- Vontade de aumentar `PBKDF2_ITERATIONS` — invalidaria os arquivos existentes.

## Notas de manutenção

- A pergunta a fazer sempre que alguém commitar `.env.encrypted`: *quem tem a
  chave, e por onde ela passou?* O ciphertext ser versionado é uma escolha
  deliberada e defensável (deploy em várias máquinas); ela só funciona se a
  chave for tratada com rigor de chave privada.
- Se o projeto crescer para mais de duas pessoas, o caminho é trocar este esquema
  por um cofre (1Password CLI, AWS Secrets Manager, Doppler) — aí o
  `.env.encrypted` sai do git. Fora do escopo hoje, mas é a evolução natural.
- `PBKDF2_ITERATIONS = 100_000` está abaixo da recomendação atual. Só vira
  problema se alguém substituir a passphrase aleatória por uma escolhida à mão.
  Se for mexer nisso, versione o envelope (`envelope.v = 2`) e mantenha a leitura
  do formato antigo.
