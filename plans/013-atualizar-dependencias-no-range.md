# Plan 013: Atualizar as dependências que já cabem no range declarado

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- package.json package-lock.json`
> Se algum deles mudou desde este plano, rode `npm outdated` e compare com a
> tabela de "Estado atual" antes de prosseguir.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: MEDIUM (mexe em dependência; mitigado por ser tudo dentro do semver range)
- **Depends on**: idealmente depois do plano 016 (CI), que roda a suíte
  automaticamente. Não é bloqueante.
- **Category**: dependencies
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O `package-lock.json` está atrás do que os próprios ranges do `package.json` já
permitem. Em três casos isso significa carregar vulnerabilidade conhecida sem
precisar:

- **`multer` 2.2.0** → o advisory cobre `<= 2.4.0`: seis DoS, incluindo
  descritor de arquivo vazado em upload abortado e bypass do limite de tamanho
  por corrida no `fileFilter`. A app aceita upload de `.docx` do usuário.
- **`express` 4.22.2** → arrasta `body-parser <= 1.20.8` (DoS por bytes
  residuais em corpo comprimido) e `qs`.
- **`docx` 9.7.1** e **`mammoth` 1.12.0** → correções acumuladas; `mammoth` é o
  parser que lê `.docx` enviado pelo usuário.

Tudo isso **já está autorizado** pelos ranges (`^`) declarados. É um
`npm update` com teste, não uma migração.

## Estado atual

Saída de `npm outdated` no commit deste plano — as quatro linhas em escopo:

```
Package   Current   Wanted   Latest
docx        9.7.1   9.16.2   9.16.2
express    4.22.2   4.22.3    5.3.0
mammoth    1.12.0   1.13.1   1.13.1
multer      2.2.0    2.5.0    2.5.0
```

Ranges declarados em `package.json` (nenhum muda neste plano):

```json
    "docx": "^9.0.0",
    "express": "^4.18.0",
    "mammoth": "^1.12.0",
    "multer": "^2.2.0",
```

Onde cada uma é usada (confirme com `grep -n "require('<pkg>')" server.js`):

- `express` — o servidor inteiro.
- `multer` — upload de `.docx` em `POST /api/importar`.
- `mammoth` — extração do texto do `.docx` importado.
- `docx` — `buildDocx` / `Packer.toBuffer`, usado por toda etapa que persiste
  `.docx` (ver `docx-markdown.js` e `persistStage` em `server.js`).

Verificação do projeto:

- `npm test` — 56 suítes / 869 testes. É a rede de segurança desta mudança: há
  testes de integração que geram `.docx` de verdade e que leem `.docx` importado.
- **Não há CI** (ver plano 016): a suíte local é a única barreira.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Ver o que está atrás | `npm outdated` | a tabela acima |
| Atualizar dentro do range | `npm update <pkg>` | lock atualizado, `package.json` intacto |
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Auditoria (prod) | `npm audit --omit=dev` | menos vulnerabilidades que antes |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `package-lock.json` — atualizado por `npm update`
- `package.json` — **só** se algum range precisar de ajuste mínimo (não deve precisar)

**Fora de escopo — NÃO toque:**

- **`openai` 4 → 7.** É migração de API, não bump. Fica para um plano próprio.
  O advisory `high` em `zod` que aparece sob `openai` **não é alcançável aqui**:
  `zod` é peerDependency usada só por `openai/helpers/zod`, que este projeto
  nunca importa (confirme com `grep -rn "helpers/zod" --include=*.js . --exclude-dir=node_modules`).
- **`express` 4 → 5.** Breaking.
- **`uuid` 9 → 14.** Breaking, e o advisory (`<11.1.1`, "missing buffer bounds
  check in v3/v5/v6 when `buf` is provided") **não atinge este projeto**: o único
  uso é `const { v4: uuidv4 } = require('uuid')` em `server.js:45`, sem `buf`.
- **`dotenv` 16 → 18.** Breaking, sem advisory.
- **devDependencies** (`jest`, `eslint-plugin-jsdoc`, `supertest`,
  `clean-jsdoc-theme`, `jsdoc-type-pratt-parser`) — não entram na imagem de
  execução e cada uma merece sua própria verificação. Fora deste plano.
- **`npm audit fix --force`** — proibido. Ele instalaria `uuid@14` e quebraria o projeto.
- Adicionar qualquer dependência nova — o `CLAUDE.md` do projeto proíbe sem
  aprovação explícita.

## Git workflow

- Branch: `advisor/013-bump-dependencias`
- **Um commit por pacote** (quatro commits), mensagem em português.
  Isso é deliberado: se a suíte quebrar depois, `git bisect` isola o culpado em
  um passo. Não junte tudo num commit só.
- Não faça push nem abra PR.

## Passos

### Passo 0: Baseline

```bash
npm test > /tmp/baseline.txt 2>&1; tail -5 /tmp/baseline.txt
npm audit --omit=dev | tail -5
```

Anote os dois números (testes passando; total de vulnerabilidades). Se a suíte
**já** estiver vermelha antes de você mexer em qualquer coisa, **STOP** — não
atualize nada sobre uma base quebrada.

### Passo 1: `multer` (o de maior impacto de segurança)

```bash
npm update multer && npm ls multer && npm test
```

Rode também, especificamente, a suíte de import:

```bash
npx jest $(grep -rln "importar" tests/integration/ | head -3)
```

**Verify**: `npm ls multer` mostra 2.5.x; `npm test` exit 0.
Commit: `Atualiza multer para 2.5.0 (corrige DoS em upload)`

### Passo 2: `express`

```bash
npm update express && npm ls express body-parser qs && npm test
```

**Verify**: `npm ls express` mostra 4.22.3; `npm test` exit 0.
Commit: `Atualiza express para 4.22.3`

### Passo 3: `mammoth`

```bash
npm update mammoth && npm ls mammoth && npm test
```

**Verify**: a extração de texto do `.docx` continua funcionando — rode a suíte de
import de novo e confirme que as asserções sobre o texto extraído passam.
Commit: `Atualiza mammoth para 1.13.1`

### Passo 3b: `@xmldom/xmldom` (transitivo do `mammoth` — acrescentado em 2026-12-08)

> Este passo foi acrescentado depois que o plano foi escrito, pela auditoria de
> 2026-12-08. **Não pule**: sem ele o Passo 5 encontra um advisory HIGH fora da
> lista de sobras esperadas e manda você parar.

`mammoth` depende de `@xmldom/xmldom`, instalado hoje em `0.8.13`. O advisory
HIGH cobre `<= 0.8.14` (10 CVEs). Subir o `mammoth` **não** resolve sozinho:
`mammoth@1.13.1` continua declarando `@xmldom/xmldom: ^0.8.6`, então o transitivo
pode continuar na versão antiga.

É este parser que recebe o `.docx` enviado pelo usuário, em
`server.js:5314` e `server.js:5715` (`mammoth.extractRawText({ buffer: req.file.buffer })`).
O subconjunto alcançável é só o lado de *parse* (ReDoS de regex de end-tag,
consumo quadrático de tempo e memória) — as injeções de serialização exigiriam o
xmldom **serializando**, o que o mammoth não faz. E quem escolhe o arquivo é o
dono da máquina. O valor real do passo é outro: sem ele,
`npm audit --omit=dev` termina este plano **ainda vermelho em HIGH**, e um audit
que fica vermelho depois do plano que deveria limpá-lo deixa de ser sinal — para
a próxima auditoria e para o CI do plano 016.

```bash
npm update @xmldom/xmldom && npm ls @xmldom/xmldom && npm test
```

**Verify**: `npm ls @xmldom/xmldom` mostra `0.8.15` ou maior (0.8.15 cabe em
`^0.8.6`, sem breaking change), e a suíte de import de `.docx` continua verde.

Se o `npm update` **não** mover a versão — porque outro pacote prende o range —
não force com `overrides` por conta própria: reporte qual pacote prende e pare.

Commit: `Atualiza @xmldom/xmldom para fechar o advisory do parser de .docx`

### Passo 4: `docx`

```bash
npm update docx && npm ls docx && npm test
```

Este é o de maior risco de regressão silenciosa: o `.docx` pode continuar sendo
gerado sem erro e sair **diferente**. Além da suíte, verifique:

```bash
npx jest $(grep -rln "buildDocx\|Packer" tests/ | head -4)
```

**Verify**: `npm ls docx` mostra 9.16.x; `npm test` exit 0.
Commit: `Atualiza docx para 9.16.2`

### Passo 5: Conferir o resultado

```bash
npm outdated                 # docx, express, mammoth e multer saem da coluna "Wanted"
npm audit --omit=dev | tail -8
npm run lint:docs && npm run docs && npm test
```

Compare o total de vulnerabilidades com o baseline do Passo 0 e **registre os dois
números no seu relatório final**. As que sobrarem devem ser apenas as de `openai`
(`zod` e `form-data`), `uuid`, `nanoid` (via `docx`, se o Passo 4 não a mover) e
transitivas de devDependencies — todas declaradas fora de escopo acima ou vetadas
como inalcançáveis em `plans/README.md`. Se sobrar alguma **fora** dessa lista,
reporte.

> **Atualizado em 2026-12-08**: `@xmldom/xmldom` saiu desta lista de sobras
> esperadas — agora é o Passo 3b e **deve** estar resolvido quando você chegar
> aqui. Se ainda aparecer no audit, volte ao 3b.
>
> `form-data` (HIGH, via `openai → @types/node-fetch`) e `nanoid` (HIGH, via
> `docx`) foram verificados como **inalcançáveis** por este código na auditoria
> de 2026-12-08: o projeto nunca faz upload multipart para a OpenAI, e o `docx`
> chama `nanoid` com tamanho fixo, nunca negativo. Não tente resolvê-los.

## Plano de testes

- **Nenhum teste novo.** A suíte existente é a verificação: ela já gera `.docx`
  de verdade (`buildDocx` + `Packer`), importa `.docx` (`mammoth` + `multer`) e
  exercita o servidor inteiro (`express` + `supertest`).
- **Verificação**: `npm test` → 56 suítes, 869 testes, exit 0, **igual ao baseline**.
  Qualquer teste que passe a falhar é regressão do bump, não ruído.

## Critérios de conclusão

- [ ] `npm outdated` não lista mais `docx`, `express`, `mammoth` nem `multer`
      com `Current` diferente de `Wanted`
- [ ] `npm test` exit 0 com o **mesmo** número de testes do baseline
- [ ] `npm audit --omit=dev` com menos vulnerabilidades que o baseline (números
      anotados no relatório)
- [ ] `git diff --stat` mostra apenas `package-lock.json` (e `package.json` só se
      algum range tiver sido ajustado, o que não deve acontecer)
- [ ] `git log --oneline` mostra 5 commits, um por pacote (incluindo o Passo 3b)
- [ ] `npm ls @xmldom/xmldom` mostra 0.8.15 ou maior
- [ ] `npm audit --omit=dev` não lista mais advisory de `@xmldom/xmldom`
- [ ] `npm ls uuid` continua em 9.x e `npm ls openai` em 4.x
- [ ] Linha do plano 013 atualizada em `plans/README.md`

## STOP conditions

- A suíte estar vermelha **antes** de você começar (Passo 0).
- Qualquer `npm update` alterar a versão de `uuid`, `openai` ou `dotenv` — não
  deveria; se alterar, desfaça (`git checkout package-lock.json`) e reporte.
- `npm test` ficar vermelho depois de um bump: **não ajuste o teste**. Desfaça
  aquele bump (`git checkout package-lock.json && npm ci`), siga com os outros,
  e reporte qual pacote quebrou o quê.
- Qualquer tentação de rodar `npm audit fix --force`. Não rode.
- `package.json` ganhar uma dependência nova (o `CLAUDE.md` proíbe).

## Notas de manutenção

- Depois deste plano, o que sobra é tudo breaking e merece plano próprio:
  `openai` 4→7 (maior), `express` 4→5, `uuid` 9→14, `dotenv` 16→18.
  Nenhum deles é urgente: os advisories que os acompanham não são alcançáveis
  por este código (motivos registrados em "Fora de escopo").
- Sem CI (plano 016), este tipo de atualização depende de alguém lembrar de rodar
  a suíte. É o principal argumento para fazer o 016 antes de repetir este.
- Quem revisar deve conferir que `package.json` **não** mudou: se mudou, alguém
  saiu do range e a mudança é maior do que este plano autoriza.
