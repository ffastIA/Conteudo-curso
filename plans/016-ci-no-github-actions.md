# Plan 016: CI no GitHub Actions rodando lint, docs e testes

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `ls .github/workflows 2>/dev/null`
> Se já existir workflow, leia-o antes de criar outro; divergência = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (e facilita 013, 015 e todos os demais)
- **Category**: dx
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

Não existe `.github/` no repositório: **nenhuma verificação automática roda em
push ou PR**. A única barreira é o hook de pre-commit, e ele roda só duas das
três verificações do projeto:

```sh
npm run --silent docs:prompts || exit 1
git add docs/tutoriais/catalogo-de-prompts.md

if ! npm run --silent lint:docs; then
```

— ou seja, **`npm test` nunca roda automaticamente**, em lugar nenhum. A suíte
tem 869 testes e é a rede de segurança de todos os outros planos desta leva;
hoje ela só protege quem lembra de rodá-la. E o hook é local: quem clonar e não
rodar `npm install` (que instala o hook via script `prepare`) não tem nem isso.

## Estado atual

- Remote: `origin → https://github.com/ffastIA/Conteudo-curso.git`
- **O repositório é PÚBLICO.** Confirme você mesmo antes de começar:
  `gh repo view --json visibility`. Isso é determinante: nada de segredo pode
  entrar no workflow, e os logs do CI são visíveis a qualquer pessoa.
- Sem `.github/`, sem `engines` no `package.json`.
- Hook local: `.githooks/pre-commit` (ativado pelo script `prepare`), roda
  `docs:prompts` + `lint:docs`, **não** roda `npm test`.
- Scripts disponíveis (`package.json`):

```json
    "test": "jest",
    "test:coverage": "jest --coverage",
    "docs": "node scripts/gerar-catalogo-prompts.js && jsdoc -c jsdoc.json",
    "lint:docs": "eslint . --max-warnings 0",
    "docs:prompts": "node scripts/gerar-catalogo-prompts.js",
```

**A suíte não precisa de segredo nenhum.** Três fatos que sustentam isso, e que
você deve reconfirmar:

1. `jest.config.js` mapeia `openai` para `tests/__mocks__/openai.js` — nenhuma
   chamada real sai.
2. `tests/setup-env.js` define todas as variáveis que a suíte usa (inclusive
   `HEYGEN_API_KEY = 'test-heygen-key'` e `LANGFUSE_ENABLED = 'false'`).
3. O carregamento do `.env` em `server.js:19-42` só tenta descriptografar
   quando `.env` **não** existe **e** `.env.encrypted` **e** `.env.key` existem.
   No CI, `.env.key` não existe (está no `.gitignore`), então o bloco é pulado e
   `require('dotenv').config()` simplesmente não acha arquivo.

Versão do Node: não há `engines` declarado. O `PROJECT.md` cita Node 18; a suíte
usa Jest 30 e `node:` prefixed requires. Rode `node --version` na máquina do
projeto e use **essa** versão como a principal da matriz.

Convenções do repo:

- Nenhuma dependência npm nova.
- Commits em português.
- `tests/unit/docs-sincronizadas.test.js` confere a tabela de rotas do `README.md`
  e as contagens do `PROJECT.md` — se você documentar o CI no `README`, não mexa
  nessas seções.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Visibilidade do repo | `gh repo view --json visibility` | `PUBLIC` |
| Versão do Node local | `node --version` | anote |
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Cobertura | `npm run test:coverage` | gate de 70% de linhas |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Validar o YAML | `node -e "require('fs').readFileSync('.github/workflows/ci.yml','utf-8')"` + leitura atenta | — |

## Escopo

**Em escopo:**

- `.github/workflows/ci.yml` — criar
- `package.json` — acrescentar `"engines": { "node": ">=18" }` (ou a versão que
  o `node --version` indicar), **sem** tocar em dependências

**Fora de escopo — NÃO toque:**

- Qualquer segredo, variável de ambiente de produção, `.env*`. O CI não precisa
  de nenhum e o repositório é público.
- Deploy, publicação, release, badge que dependa de serviço externo pago.
- Branch protection / required checks no GitHub — é configuração da conta do
  usuário, não do repositório. Sugira no relatório; não configure.
- `.githooks/pre-commit` — continua como está (ver "Notas de manutenção").
- Adicionar linter novo, formatter ou action de terceiro além das oficiais
  `actions/checkout` e `actions/setup-node`.

## Git workflow

- Branch: `advisor/016-ci`
- Um commit, mensagem em português.
- Não faça push nem abra PR. **Importante**: como o repositório é público, o
  push é que torna o workflow visível e executável — deixe essa decisão para o
  usuário.

## Passos

### Passo 1: Confirmar os pressupostos

```bash
gh repo view --json visibility,nameWithOwner
node --version
ls .github 2>/dev/null || echo "sem .github"
npm test 2>&1 | tail -5
```

Se `gh repo view` disser que o repositório é **PRIVATE**, siga assim mesmo: o
workflow deste plano não usa segredo nenhum, então vale nos dois casos. Mas
registre no relatório qual era a visibilidade real.

Se `.github/workflows` já existir, **STOP** e reporte o que há lá.

### Passo 2: Criar o workflow

Crie `.github/workflows/ci.yml`:

```yaml
# Verificação automática em push e pull request: as mesmas três etapas que o
# CLAUDE.md exige localmente (lint de JSDoc, geração da documentação e suíte).
# Nenhum segredo é usado: a suíte substitui o cliente OpenAI pelo mock de
# tests/__mocks__/openai.js e tests/setup-env.js define todas as variáveis.
name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  verificar:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '18'
          cache: npm

      - name: Instalar dependências
        run: npm ci

      - name: Lint de JSDoc
        run: npm run lint:docs

      - name: Catálogo de prompts e documentação
        run: npm run docs

      - name: Catálogo versionado está atualizado
        run: git diff --exit-code -- docs/tutoriais/catalogo-de-prompts.md

      - name: Testes com cobertura
        run: npm run test:coverage
```

Três escolhas que você deve preservar:

- **`permissions: contents: read`** — o workflow não precisa escrever nada.
  Num repositório público isso importa.
- **O passo `git diff --exit-code`** é a parte que o hook local faz e que ninguém
  mais faz: ele falha se o catálogo versionado estiver desatualizado em relação
  ao que `npm run docs` gera. É o mesmo contrato de
  `tests/unit/documentacao.test.js`, agora garantido antes do merge.
- **`npm run test:coverage`** em vez de `npm test`: aplica o gate de 70% de
  linhas do `jest.config.js`. Se isso tornar o CI vermelho por cobertura (e não
  por teste), veja as STOP conditions.

Ajuste `node-version` para a versão que o Passo 1 mostrou, se for diferente de 18.

**Verify**:

```bash
npm ci && npm run lint:docs && npm run docs && git diff --exit-code -- docs/tutoriais/catalogo-de-prompts.md && npm run test:coverage
```

Essa linha é exatamente o que o CI vai rodar. Se ela passa aqui, passa lá.
Se o `git diff --exit-code` falhar, é porque o catálogo versionado está
desatualizado **agora** — inclua o arquivo regenerado no seu commit e diga isso
no relatório.

### Passo 3: Declarar a versão do Node

Em `package.json`, logo após `"main"`, acrescente:

```json
  "engines": {
    "node": ">=18"
  },
```

Use o mesmo número do `node-version` do workflow. Isso documenta o pressuposto e
faz `npm ci` avisar em versão incompatível.

**Verify**: `node -e "JSON.parse(require('fs').readFileSync('package.json'))"` →
sem erro; `npm test` → exit 0.

### Passo 4: Uma linha no README

No `README.md`, na seção de desenvolvimento (localize com
`grep -n "npm test" README.md`), acrescente uma frase dizendo que as três
verificações rodam automaticamente em push e PR via `.github/workflows/ci.yml`.

**Não** mexa na tabela de rotas nem nas contagens — `tests/unit/docs-sincronizadas.test.js`
as confere.

**Verify**: `npx jest tests/unit/docs-sincronizadas.test.js` → passa.

### Passo 5: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Nenhum teste novo.** O artefato é o próprio workflow; a verificação é rodar
  localmente a mesma sequência de comandos (Passo 2).
- **Verificação adicional**: só o push faz o GitHub executar o workflow, e o
  push é decisão do usuário. No relatório, diga explicitamente que o workflow
  **não foi executado no GitHub** e o que falta para isso.

## Critérios de conclusão

- [ ] `.github/workflows/ci.yml` existe e contém os cinco passos (`npm ci`,
      `lint:docs`, `docs`, `git diff --exit-code`, `test:coverage`)
- [ ] O workflow **não** referencia `secrets.` em lugar nenhum:
      `grep -c "secrets\." .github/workflows/ci.yml` → 0
- [ ] `permissions: contents: read` presente
- [ ] A sequência completa do Passo 2 roda verde localmente
- [ ] `package.json` tem `engines.node`, e **nenhuma** mudança em `dependencies`
      ou `devDependencies`: `git diff package.json` mostra só o bloco `engines`
- [ ] `npm test` exit 0
- [ ] Linha do plano 016 atualizada em `plans/README.md`

## STOP conditions

- `npm run test:coverage` falhar **por cobertura** (abaixo de 70% de linhas) e
  não por teste quebrado. Nesse caso, troque o passo por `npm test` no workflow,
  deixe um comentário no YAML dizendo que o gate de cobertura ficou de fora e
  **por quê**, e reporte — baixar o threshold está fora do que este plano
  autoriza.
- `git diff --exit-code -- docs/tutoriais/catalogo-de-prompts.md` falhar e você
  não conseguir explicar a diferença: pare e reporte o diff.
- Vontade de acrescentar segredo, deploy ou action de terceiro. Não faça.
- `.github/workflows` já existir com outro workflow.

## Notas de manutenção

- O hook de pre-commit continua existindo e é **complementar**: ele dá feedback
  em segundos e mantém o catálogo em dia; o CI é a rede que pega quem usa
  `--no-verify` ou nunca rodou `npm install`. Não substitua um pelo outro.
- Depois que o workflow estiver no GitHub, o passo natural (que o usuário precisa
  fazer na interface, não o executor) é marcar o job `verificar` como *required
  check* na branch `main`. Mencione isso no relatório.
- Toda verificação nova que o `CLAUDE.md` passar a exigir deve entrar aqui no
  mesmo commit — é esse arquivo que torna a regra real para quem não leu o
  `CLAUDE.md`.
- O repositório é público: qualquer coisa impressa no log do CI é pública.
  Nenhum passo deste workflow imprime variável de ambiente, e assim deve ficar.
