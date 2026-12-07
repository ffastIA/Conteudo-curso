# Plan 009: Escapar aspas no HTML do frontend e nos dois sinks sem escape

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- public/app.js`
> Se o arquivo mudou desde este plano, compare os trechos de "Estado atual" com
> o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O frontend monta HTML por string e injeta com `innerHTML`. O escapador usado
nesses pontos, `escHtml`, cobre `&`, `<` e `>` — mas **não** cobre aspas, e é
usado dentro de atributos delimitados por aspas duplas. Dois outros pontos não
escapam absolutamente nada.

Os valores que passam por ali não são do usuário: são escolhidos pelo modelo a
partir de resultados de busca na web (ids do catálogo de temas, URLs e títulos de
fontes citadas, títulos de aula). Uma aspa dupla em qualquer um deles fecha o
atributo e permite introduzir um atributo de evento na página — a mesma página
que carrega o cookie de sessão e pode acionar, na mesma origem, todas as rotas de
geração, que gastam orçamento de API e escrevem arquivos na pasta do usuário.

O próprio repositório já faz certo em dois outros lugares: `public/markdown.js:156`
e `public/orcamento.js:23` escapam aspas. Só `escHtml` divergiu — e é justamente
por isso que a falha passou despercebida.

## Estado atual

- `public/app.js` — frontend (2.011 linhas), carregado pelo navegador, sem módulos
  e sem build. Não exporta nada.

O escapador incompleto (`public/app.js:265-268`):

```js
function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
```

Usos dentro de atributo com aspas duplas (escapam, mas não a aspa):

```js
// public/app.js:683
        `<a href="${escHtml(site.url)}" target="_blank" rel="noopener">${escHtml(site.title || site.url)}</a>`;

// public/app.js:811 e :955 (dois sites, mesma linha lógica)
            `<input type="checkbox" data-id="${escHtml(t.id)}" ${t.selecionado ? 'checked' : ''} class="curadoria-check" />` +
```

Sinks **sem escape nenhum**:

```js
// public/app.js:682 — `domain` vem de new URL(site.url).hostname
        `<img src="https://www.google.com/s2/favicons?sz=16&domain=${domain}" alt="" onerror="this.style.display='none'">` +

// public/app.js:1961 — c.stage e c.titulo, este último no formato `Aula N: <título da aula>`
      sel.innerHTML = (data.candidatos || []).map(c => `<option value="${c.stage}">${c.titulo}</option>`).join('');
```

Como esses valores são produzidos (por que são conteúdo não confiável):

- `t.id` — `server.js:2811`: `JSON.parse(completion.choices[0].message.content)`,
  catálogo de temas gerado pelo modelo a partir de resultados de busca web.
- `site.url` / `site.title` — `server.js:2588`: vêm das anotações `url_citation`
  de páginas que a ferramenta de busca alcançou.
- `c.titulo` — `server.js:5068`: título de aula, gerado pelo modelo.

Os dois escapadores que **já estão corretos**, para você seguir como padrão:

```js
// public/markdown.js:156
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// public/orcamento.js:23
const orcEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
```

Convenções do repo:

- JSDoc em português em funções alteradas. `npm run lint:docs` tem de ficar limpo.
- Nenhuma dependência npm nova.
- Testes de funções puras de `public/app.js` são feitos recortando a função do
  próprio arquivo com regex + `new Function` — ver
  `tests/unit/reconexao-sse.test.js:16-32`. Não existe jsdom no projeto.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `public/app.js` — a função `escHtml` e os cinco sinks listados
- `tests/unit/esc-html.test.js` — criar

**Fora de escopo — NÃO toque:**

- `public/markdown.js` e `public/orcamento.js` — já escapam aspas corretamente.
- A migração de `innerHTML` para `textContent`/`setAttribute` — é a correção
  estruturalmente melhor e é trabalho de outra tarefa; aqui o objetivo é fechar o
  furo sem reescrever a renderização.
- Adicionar CSP ou outros cabeçalhos de resposta — tarefa separada (exige mover
  ~31 handlers inline de `public/index.html`).
- `server.js` — a validação do JSON do modelo na origem é outro achado.

## Git workflow

- Branch: `advisor/009-escapar-aspas`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Tornar `escHtml` completo e tolerante a não-string

Substitua `public/app.js:265-268` por:

```js
/**
 * Escapa os caracteres especiais de HTML, incluindo aspas — o valor é interpolado
 * tanto em texto quanto dentro de atributos com aspas duplas, e boa parte do que
 * passa aqui vem do modelo a partir de resultados de busca web.
 * @param {*} s
 * @returns {string}
 */
function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
```

Note o `String(s ?? '')`: hoje a função chama `.replace` direto e quebra com
`undefined`. Isso alinha com `orcEsc` e `esc`.

**Verify**: `npm run lint:docs` → exit 0, sem avisos.

### Passo 2: Escapar os dois sinks que não escapam nada

Em `public/app.js:682`, envolva `domain`:

```js
        `<img src="https://www.google.com/s2/favicons?sz=16&domain=${escHtml(domain)}" alt="" onerror="this.style.display='none'">` +
```

Em `public/app.js:1961`, envolva os dois valores:

```js
      sel.innerHTML = (data.candidatos || []).map(c => `<option value="${escHtml(c.stage)}">${escHtml(c.titulo)}</option>`).join('');
```

**Verify**:

```bash
grep -n 'innerHTML' public/app.js | wc -l   # anote o número; não deve mudar
grep -n '\${domain}\|\${c.stage}\|\${c.titulo}' public/app.js
# Esperado: nenhuma saída (todos passaram a ir por escHtml)
```

### Passo 3: Varrer o arquivo atrás de outros sinks sem escape

```bash
grep -n 'innerHTML' public/app.js
```

Para cada linha, confirme que toda interpolação `${...}` dentro da string ou é um
literal do próprio código (ex.: `${i + 1}`, uma classe CSS fixa, um número já
convertido com `Math.round`) ou passa por `escHtml`. Corrija as que não passarem,
seguindo o mesmo padrão.

Se encontrar mais de **cinco** sinks adicionais que precisem de correção, pare e
reporte antes de corrigir — o escopo real é maior do que este plano previu.

**Verify**: liste no relatório final quais linhas você corrigiu além das do Passo 2.

### Passo 4: Teste da função pura

Crie `tests/unit/esc-html.test.js`, extraindo a função do próprio `public/app.js`
— copie a técnica de `tests/unit/reconexao-sse.test.js:16-32`, que recorta a
função com `^function <nome>\([\s\S]*?^}` e a instancia com `new Function`. Não
copie o corpo da função para o teste: o ponto da técnica é que o teste não
envelhece separado do código.

Casos a cobrir:

```js
test('escapa aspas duplas — o valor é interpolado dentro de atributos', () => {
  expect(escHtml('a" onerror="x')).not.toContain('"');
});
test('escapa aspas simples', () => {
  expect(escHtml("a' b")).not.toContain("'");
});
test('escapa & < > como antes', () => {
  expect(escHtml('<a & b>')).toBe('&lt;a &amp; b&gt;');
});
test('ampersand é escapado primeiro, sem duplicar entidades', () => {
  expect(escHtml('&lt;')).toBe('&amp;lt;');
});
test('não quebra com undefined ou null', () => {
  expect(escHtml(undefined)).toBe('');
  expect(escHtml(null)).toBe('');
});
```

**Verify**: `npx jest tests/unit/esc-html.test.js` → 5 testes passam.
Depois confirme que eles **pegam** o bug: reverta temporariamente o Passo 1, rode
(os dois primeiros devem **falhar**), e restaure.

### Passo 5: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Novo arquivo**: `tests/unit/esc-html.test.js`, 5 casos (aspas duplas, aspas
  simples, regressão de `& < >`, ordem do ampersand, entrada nula).
- **Padrão a seguir**: `tests/unit/reconexao-sse.test.js` — mesma técnica de
  recorte + `new Function`, mesmo cabeçalho `@module` em português.
- **Verificação**: `npm test` → 57 suítes, 874 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n 'function escHtml' -A 6 public/app.js` mostra `&quot;` e `&#39;`
- [ ] `npm test` exit 0 com a suíte nova passando
- [ ] Os testes de aspas falham quando o Passo 1 é revertido (verificado no Passo 4)
- [ ] `npm run lint:docs` exit 0
- [ ] `git diff --stat` mostra apenas `public/app.js` e o teste novo
- [ ] Linha do plano 009 atualizada em `plans/README.md`

## STOP conditions

- O Passo 3 revelar mais de cinco sinks adicionais sem escape — reporte antes de corrigir.
- Alguma tela depender visualmente de HTML cru passando por `escHtml` (ou seja,
  algum lugar que hoje *conta* com o escape incompleto para renderizar marcação).
  Se um teste ou uma inspeção indicar isso, pare: o conserto certo ali é outro.
- `npm test` ficar vermelho por causa de uma asserção que esperava a saída antiga
  de `escHtml` — leia o teste e reporte; não relaxe a asserção.

## Notas de manutenção

- A correção estrutural de verdade é parar de montar HTML por string nessas linhas
  e usar `textContent` + `setAttribute`. Ficou deliberadamente fora deste plano
  porque toca a renderização de três telas; se alguém for mexer nessas funções por
  outro motivo, é a hora de fazer.
- A segunda linha de defesa (CSP sem `'unsafe-inline'`) não existe hoje: há ~30
  handlers inline em `public/index.html` e um `onerror` gerado em
  `public/app.js:682`. Enquanto isso não mudar, `escHtml` é a única proteção.
- Quem revisar deve conferir que nenhum sink novo foi introduzido sem `escHtml`,
  e que os três escapadores do repo (`escHtml`, `esc`, `orcEsc`) continuam
  equivalentes.
