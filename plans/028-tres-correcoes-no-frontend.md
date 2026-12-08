# Plan 028: Três correções no frontend — escape de apóstrofo, esquema de URL e o favicon que vaza domínios

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- public/app.js public/markdown.js public/orcamento.js tests/unit/esc-html.test.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: security
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

Três correções pequenas, no mesmo par de arquivos, que valem mais juntas do que
separadas. Nenhuma é explorável hoje por um atacante remoto — a ferramenta roda
em `127.0.0.1` e é mono-usuária. Todas são baratas e fecham caminhos que a
próxima mudança reabriria sem querer.

**A (apóstrofo).** O JSDoc de `escHtml` (`public/app.js:270-271`) afirma:
*"Equivalente a `esc` (`public/markdown.js`) e `orcEsc` (`public/orcamento.js`);
os três devem continuar iguais."* **Não são iguais**: `escHtml` escapa
`& < > " '`, e os outros dois param no `"`. Hoje é inofensivo — todos os
atributos interpolados nesses dois arquivos usam aspas duplas. O custo é o
comentário mandar o próximo mantenedor confiar que são intercambiáveis, um dia
depois de o plano 009 ter sido executado exatamente contra essa classe de erro.

Pior: existe um teste que diz cobrir isso. `tests/unit/esc-html.test.js:62` tem
um `describe` chamado "os três escapadores do projeto continuam equivalentes",
com o comentário *"Se um divergir de novo, é por aqui que se descobre"* — e ele
está **verde com os três já divergentes**, porque a asserção só verifica se a
string `&quot;` aparece em algum lugar do arquivo-fonte. É a terceira vez nesta
base de código que um teste afirma uma invariante no nome e não a verifica no
corpo (ver também `plans/024`).

**B (esquema de URL).** Dois sinks montam `href` a partir da URL de uma fonte de
pesquisa sem restringir o esquema (`public/app.js:704` e `:1136`). O
renderizador de Markdown do mesmo projeto já restringe — `public/markdown.js:113`
e `:117` só casam `https?://`. **Exploitabilidade honesta: baixa.** O único
produtor hoje é o campo `url_citation` da Responses API da OpenAI, que não está
sob controle de um atacante de página web; o caminho realista restante é o
usuário editar à mão o `scr/pesquisa.json` do próprio projeto, o que é
auto-infligido. Entra porque o conserto é de uma linha e porque a inconsistência
com `markdown.js` é o tipo de coisa que o próximo sink copia errado.

**C (favicon).** `public/app.js:703` busca um ícone de 16px em
`google.com/s2/favicons` para **cada fonte** da pesquisa. É a única requisição a
terceiro que a interface faz: o `index.html` não tem CDN e o `style.css` não tem
`url()` nem `@import`. Numa ferramenta explicitamente local-first, isso manda o
tema de cada curso em elaboração para o Google, como sequência de domínios
consultados, sem consentimento e sem valor funcional além do ícone.

## Estado atual

### Arquivos envolvidos

- `public/app.js` — `escHtml` (268–280), o painel de fontes (703–705), o segundo
  sink de `href` (1134–1137).
- `public/markdown.js` — `esc` (156), e as regex que já restringem esquema (113, 117).
- `public/orcamento.js` — `orcEsc` (23).
- `tests/unit/esc-html.test.js` — o teste que afirma a equivalência sem verificá-la.

### `public/app.js:277-280` — o escapador completo

```js
function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
```

### `public/markdown.js:156` e `public/orcamento.js:23` — os dois incompletos

```js
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
```

```js
const orcEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
```

Note que `esc` faz `String(t)` e `orcEsc` faz `String(s ?? '')` — os dois também
divergem entre si no tratamento de `null`/`undefined`. Trate isso também.

### `tests/unit/esc-html.test.js:62-80` — o teste que não testa

```js
describe('os três escapadores do projeto continuam equivalentes', () => {
  // escHtml (public/app.js), esc (public/markdown.js) e orcEsc (public/orcamento.js)
  // escapam os mesmos caracteres. Se um divergir de novo, é por aqui que se descobre.
  const PERIGOSOS = '& < > " \'';

  test('markdown.js e orcamento.js escapam ao menos & < > e aspas duplas', () => {
    const esperado = ['&amp;', '&lt;', '&gt;', '&quot;'];
    for (const arquivo of ['markdown.js', 'orcamento.js']) {
      const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', arquivo), 'utf-8');
      for (const ent of esperado) {
        expect(`${arquivo}: ${ent} ${src.includes(ent)}`).toBe(`${arquivo}: ${ent} true`);
      }
    }
  });
```

A asserção é `src.includes('&quot;')` — "a string aparece no arquivo". Não
executa função nenhuma e não cobre `&#39;`.

**De onde este teste veio**: `plans/009-escapar-aspas-no-html-do-frontend.md:268-269`
(status DONE) pedia literalmente *"um teste que prove que os três escapadores
continuam equivalentes"*. O critério foi dado por cumprido por um `includes` de
substring. Vale saber disso ao reescrevê-lo: o requisito estava certo, a
implementação é que não o atendeu.

**Efeito colateral do formato atual**, que agrava: basta alguém escrever
`&quot;` num `@example` de JSDoc em `public/orcamento.js` para o teste virar
permanentemente vacuoso — passaria mesmo com a função inteira apagada.

O arquivo já sabe extrair e executar as funções: `escHtml` é extraída e chamada
de verdade no `describe` de cima (`:37-60`). Siga **esse** padrão, não o de baixo.

### `public/app.js:703-705` — favicon (C) e href (B), lado a lado

```js
        `<img src="https://www.google.com/s2/favicons?sz=16&domain=${escHtml(domain)}" alt="" onerror="this.style.display='none'">` +
        `<a href="${escHtml(site.url)}" target="_blank" rel="noopener">${escHtml(site.title || site.url)}</a>`;
      list.appendChild(item);
```

### `public/app.js:1134-1137` — o segundo sink de href (B)

```js
      item.className = 'site-item';
      const a = document.createElement('a');
      a.href = site.url;
      a.target = '_blank';
```

Aqui o valor vai para a **propriedade** `.href`, então `escHtml` nem se aplicaria
— é preciso validar o esquema.

### `public/markdown.js:113,117` — o exemplar a seguir

```js
    '\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)',              // 2,3 link
    '(https?:\\/\\/[^\\s<>\\]]+)'                                    // 7 URL solta
```

### Convenções do repositório a seguir

- **Comentários JSDoc em português** em toda função alterada. Ao mudar
  comportamento, atualize o comentário — é justamente o comentário desatualizado
  de `escHtml` que originou o item A.
- O frontend é **vanilla JS, sem build**. Nada de import/export de módulo ES;
  siga o estilo dos arquivos (funções e `const` no escopo do script).
- `public/app.js` usa `addEventListener` como padrão dominante para eventos.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 65 suítes, 995 testes, exit 0 |
| Testes (filtrado) | `npm test -- esc-html` | verde |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `public/app.js`
- `public/markdown.js`
- `public/orcamento.js`
- `tests/unit/esc-html.test.js`

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- **Os 30 `onclick=` inline de `public/index.html` e a adição de CSP.** São
  achado confirmado (SEC-01) e **não** foram selecionados para esta rodada.
  Convertê-los é trabalho M com verificação manual das 10 etapas; fazê-lo "de
  passagem" aqui inflaria o escopo e o risco. Não comece.
- `server.js` — inclusive `limparUrlFonte` (`:578`). A validação de esquema vai
  no **sink**, não no ingest: o sink protege também os `pesquisa.json` já
  gravados em disco, que um conserto no ingest não alcançaria.
- `renderMarkdown` e as regex de `public/markdown.js:113,117` — já estão certas,
  servem de modelo.
- Os ~32 sinks `innerHTML` de `public/app.js` e `public/orcamento.js`. Foram
  reauditados um a um depois do plano 009 e estão escapados ou com dado
  numérico/constante. Não re-audite.

## Git

- Branch: `advisor/028-tres-correcoes-frontend`
- **Três commits**, um por item (A, B, C), em português e no imperativo. São
  independentes; separá-los deixa o `git log` legível e permite reverter um sem
  os outros. Exemplo de estilo real: "Impede que conteúdo cortado vire o
  entregável".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1 (A): tornar o teste de equivalência honesto, e vê-lo falhar

Antes de corrigir o código, **conserte o teste** e confirme que ele passa a
falhar contra o estado atual. Esta ordem é obrigatória: um teste escrito depois
da correção não prova que detectaria a regressão.

Em `tests/unit/esc-html.test.js`, substitua o teste
`'markdown.js e orcamento.js escapam ao menos & < > e aspas duplas'` por um que
**extraia e execute** `esc` e `orcEsc`, do mesmo jeito que o `describe` de cima
já faz com `escHtml` (`:37-60`), e asserte que os três produzem **saída
idêntica** para a entrada `'& < > " \''`.

Cubra também a divergência de `null`/`undefined`: `esc` faz `String(t)` e
`orcEsc` faz `String(s ?? '')`.

**Verifique**: `npm test -- esc-html` → **falha**, apontando `&#39;` ausente em
`markdown.js` e em `orcamento.js`. Se passar, o teste ainda não está medindo o
que diz medir — não siga adiante.

### Passo 2 (A): igualar os três escapadores

- `public/markdown.js:156` — acrescente `.replace(/'/g, '&#39;')` e troque
  `String(t)` por `String(t ?? '')`.
- `public/orcamento.js:23` — acrescente `.replace(/'/g, '&#39;')`.

Atualize o JSDoc de `escHtml` (`public/app.js:270-271`) se a frase precisar: ela
afirma que os três são equivalentes, e a partir daqui isso passa a ser verdade —
acrescente que o teste `tests/unit/esc-html.test.js` é quem garante.

**Verifique**: `npm test -- esc-html` → verde. Depois desfaça temporariamente
uma das duas correções e confirme que volta a falhar; refaça.

**Commit A**.

### Passo 3 (B): restringir o esquema nos dois sinks de `href`

Acrescente em `public/app.js`, perto de `escHtml`, uma função com JSDoc em
português:

```js
/**
 * Devolve a URL apenas se ela usar esquema http/https; caso contrário, `#`.
 *
 * Existe porque `escHtml` não protege `href`: escapar aspas não impede um
 * `javascript:` de virar link clicável na mesma origem que guarda o cookie de
 * sessão. O renderizador de Markdown do projeto já faz essa restrição
 * (`public/markdown.js:113,117`); estes dois sinks tinham ficado de fora.
 * @param {*} u - URL vinda de uma fonte de pesquisa.
 * @returns {string} A URL, ou `'#'` se o esquema não for http/https.
 * @example
 * urlSegura('https://exemplo.com');  // => 'https://exemplo.com'
 * urlSegura('javascript:alert(1)');  // => '#'
 */
function urlSegura(u) {
  return /^https?:\/\//i.test(String(u ?? '')) ? String(u) : '#';
}
```

Aplique nos dois sinks:
- `public/app.js:704` — `href="${escHtml(urlSegura(site.url))}"` (mantenha o
  `escHtml`: o esquema e o escape resolvem problemas diferentes).
- `public/app.js:1136` — `a.href = urlSegura(site.url);`

**Verifique**: `npm test` → verde. E, manualmente:
`node -e "const f=(u)=>/^https?:\/\//i.test(String(u??''))?String(u):'#';console.log(f('https://x.com'),f('javascript:alert(1)'),f(null));"`
→ `https://x.com # #`.

**Commit B**.

### Passo 4 (C): parar de mandar os domínios pesquisados para o Google

Em `public/app.js:703`, remova a requisição a `google.com/s2/favicons`.

Substitua por um glifo neutro, servido pela própria origem — sem requisição
externa. O mais simples é remover o `<img>` e deixar o `<a>`; se quiser preservar
o alinhamento visual da lista, confira primeiro se `public/style.css` tem regra
dependendo do `<img>` (procure por `.site-item`) e, se tiver, use um elemento
inline com a mesma caixa.

Deixe um comentário dizendo **por que** saiu, para ninguém "consertar" de volta:

```js
      // Sem favicon de terceiro: a versão anterior buscava o ícone em
      // google.com/s2/favicons, uma requisição por fonte, o que mandava ao
      // Google a sequência de domínios pesquisados — ou seja, o tema do curso em
      // elaboração. Numa ferramenta local-first isso não se paga por um ícone de
      // 16px.
```

**Verifique**:
- `grep -c "s2/favicons" public/app.js` → `0`
- `grep -rn "https\?://" public/index.html public/style.css` → nenhuma
  requisição a terceiro (o `rel="noopener"` e os `href` de fontes não contam, são
  links que o usuário clica)
- `npm test` → verde

**Commit C**.

### Passo 5: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro.

## Plano de teste

Testes novos em `tests/unit/esc-html.test.js`, seguindo o padrão do `describe`
`'escHtml'` (`:37-60`) — extrair a função do arquivo-fonte e **executá-la**,
nunca asserir sobre o texto do arquivo:

1. (A) Os três escapadores produzem saída **idêntica** para `'& < > " \''`.
2. (A) Os três tratam `null` e `undefined` do mesmo jeito (string vazia).
3. (B) `urlSegura` devolve a URL para `http://` e `https://` (maiúsculas
   inclusive), e `'#'` para `javascript:`, `data:`, `vbscript:`, string vazia,
   `null` e uma URL relativa.
4. (C) `public/app.js` não contém mais `s2/favicons` — esta pode ser asserção de
   texto, porque o que se quer provar **é** a ausência da string.

Verificação: `npm test -- esc-html` → verde, com **pelo menos 4 testes a mais**.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0; total de testes ≥ 999
- [ ] `grep -c "&#39;" public/markdown.js public/orcamento.js public/app.js` → `1` em cada
- [ ] `grep -c "s2/favicons" public/app.js` → `0`
- [ ] `grep -c "urlSegura" public/app.js` → ≥ `3` (definição + dois sinks)
- [ ] `grep -c "src.includes" tests/unit/esc-html.test.js` → `0` (a asserção de texto saiu)
- [ ] `grep -c "onclick=" public/index.html` → ainda `30` (SEC-01 ficou fora de escopo e não foi tocado)
- [ ] `git log --oneline` mostra **três** commits, A, B e C
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- No Passo 1 o teste corrigido **passar** antes da correção do Passo 2. Significa
  que você não está executando as funções, só inspecionando o texto do arquivo —
  o mesmo defeito do teste original.
- Você se vir mexendo em `public/index.html` ou adicionando CSP. Isso é SEC-01,
  deliberadamente fora de escopo nesta rodada.
- Remover o `<img>` do favicon quebrar o layout da lista de fontes de um jeito
  que exija mudar `public/style.css` em mais de uma regra. Reporte em vez de
  redesenhar o painel.
- Algum dos ~32 sinks `innerHTML` passar a falhar em teste. Eles não deveriam ser
  afetados; se forem, algo maior mudou.
- O código em "Estado atual" não bater com os trechos citados.

## Notas de manutenção

- **O que vai interagir com isto**: o item A só se mantém porque o teste passou a
  executar as três funções. Se alguém "simplificar" esse teste de volta para uma
  checagem de texto, a divergência volta sem aviso — foi exatamente o que
  aconteceu entre o plano 009 e hoje.
- **O que o revisor deve olhar**: no Passo 3, se `escHtml` continua aplicado
  **junto** com `urlSegura` no sink de `:704`. Os dois resolvem problemas
  diferentes (esquema × fechamento de atributo) e remover um porque o outro está
  lá é o erro natural.
- **Deliberadamente adiado**: SEC-01 (CSP + os 30 `onclick` inline). Continua
  confirmado e não planejado — está registrado em `plans/README.md`, na seção
  desta rodada.
- **Nota para quem fizer SEC-01 depois**: o Passo 4 deste plano remove a única
  requisição a terceiro da interface. Com ele aplicado, a CSP pode nascer como
  `default-src 'self'` sem exceção de `img-src` — ficou mais barata de fazer.
