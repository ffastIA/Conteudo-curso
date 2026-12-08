# Plan 034: Cobrir de verdade a metade descoberta do controle de exemplos

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação antes de passar ao próximo passo. Se ocorrer qualquer coisa da
> seção "Condições de PARADA", pare e reporte. Ao terminar, atualize a linha
> deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- public/app.js tests/unit/exemplos-controle-ui.test.js`

## Status

- **Prioridade**: P2
- **Esforço**: M
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: tests
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

`tests/unit/exemplos-controle-ui.test.js` tem duas metades de qualidade muito
diferente.

A primeira (`:44-115`) é boa e **deve ficar**: extrai `lerExemplos` e
`sincronizarEscopoExemplos` de `public/app.js` e as executa contra um DOM mínimo
montado à mão. Exclusividade das caixas, "desmarcar devolve marcada" e os três
textos de dica são comportamento executado.

A terceira (`:118-136`) é só casamento de literal, com espaçamento exato:

```js
expect(APP).toContain("body: JSON.stringify({ orientacoes: orientacoesVal, ...lerExemplos() })");
expect(APP).toContain("cb.checked = cb.value === c.exemplosEscopo");
expect(APP).toContain("sel.value = String(c.exemplosQtd)");
```

**O cenário concreto que isso deixa passar**: alguém remove
`public/app.js:1896` (`sincronizarEscopoExemplos()`) ao refatorar a restauração
do projeto. Ao abrir um projeto com `exemplosEscopo: 'aula'`, as duas caixas
podem ficar marcadas — a de `objetivo` vem `checked` do HTML
(`public/index.html:427`) — e a dica descreve a escolha anterior. O usuário
confirma a Etapa 5 vendo "por objetivo" e recebe material dimensionado "por
aula", com o orçamento de saída que isso implica. **Suíte: 995 verdes.**

Segundo cenário: `precisaPreview` passa a comparar
`previewAprovado.exemplosQtd` consigo mesma (sempre falso) — a prévia aprovada
deixa de ser invalidada ao mudar de 1 para 3 artefatos, e `toContain('exemplosQtd')`
continua passando.

Terceiro: qualquer mudança de espaçamento na linha 120 quebra o teste sem que
nada tenha regredido.

## Estado atual

### O que já é executável e serve de padrão

`tests/unit/exemplos-controle-ui.test.js:63-73` — o helper `carregar(dom)`
extrai funções de `app.js` por nome e as executa com `new Function`:

```js
  function carregar(dom) {
    const extrai = (nome) => {
      const ini = APP.indexOf(`function ${nome}(`);
      expect(ini).toBeGreaterThan(-1);
      return APP.slice(ini, APP.indexOf('\n}', ini) + 2);
    };
    const fonte = extrai('lerExemplos') + '\n' + extrai('sincronizarEscopoExemplos') +
      '\nreturn { lerExemplos, sincronizarEscopoExemplos };';
    // eslint-disable-next-line no-new-func
    return new Function('document', fonte)(dom.document);
  }
```

E `montarDom` (`:46-61`) já responde a `querySelectorAll('.exemplos-escopo')`,
`querySelector('.exemplos-escopo:checked')` e `getElementById`.

**A técnica necessária já existe no arquivo. Falta aplicá-la.**

### Por que os três casos não são extraíveis hoje

1. **O corpo do POST** está dentro de `executarPreview` (`public/app.js:1323`),
   uma função `async` grande com muitas dependências de DOM e de rede.
2. **`precisaPreview`** (`:1307`) é extraível por nome, mas depende de `state`
   e de `lerExemplos` no escopo.
3. **A restauração** (`:1889-1896`) está **inline** dentro de `carregarProjeto`,
   uma função enorme. Não há nome para extrair.

### A correção é tornar o código testável

Dois recortes pequenos em `public/app.js`, que não mudam comportamento:

- Extrair o corpo do POST para `corpoDasOrientacoes()`.
- Extrair o bloco de restauração para `restaurarExemplos(c)`.

Depois disso os três casos viram testes executáveis com o helper que já existe.

### Convenções do repositório

- JSDoc em português em toda função nova: descrição, `@param`, `@returns`.
- Frontend vanilla, sem build.
- O arquivo de teste já declara seu limite no cabeçalho `@file` — mantenha esse
  tom ao atualizá-lo.

## Comandos

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 65 suítes, exit 0 |
| Filtrado | `npm test -- exemplos-controle-ui` | verde |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo**: `public/app.js`, `tests/unit/exemplos-controle-ui.test.js`.

**Fora de escopo**:
- `tests/unit/exemplos-controle-ui.test.js:20-115` — os dois primeiros
  `describe` ficam **como estão**. O primeiro é asserção estrutural legítima
  (prova uma propriedade do HTML); o segundo já executa.
- Qualquer mudança de comportamento em `app.js`. Os dois recortes são
  mecânicos: o código movido é idêntico, só ganha nome.
- Acrescentar jsdom ou qualquer dependência. Dependência nova exige aprovação
  explícita do dono (`CLAUDE.md`).
- A fiação de eventos de `public/app.js:569-573`. Continua fora de alcance sem
  ferramenta de DOM — vira limite declarado, não cobertura fingida.

## Git

- Branch: `advisor/034-exemplos-ui-coberto`
- **Dois commits**: (A) os recortes em `app.js`; (B) os testes executáveis.

## Passos

### Passo 1 (A): extrair `corpoDasOrientacoes()`

Em `public/app.js`, acrescente perto de `lerExemplos` (`:1261`):

```js
/**
 * Corpo do `POST /api/orientacoes`: as orientações ao instrutor e a escolha de
 * exemplos da Etapa 5, que são da mesma tela e do mesmo momento.
 *
 * Existe como função nomeada para ser testável sem subir a prévia inteira — o
 * risco que ela cobre é a escolha de exemplos deixar de acompanhar o envio.
 * @returns {{orientacoes: string, exemplosEscopo: string, exemplosQtd: number}}
 */
function corpoDasOrientacoes() {
  return {
    orientacoes: (document.getElementById('orientacoes')?.value || '').trim(),
    ...lerExemplos()
  };
}
```

Em `executarPreview` (`:1323-1330`), use-a. Atenção: a variável local
`orientacoesVal` é usada mais adiante na função — **confira** antes de removê-la;
se for, mantenha a variável e passe o corpo pela função nova.

**Verifique**: `npm test` → verde, mesmo número de testes.

### Passo 2 (A): extrair `restaurarExemplos(c)`

Mova o bloco de `public/app.js:1889-1896` para uma função nomeada, logo depois de
`sincronizarEscopoExemplos`:

```js
/**
 * Repõe nas caixas e no seletor a escolha de exemplos gravada no projeto.
 *
 * A escolha vive em `config` mas é da Etapa 5: sem isto o controle mostraria o
 * padrão do HTML enquanto o servidor geraria com outra coisa. A chamada final a
 * `sincronizarEscopoExemplos()` é obrigatória — é ela que garante exclusividade
 * e atualiza a dica.
 * @param {Object} c - `config` do projeto carregado.
 * @returns {void}
 */
function restaurarExemplos(c) {
  if (c?.exemplosEscopo) {
    document.querySelectorAll('.exemplos-escopo').forEach(cb => { cb.checked = cb.value === c.exemplosEscopo; });
  }
  if (c?.exemplosQtd != null) {
    const sel = document.getElementById('exemplosQtd');
    if (sel) sel.value = String(c.exemplosQtd);
  }
  sincronizarEscopoExemplos();
}
```

Em `carregarProjeto`, substitua o bloco por `restaurarExemplos(c);`.

**Verifique**: `npm test` → verde, mesmo número de testes. `git diff` deve
mostrar código **movido**, não reescrito.

**Commit A**.

### Passo 3 (B): trocar os três literais por execução

Em `tests/unit/exemplos-controle-ui.test.js`, reescreva o terceiro `describe`.

O helper `carregar` precisa aceitar mais funções e mais contexto. Generalize-o
para receber a lista de nomes e os globais injetados (`document`, `state`).

1. **"a escolha vai junto das orientações"** → executar `corpoDasOrientacoes()`
   contra o DOM falso (acrescente `orientacoes: { value: ' texto ' }` a
   `montarDom`) e asserir o objeto inteiro:
   `{ orientacoes: 'texto', exemplosEscopo: 'aula', exemplosQtd: 3 }`.
   Isso pega o `trim`, o espalhamento e a escolha, de uma vez.

2. **"mudar a escolha invalida a prévia aprovada"** → executar `precisaPreview()`
   com `state` injetado. Dois casos, em direções opostas:
   - `previewAprovado` com `exemplosQtd: 1` e DOM com `3` → **true**
   - `previewAprovado` igual ao DOM → **false**
   Um caso só não serve: uma comparação sempre-verdadeira passaria no primeiro.

3. **"a restauração repõe a escolha e sincroniza"** → executar
   `restaurarExemplos({ exemplosEscopo: 'aula', exemplosQtd: 2 })` e asserir que
   as caixas ficaram `[false, true]`, que o seletor virou `'2'` **e que a dica
   mudou**. A dica é a prova de que `sincronizarEscopoExemplos()` foi chamada —
   é exatamente o cenário de falha que motivou este plano.

**Verificação contra o bug revertido** (obrigatória): remova temporariamente a
chamada `sincronizarEscopoExemplos()` de `restaurarExemplos` e confirme que o
caso 3 **falha**. Recoloque.

**Commit B**.

### Passo 4: fechar

```
npm run lint:docs && npm run docs && npm test
```

## Plano de teste

Os três casos do Passo 3, mais a atualização do cabeçalho `@file` do arquivo
declarando o que continua **sem** cobertura: a fiação de eventos de
`public/app.js:569-573` e qualquer comportamento que dependa de um clique real.
Dizer isso vale mais do que deixar a impressão de que o controle está coberto.

Verificação: `npm test -- exemplos-controle-ui` → verde, com ao menos 1 teste a
mais que os 11 atuais (os três trocados viram quatro, porque o caso 2 ganha as
duas direções).

## Critérios de pronto

- [ ] `npm run lint:docs`, `npm run docs`, `npm test` → todos exit 0
- [ ] `grep -c "APP).toContain" tests/unit/exemplos-controle-ui.test.js` → `0`
- [ ] `grep -c "function corpoDasOrientacoes\|function restaurarExemplos" public/app.js` → `2`
- [ ] Remover `sincronizarEscopoExemplos()` de `restaurarExemplos` faz um teste falhar
- [ ] `git status` limpo fora do escopo
- [ ] Linha atualizada em `plans/README.md`

## Condições de PARADA

- No Passo 1, `orientacoesVal` ser usada depois do `fetch` de um jeito que o
  recorte quebraria. Mantenha a variável e reporte.
- Algum teste fora do escopo quebrar: os recortes mudaram comportamento, o que
  não deveriam.
- O caso 3 do Passo 3 passar com a chamada a `sincronizarEscopoExemplos()`
  removida.
- Você se vir acrescentando jsdom ou qualquer dependência.

## Notas de manutenção

- **O que vai interagir**: qualquer campo novo da Etapa 5 que precise sobreviver
  ao recarregamento. O lugar é `restaurarExemplos` (ou uma irmã dela), e o teste
  do caso 3 é o modelo.
- **O que o revisor deve olhar**: que os dois recortes do Passo 1 e 2 sejam
  código **movido**, não reescrito — `git diff` deve deixar isso óbvio.
- **Limite que continua declarado**: sem ferramenta de DOM, nenhum teste prova
  que um clique real dispara `sincronizarEscopoExemplos`. O que passa a estar
  provado é que a função faz a coisa certa quando chamada, e que a restauração a
  chama.
