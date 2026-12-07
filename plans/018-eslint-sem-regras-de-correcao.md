# Plan 018: ESLint só valida JSDoc — ligar um núcleo de regras de correção

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- eslint.config.mjs package.json`
> Se algum deles mudou desde este plano, compare com "Estado atual" antes de
> prosseguir; divergência = STOP.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: MEDIUM (pode revelar muitos avisos de uma vez)
- **Depends on**: plano 016 (CI) para o valor completo; não é bloqueante
- **Category**: dx
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O projeto tem ESLint 10 instalado e `npm run lint:docs` roda com
`--max-warnings 0` — infraestrutura de lint completa. Mas **só as regras de
JSDoc estão ligadas**. Nenhuma regra de correção roda: variável não declarada,
`case` sem `break`, `catch` que engole tudo, promessa não aguardada, variável
não usada — nada disso é apontado.

Num arquivo de ~6.500 linhas (`server.js`), com dezenas de blocos
`try/catch/finally` e muito `async`, essa é a classe de erro mais barata de
pegar automaticamente e a mais cara de descobrir em produção.

Além disso, `tests/**` e `scripts/**` estão na lista de `ignores`: nem o lint de
JSDoc os alcança.

## Estado atual

`eslint.config.mjs`, inteiro — repare que a única fonte de regras é o plugin de
JSDoc:

```js
import jsdoc from 'eslint-plugin-jsdoc';

export default [
  {
    ignores: [
      'node_modules/**', 'coverage/**', 'docs/**', 'tests/**', 'scripts/**',
      'openspec/**', 'improve/**', 'plans/**', 'saidas/**', 'saídas/**', '.claude/**'
    ]
  },
  {
    files: ['*.js', 'config/**/*.js', 'public/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs' },
    plugins: { jsdoc },
    settings: { jsdoc: { mode: 'jsdoc' } },
    rules: {
      ...jsdoc.configs['flat/recommended'].rules,
      // … só regras jsdoc/* daqui para baixo
```

**Restrição decisiva — leia antes de escrever qualquer linha**: o caminho
canônico para ligar as regras básicas seria
`import js from '@eslint/js'` + `js.configs.recommended`. **`@eslint/js` NÃO está
instalado** neste projeto. Confirme você mesmo:

```bash
node -e "try{require.resolve('@eslint/js');console.log('existe')}catch(e){console.log('NAO EXISTE')}"
```

No commit deste plano a resposta é `NAO EXISTE`. E o `CLAUDE.md` do projeto é
explícito: **"Nenhuma dependência npm nova sem aprovação explícita."** Portanto
este plano **lista as regras à mão**. Não instale `@eslint/js`.

Segunda consequência de não usar um preset: sem `languageOptions.globals`,
regras como `no-undef` acusam `require`, `module`, `process`, `console`,
`__dirname`, `setTimeout`, `document`, `window`, `fetch`… Por isso o Passo 2
declara os globais explicitamente, e por isso `no-undef` fica **para o fim**.

Scripts relevantes (`package.json`):

```json
    "lint:docs": "eslint . --max-warnings 0",
```

Note que o nome do script diz `docs`. Se as regras deixarem de ser só de
documentação, o nome fica errado — ver Passo 5.

Convenções do repo:

- Nenhuma dependência npm nova. Commits em português.
- `server.js` não pode usar `console.*` — já garantido por teste
  (`tests/integration/custo-logs.test.js:191`); o lint vai reforçar.
- `.githooks/pre-commit` roda `npm run lint:docs`: toda regra que você ligar
  passa a bloquear commit. Isso é bom e é o ponto — mas exige que a base esteja
  limpa antes.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Lint | `npm run lint:docs` | exit 0, zero avisos |
| Lint de um arquivo | `npx eslint server.js` | — |
| Contar problemas | `npx eslint . 2>&1 \| tail -5` | — |
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |

## Escopo

**Em escopo:**

- `eslint.config.mjs` — regras e globais
- `package.json` — **apenas** a seção `scripts` (nome/adição de script)
- correções pontuais que o lint apontar em código de produção, **se** forem
  seguras e óbvias (ver Passo 4)

**Fora de escopo — NÃO toque:**

- **Instalar qualquer pacote** — inclusive `@eslint/js`, `globals`,
  `eslint-config-*`, `prettier`. Proibido pelo `CLAUDE.md`.
- Regras de estilo (aspas, ponto e vírgula, indentação, largura de linha). Elas
  produzem diff gigante, zero ganho de correção e enterram os achados reais.
- Tirar `tests/**` e `scripts/**` dos `ignores` **neste plano** — ver
  "Notas de manutenção". Fazer as duas coisas juntas transforma uma tarefa
  verificável em um mar de avisos.
- Reescrever ou refatorar código para agradar o lint. Se uma regra exigir
  mudança de lógica, desligue a regra com comentário e reporte.
- `jsdoc/*` — as regras de documentação atuais ficam exatamente como estão.

## Git workflow

- Branch: `advisor/018-eslint-regras-correcao`
- **Um commit por rodada de regras** (Passo 2, Passo 3, Passo 4), para que uma
  regra problemática possa ser revertida isolada.
- Não faça push nem abra PR.

## Passos

### Passo 1: Baseline

```bash
npm run lint:docs && echo "LIMPO"
node -e "try{require.resolve('@eslint/js');console.log('existe')}catch(e){console.log('NAO EXISTE')}"
```

Se o lint **já** estiver sujo antes de você mexer, **STOP** — limpar a base é
outra tarefa.

### Passo 2: Declarar os globais (pré-requisito de tudo)

Em `eslint.config.mjs`, dentro do bloco `languageOptions`, acrescente:

```js
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      // Declarados à mão: o pacote `globals` não está instalado e o CLAUDE.md
      // proíbe dependência nova. Sem isto, `no-undef` acusaria `require`,
      // `process`, `document` e companhia.
      globals: {
        // Node (server.js, módulos da raiz, config/)
        require: 'readonly', module: 'writable', exports: 'writable',
        process: 'readonly', console: 'readonly', Buffer: 'readonly',
        __dirname: 'readonly', __filename: 'readonly', global: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly',
        setInterval: 'readonly', clearInterval: 'readonly',
        setImmediate: 'readonly', queueMicrotask: 'readonly',
        URL: 'readonly', URLSearchParams: 'readonly',
        TextEncoder: 'readonly', TextDecoder: 'readonly',
        AbortController: 'readonly', AbortSignal: 'readonly',
        fetch: 'readonly', structuredClone: 'readonly',
        // Navegador (public/)
        window: 'readonly', document: 'readonly', navigator: 'readonly',
        localStorage: 'readonly', sessionStorage: 'readonly',
        EventSource: 'readonly', FormData: 'readonly', Blob: 'readonly',
        FileReader: 'readonly', alert: 'readonly', confirm: 'readonly',
        requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly',
        CustomEvent: 'readonly', Event: 'readonly'
      }
    },
```

A lista mistura Node e navegador de propósito: a configuração é um bloco só para
`*.js`, `config/**` e `public/**`. Separar em dois blocos é mais correto e é uma
mudança maior — fica para quando alguém quiser.

**Verify**: `npm run lint:docs` → exit 0, zero avisos (nenhuma regra nova ligada
ainda; este passo só prepara o terreno).

### Passo 3: Ligar o núcleo de regras de correção, como aviso

Acrescente ao bloco `rules`, **acima** das regras `jsdoc/*` para não sobrescrevê-las:

```js
      // ── Correção (ver plano 018). Listadas à mão porque @eslint/js não está
      // instalado e o projeto não aceita dependência nova. Só regras que apontam
      // erro provável — nada de estilo.
      'no-undef': 'warn',
      'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_' }],
      'no-dupe-keys': 'warn',
      'no-dupe-args': 'warn',
      'no-dupe-else-if': 'warn',
      'no-duplicate-case': 'warn',
      'no-unreachable': 'warn',
      'no-fallthrough': 'warn',
      'no-self-assign': 'warn',
      'no-self-compare': 'warn',
      'no-constant-condition': ['warn', { checkLoops: false }],
      'no-cond-assign': 'warn',
      'no-sparse-arrays': 'warn',
      'no-unsafe-negation': 'warn',
      'no-unsafe-optional-chaining': 'warn',
      'use-isnan': 'warn',
      'valid-typeof': 'warn',
      'require-atomic-updates': 'warn',
      'no-async-promise-executor': 'warn',
      'no-await-in-loop': 'off',   // o pipeline é sequencial de propósito
      'no-empty': ['warn', { allowEmptyCatch: true }], // `catch {}` é padrão no repo
      'no-prototype-builtins': 'warn',
      'no-useless-escape': 'warn',
      'no-irregular-whitespace': 'warn',
```

Duas escolhas que você deve preservar, porque vêm de padrões reais deste
código: `no-await-in-loop` desligado (a geração é sequencial por aula, de
propósito) e `allowEmptyCatch` (há vários `catch {}` deliberados, por exemplo em
`lerJsonSeguro`).

Rode e **conte**:

```bash
npx eslint . 2>&1 | tail -5
```

**Verify**: anote o número total de problemas. Esse número é o seu trabalho do
Passo 4.

**Se forem mais de 50 problemas**, pare aqui, commit a configuração com as
regras em `'off'` comentadas, e reporte a lista agrupada por regra. Ligar tudo
de uma vez com `--max-warnings 0` quebraria o hook de pre-commit de todo mundo.

### Passo 4: Zerar os avisos, com critério

Para cada aviso, nesta ordem de preferência:

1. **Erro real** (variável não declarada, chave duplicada, código inalcançável):
   corrija, de forma mínima. Se a correção mudar comportamento — e não só
   remover código morto — **pare e reporte**: virou bug encontrado, e bug
   encontrado merece seu próprio plano e seu próprio teste.
2. **Falso positivo por global faltando**: acrescente o global ao Passo 2.
3. **Padrão deliberado do projeto**: desligue a regra **com comentário dizendo
   por quê**, no `eslint.config.mjs` — não com `// eslint-disable` espalhado.

Depois de cada correção: `npm test` → exit 0. Nenhuma limpeza de lint pode
mudar o resultado da suíte.

**Verify**: `npm run lint:docs` → exit 0, zero avisos; `npm test` → exit 0.

### Passo 5: Acertar o nome do script

O script chama-se `lint:docs` e agora faz mais que documentação. Em
`package.json`, acrescente um alias sem remover o antigo (o hook de pre-commit,
o `CLAUDE.md` e a skill `finalizar-mudanca` chamam `lint:docs` pelo nome):

```json
    "lint": "eslint . --max-warnings 0",
    "lint:docs": "eslint . --max-warnings 0",
```

**Não** remova `lint:docs` e **não** mude `.githooks/pre-commit`. Mencione no
relatório que `CLAUDE.md` e a skill `finalizar-mudanca` poderiam passar a citar
`npm run lint` — é edição de documentação do usuário, deixe para ele.

**Verify**: `npm run lint && npm run lint:docs` → ambos exit 0.

### Passo 6: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Nenhum teste novo**: o artefato é a configuração do lint.
- **Verificação negativa obrigatória**: introduza temporariamente um erro óbvio
  (ex.: `const x = variavelQueNaoExiste;` no topo de `custo.js`), rode
  `npm run lint:docs`, confirme que **falha**, e desfaça. Sem isso você não sabe
  se as regras estão realmente ativas. Registre no relatório.
- **Regressão**: `npm test` → exit 0 com o mesmo número de testes do baseline.

## Critérios de conclusão

- [ ] `npm run lint:docs` exit 0, zero avisos
- [ ] O lint **falha** com um erro introduzido de propósito (verificado no Passo 6)
- [ ] `npm test` exit 0 com o mesmo número de testes do baseline
- [ ] `git diff package.json` mostra **apenas** a seção `scripts`
- [ ] `node -e "require.resolve('@eslint/js')"` continua falhando — nenhuma
      dependência nova foi instalada
- [ ] Toda regra desligada tem comentário com o motivo
- [ ] Linha do plano 018 atualizada em `plans/README.md`

## STOP conditions

- Mais de 50 problemas no Passo 3 — commit a configuração desligada e reporte.
- Qualquer aviso cuja correção mude comportamento: é bug, não limpeza. Reporte.
- Vontade de instalar `@eslint/js`, `globals` ou qualquer outro pacote. Proibido.
- `npm test` ficar vermelho por causa de uma correção de lint: reverta a
  correção e reporte.
- O lint apontar erro em `public/app.js` que dependa de um global de navegador
  exótico que você não tem certeza de que existe: acrescente-o aos globais
  **somente** se confirmar o uso no código; na dúvida, reporte.

## Notas de manutenção

- **`tests/**` e `scripts/**` continuam fora do lint.** Tirá-los dos `ignores` é
  a continuação natural deste plano e merece outro: são ~56 arquivos de teste
  com padrões próprios (`jest`, `describe`, `expect` como globais), e misturar
  isso aqui esconderia os achados de produção.
- Depois do plano 016 (CI), este lint roda em todo push e PR — é aí que ele
  passa a proteger quem não instalou o hook.
- Toda regra deste conjunto foi escolhida por apontar **erro provável**, não
  estilo. Quem for acrescentar regra deve aplicar o mesmo critério; estilo entra
  só se o projeto decidir adotar um formatador, o que é outra conversa (e outra
  dependência).
- Se um dia o projeto aceitar `@eslint/js`, a lista manual do Passo 3 pode ser
  trocada por `js.configs.recommended` mais os ajustes — e a lista de globais,
  pelo pacote `globals`.
