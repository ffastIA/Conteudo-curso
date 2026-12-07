# Plan 021: Duas estimativas de tokens divergentes e uma função de orçamento morta

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- custo.js avaliacao.js`

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW (se você seguir o plano; MEDIUM se tentar unificar a constante)
- **Depends on**: none
- **Category**: tech-debt
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

Existem **duas** funções exportadas chamadas `estimarTokens`, em dois módulos,
com constantes diferentes:

- `custo.estimarTokens` → `length / 4`
- `avaliacao.estimarTokens` → `length / 3.5`

Para o mesmo texto, a segunda devolve ~14% mais tokens que a primeira. Quem
abrir um dos arquivos não tem como saber que o outro existe nem por que
discordam — e `server.js` usa **as duas**, em decisões diferentes, sem nada que
explique a escolha.

**Importante, e é o que define o escopo deste plano**: as duas constantes estão
provavelmente **certas para o que cada uma faz**.

- `avaliacao.estimarTokens` decide se um prompt cabe no limite de contexto
  (`server.js:3790, 3800, 3905, 3912, 3966, 4004, 4008, 4016`). Errar para
  **mais** é seguro: divide o trabalho antes da hora. Errar para menos estoura a
  janela.
- `custo.estimarTokens` alimenta a estimativa de custo
  (`custo.js:97`, dentro de `estimarCustoChamada`), e essa estimativa é
  **calibrada contra o consumo real** por um fator (`orcamento.js:406, 650`:
  `base * fatorDe(uso, etapa) * (1 + margem)`).

Essa calibração é a razão de **não** unificar a constante: trocar `/4` por
`/3.5` moveria a base e o fator de calibração absorveria a diferença ao longo do
tempo — um churn de números sem ganho, com risco de disparar o disjuntor de
custo (`orcamento.js:529`, `u.custo > fatorCusto * u.estimativaUsd`) durante a
reacomodação.

Então o problema real não é o número: é que **a divergência é invisível e não
está protegida por teste**. Alguém "arruma" uma das duas um dia, de boa fé.

De quebra, `custo.verificarOrcamento` é exportada, testada e **não tem nenhum
chamador em produção**: a trava de orçamento real vive em `governanca`/`orcamento`.

## Estado atual

`custo.js:38-41`:

```js
/**
 * Estimativa rápida de tokens por caracteres (≈ 4 por token em português).
 * @param {string} texto
 * @returns {number}
 */
const estimarTokens = (texto) => Math.ceil(String(texto || '').length / 4);
```

`avaliacao.js:43-50`:

```js
/**
 * Estima a quantidade de tokens de um texto em português (~3,5 caracteres por token).
 * @param {string} texto
 * @returns {number}
 */
function estimarTokens(texto) {
  return Math.ceil(String(texto || '').length / 3.5);
}
```

O único uso da versão de custo (`custo.js:97`):

```js
    { prompt_tokens: estimarTokens(texto), completion_tokens: Math.round(teto / 2) },
```

A calibração que absorve o erro (`orcamento.js:650`):

```js
  const valor = base * fatorDe(uso, etapa) * (1 + tetos.margemPct / 100);
```

A função sem chamador (`custo.js:337` e export em `:384`):

```js
function verificarOrcamento({ acumulado = 0, estimativa = 0, env = process.env }) {
...
module.exports = { estimarEtapa, estimarCustoChamada, estimarTokens, verificarOrcamento, lerOrcamento, … };
```

Única menção fora do código: o design arquivado
`openspec/changes/archive/2026-10-26-governanca-de-custo/design.md`, que a cita
como parte do estado de então. É registro histórico, **não** uma spec viva.

Testes que fixam o comportamento atual (`tests/unit/avaliacao.test.js:13-15`):

```js
    expect(estimarTokens('')).toBe(0);
    expect(estimarTokens('a'.repeat(35))).toBe(10);
    expect(estimarTokens('a'.repeat(36))).toBe(11);
```

Convenções do repo:

- JSDoc em português em toda exportada alterada; `npm run lint:docs` limpo.
- Nenhuma dependência npm nova. Commits em português.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Testes alvo | `npx jest tests/unit/custo.test.js tests/unit/avaliacao.test.js` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0 |

## Escopo

**Em escopo:**

- `custo.js` — JSDoc e constante nomeada de `estimarTokens`; decisão sobre
  `verificarOrcamento`
- `avaliacao.js` — JSDoc e constante nomeada de `estimarTokens`
- `tests/unit/custo.test.js` e `tests/unit/avaliacao.test.js` — teste que fixa a
  divergência

**Fora de escopo — NÃO toque:**

- **Unificar as duas constantes num número só.** É a mudança que parece óbvia e
  é a errada: ver "Por que isso importa". Se você achar que deve, **reporte**.
- `orcamento.js`, a calibração, o disjuntor e os limites.
- `server.js` — nenhum chamador muda.
- Trocar a heurística por um tokenizador de verdade (`tiktoken`) — seria
  dependência nova, proibida pelo `CLAUDE.md`.
- O design arquivado em `openspec/changes/archive/` — registro histórico, não se
  edita.

## Git workflow

- Branch: `advisor/021-estimativa-tokens`
- Dois commits: (1) documentação e teste da divergência; (2) `verificarOrcamento`.
- Não faça push nem abra PR.

## Passos

### Passo 1: Nomear as constantes e explicar a divergência nos dois lados

Em `custo.js`, acima de `estimarTokens`:

```js
/**
 * Caracteres por token usados na ESTIMATIVA DE CUSTO (≈ 4 em português).
 * Divergente de propósito do valor de `avaliacao.js` (3,5): aqui o número é a
 * base de uma estimativa que `orcamento.js` calibra contra o consumo real
 * (fator por etapa); lá ele decide se um prompt cabe na janela de contexto, e
 * subestimar estouraria a janela. Ver plans/021.
 */
const CHARS_POR_TOKEN_CUSTO = 4;

/**
 * Estimativa rápida de tokens por caracteres, para custo.
 * Não é a mesma de `avaliacao.estimarTokens` — ver {@link CHARS_POR_TOKEN_CUSTO}.
 * @param {string} texto
 * @returns {number}
 * @example
 * estimarTokens('a'.repeat(40)); // => 10
 */
const estimarTokens = (texto) => Math.ceil(String(texto || '').length / CHARS_POR_TOKEN_CUSTO);
```

Em `avaliacao.js`, o simétrico:

```js
/**
 * Caracteres por token usados para DECIDIR SE O PROMPT CABE na janela de contexto
 * (≈ 3,5 em português — deliberadamente mais conservador que o 4 de `custo.js`,
 * porque subestimar aqui estoura a janela da chamada). Ver plans/021.
 */
const CHARS_POR_TOKEN_LIMITE = 3.5;

/**
 * Estima a quantidade de tokens de um texto em português, para o controle de
 * limite de entrada. Não é a mesma de `custo.estimarTokens` — ver
 * {@link CHARS_POR_TOKEN_LIMITE}.
 * @param {string} texto
 * @returns {number}
 * @example
 * estimarTokens('a'.repeat(35)); // => 10
 */
function estimarTokens(texto) {
  return Math.ceil(String(texto || '').length / CHARS_POR_TOKEN_LIMITE);
}
```

Os valores **não mudam**. Só ficam nomeados e justificados.

**Verify**:

```bash
npm test && npm run lint:docs   # Esperado: exit 0, nenhum número alterado
```

### Passo 2: Fixar a divergência num teste

Em `tests/unit/custo.test.js`, acrescente:

```js
test('a estimativa de custo diverge da de limite DE PROPÓSITO', () => {
  const avaliacao = require('../../avaliacao');
  const texto = 'a'.repeat(1400);
  // custo: base de uma estimativa que orcamento.js calibra contra o uso real.
  expect(custo.estimarTokens(texto)).toBe(350);
  // limite de contexto: mais conservador — subestimar aqui estoura a janela.
  expect(avaliacao.estimarTokens(texto)).toBe(400);
  // Se este teste quebrar, alguém unificou as duas. Isso não é uma correção
  // automática: leia plans/021 antes de ajustar o número.
  expect(avaliacao.estimarTokens(texto)).toBeGreaterThan(custo.estimarTokens(texto));
});
```

Confirme os dois números rodando o teste; se derem diferente, use os valores
reais (e confira a conta: 1400/4 = 350; 1400/3,5 = 400).

**Verify**: `npx jest tests/unit/custo.test.js` → passa, com 1 teste a mais.

Commit 1.

### Passo 3: Decidir sobre `verificarOrcamento`

Primeiro, confirme que ela está mesmo morta:

```bash
grep -rn "verificarOrcamento" --include=*.js . --exclude-dir=node_modules --exclude-dir=.claude
```

- Se aparecer **somente** em `custo.js` (definição + export) e em
  `tests/unit/custo.test.js`: **remova** a função, o export e os três testes que
  a cobrem. Ela foi substituída pela trava de `governanca`/`orcamento`, e código
  morto com teste verde é pior que código morto sem teste — passa a impressão de
  estar em uso.
- Se aparecer em **qualquer outro lugar** (`scripts/`, `public/`, uma spec viva
  em `openspec/specs/`): **não remova**. Acrescente ao JSDoc uma frase dizendo
  quem a usa, e pare por aqui.

A menção em `openspec/changes/archive/2026-10-26-governanca-de-custo/design.md`
**não** conta: é change arquivada, descrição do estado de então.

Se remover, acrescente ao commit a linha de contexto no corpo da mensagem:
*"Sem chamador em produção desde que a trava de orçamento passou para
governanca/orcamento."*

**Verify**:

```bash
grep -rn "verificarOrcamento" --include=*.js . --exclude-dir=node_modules --exclude-dir=.claude
# Esperado (se removeu): nenhuma saída
npm test && npm run lint:docs
```

Commit 2.

### Passo 4: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Teste novo** (1): fixa a divergência entre as duas estimativas, com
  comentário explicando que ela é intencional.
- **Testes removidos** (3, só se `verificarOrcamento` sair): os de
  `tests/unit/custo.test.js` que cobrem a função removida. Justifique a remoção
  no relatório — é a única remoção de teste que este plano autoriza.
- **Verificação**: `npm test` → exit 0.

## Critérios de conclusão

- [ ] `grep -n "CHARS_POR_TOKEN" custo.js avaliacao.js` → 2 definições + 2 usos
- [ ] Os valores numéricos **não** mudaram: `custo.estimarTokens('a'.repeat(40))`
      continua 10 e `avaliacao.estimarTokens('a'.repeat(35))` continua 10
- [ ] O teste da divergência passa e está comentado
- [ ] `verificarOrcamento` removida **ou** documentada com seu chamador real
      (diga no relatório qual caminho e por quê)
- [ ] `npm test` exit 0
- [ ] `npm run lint:docs` exit 0
- [ ] `git diff --stat` não mostra `server.js` nem `orcamento.js`
- [ ] Linha do plano 021 atualizada em `plans/README.md`

## STOP conditions

- Vontade de unificar as duas constantes. Reporte o argumento; não unifique.
- Algum teste de custo, orçamento ou disjuntor mudar de resultado — significa
  que você moveu um número que deveria ter ficado parado.
- `verificarOrcamento` aparecer num chamador real: não remova.
- `npm run lint:docs` reclamar de `{@link}` para constante: troque por uma
  menção em texto, não desligue a regra.

## Notas de manutenção

- A pergunta que a próxima pessoa vai fazer é "por que 4 aqui e 3,5 ali?". O
  Passo 1 existe para que a resposta esteja nos dois arquivos, e o Passo 2 para
  que a unificação acidental quebre um teste com explicação dentro.
- Se um dia o projeto quiser precisão de verdade na contagem, o caminho é usar o
  `usage` que a própria API devolve para calibrar (já é o que `orcamento.js`
  faz) — não um tokenizador local, que seria dependência nova.
- Quem revisar deve conferir que **nenhum número mudou**: este plano é de
  clareza, não de cálculo.
