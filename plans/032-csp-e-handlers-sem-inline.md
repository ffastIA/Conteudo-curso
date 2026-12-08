# Plan 032: Ligar a CSP e tirar os 30 handlers inline que a impediriam

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- public/index.html public/app.js server.js`

## Status

- **Prioridade**: P2
- **Esforço**: M
- **Risco**: MED
- **Depende de**: nenhum (mas veja "Conflito com o plano 029")
- **Categoria**: security
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

`public/index.html` não tem CSP e `server.js:881` serve `public/` com
`express.static` sem header de resposta nenhum. A página renderiza texto vindo
do modelo e da web por ~32 sinks `innerHTML`; o plano 009 fechou os dois buracos
conhecidos de escape, mas **não há segunda linha de defesa** para o próximo.
Quem executar script nessa origem herda a sessão e todas as rotas `/api/*`.

Numa ferramenta local mono-usuária, CSP é defesa em profundidade, não barreira
primária — por isso este plano é P2 e não P1. O ganho real é `script-src 'self'`:
nenhum script inline executa, inclusive os criados via `innerHTML`.

E é justamente isso que obriga a tirar os 30 `onclick=` antes: com eles, a CSP
exigiria `script-src 'unsafe-inline'` e não valeria nada.

## Estado atual

### Os 30 handlers são regulares — 7 funções, todas com argumento literal

```
exportDocx('...')         8×   linhas 221, 258, 352, 386, 492, 597, 622
abrirImportar('...')      9×   linhas 222, 259, 353, 387, 493, 529, 598, 623
copyResult('result...')   8×   linhas 257, 351, 385, 491, 527, 563, 596, 621
goStep(N)                 4×   linhas 260, 354, 388, 494
retomarGeracao()          1×   linha 462
gerarNovaRevisao()        1×   linha 564
fecharModalImportar()     1×   linha 644
```

Nenhum argumento é interpolado. Isso torna a conversão mecânica.

### O único handler inline gerado por JavaScript

`public/app.js:703` — o `<img>` do favicon traz
`onerror="this.style.display='none'"` dentro de uma string de `innerHTML`.
Com `script-src 'self'` esse handler **deixa de executar**, e um favicon que
falhe passaria a mostrar o ícone de imagem quebrada em vez de sumir.

É o único: `grep -nE "\son(click|error|load|change|input|submit)=" public/*.js`
não retorna mais nada (as duas outras ocorrências em `app.js:268,275` são texto
de JSDoc).

### O que a CSP NÃO pode apertar

- **`style-src` precisa de `'unsafe-inline'`.** `public/index.html` tem **125**
  atributos `style="`. Convertê-los está fora de qualquer proporção com o ganho,
  e exfiltração por CSS é risco muito mais estreito que script.
  Não há `<style>` no HTML (`grep -c "<style"` → 0).
  As 92 ocorrências de `.style.` em `app.js` são CSSOM
  (`el.style.display = ...`), que a CSP **não** governa — só o atributo `style`
  do markup e os elementos `<style>`.
- **`img-src` precisa liberar `https://www.google.com`** enquanto o favicon
  existir. O **plano 028** remove esse favicon; depois dele a exceção pode cair.

Não há `eval` nem `new Function` em `public/*.js` (verificado), então
`'unsafe-eval'` não é necessário.

### Conflito com o plano 029

O plano **029** (TODO, P1) altera **uma linha** de `public/index.html` — remove
o `active` da Etapa 1. Executar 032 antes torna o diff do 029 mais difícil de
revisar. **Execute 029 primeiro** se os dois ainda estiverem pendentes.

### Convenções do repositório

- Frontend vanilla, sem build. Nada de módulo ES.
- `public/app.js` usa `addEventListener` como padrão dominante.
- `server.js` não usa `console.*` — use `logger`.
- JSDoc em português em toda função nova.

## Comandos

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 65 suítes, exit 0 |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Docs | `npm run docs` | exit 0 |
| Sem inline | `grep -c "onclick=" public/index.html` | `0` |

## Escopo

**Em escopo**: `public/index.html`, `public/app.js`, `server.js`,
`tests/unit/` (arquivo de teste novo).

**Fora de escopo**:
- Remover o favicon do Google — é o **plano 028**, item C. Aqui ele só ganha a
  exceção de `img-src` e um listener no lugar do `onerror`.
- Converter os 125 atributos `style=` inline.
- O `active` duplicado da Etapa 1 — é o **plano 029**.
- Qualquer mudança de comportamento dos 7 handlers. A conversão é mecânica.

## Git

- Branch: `advisor/032-csp`
- **Dois commits**: (A) handlers inline → delegação; (B) headers de resposta.
- Commit em português, imperativo.

## Passos

### Passo 1 (A): delegação por `data-acao`

Em `public/index.html`, troque cada `onclick="fn(arg)"` por
`data-acao="fn" data-arg="arg"` (sem `data-arg` quando a função não recebe
argumento). Preserve todo o resto do elemento — inclusive os emojis dos rótulos,
que estão nas linhas de `copyResult`.

Em `public/app.js`, perto do fim (depois de as 7 funções estarem definidas),
acrescente o despachante:

```js
/**
 * Mapa de ações disparáveis por `data-acao` no HTML, e o ouvinte delegado que as
 * executa.
 *
 * Substitui os 30 atributos `onclick=` inline, que obrigariam a CSP a liberar
 * `script-src 'unsafe-inline'` — o que anularia a própria CSP. O argumento vem de
 * `data-arg`; `goStep` converte para número porque as pills comparam com `===`.
 */
const ACOES = {
  exportDocx, abrirImportar, copyResult, retomarGeracao,
  gerarNovaRevisao, fecharModalImportar,
  goStep: (arg) => goStep(Number(arg))
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-acao]');
  if (!el) return;
  const acao = ACOES[el.dataset.acao];
  if (acao) acao(el.dataset.arg);
});
```

**O detalhe que não pode passar**: `goStep` compara
`step === n` com `step = +pill.dataset.step` (número). Passar a string `'25'`
quebraria o realce das pills em silêncio. Por isso a entrada do mapa converte.

Em `public/app.js:703`, troque o `onerror` inline por um listener logo após o
`innerHTML`:

```js
      list.appendChild(item);
      // Era `onerror=` inline: com a CSP nenhum handler inline executa, nem os
      // criados por innerHTML.
      item.querySelector('img')?.addEventListener('error', function () { this.style.display = 'none'; });
```

**Verifique**:
- `grep -c "onclick=" public/index.html` → `0`
- `grep -c 'data-acao=' public/index.html` → `30`
- `grep -c "onerror=" public/app.js` → `2` (só as duas linhas de JSDoc)
- `npm test` → verde

### Passo 2 (B): headers de resposta

Em `server.js`, antes do `express.static` da linha 881, acrescente um middleware
com JSDoc em português. Política alvo:

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https://www.google.com;
connect-src 'self';
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none'
```

Acrescente junto `X-Content-Type-Options: nosniff` e
`Referrer-Policy: no-referrer`.

Comente **por que** `style-src` traz `'unsafe-inline'` (os 125 atributos) e por
que `img-src` abre o Google (o favicon, que o plano 028 remove) — senão a
próxima pessoa aperta sem saber o que quebra.

`frame-ancestors` só funciona por header, não por `<meta>` — é um dos motivos de
a política ir no servidor e não no HTML.

**Verifique**: `npm test` → verde.

### Passo 3: teste-guarda

Crie `tests/unit/csp-e-handlers.test.js` com:

1. `public/index.html` não contém `onclick=` (nem `on\w+=` em geral, exceto nada).
2. Todo `data-acao` do HTML existe como chave no mapa `ACOES` de `app.js`.
   **Este é o teste que importa**: um `data-acao` com nome errado vira botão
   morto e silencioso, que é exatamente o risco desta conversão.
3. O middleware do `server.js` emite `Content-Security-Policy` com
   `script-src 'self'` e **sem** `'unsafe-inline'` em `script-src`.

O caso 3 é melhor feito com supertest contra uma rota real (`GET /`), não por
leitura de fonte — veja `tests/integration/fronteira-local.test.js` para o
padrão de asserção sobre headers.

**Verifique**: `npm test` → verde, com 3 testes a mais.

### Passo 4: fechar

```
npm run lint:docs && npm run docs && npm test
```

## Plano de teste

Os três casos do Passo 3. O caso 2 é a rede contra o risco real desta mudança
(botão que deixa de funcionar sem erro visível) e deve ser verificado contra a
falha: troque um `data-acao` para um nome inexistente e confirme que o teste
fica vermelho.

**Limite declarado**: sem ferramenta de DOM, nenhum teste prova que um clique
real dispara a ação. O caso 2 prova que o nome existe no mapa — não que o
elemento é clicável. Escreva isso no comentário do arquivo.

## Critérios de pronto

- [ ] `npm run lint:docs`, `npm run docs`, `npm test` → todos exit 0
- [ ] `grep -c "onclick=" public/index.html` → `0`
- [ ] `grep -c "data-acao=" public/index.html` → `30`
- [ ] `curl -sI localhost:3000/ | grep -i content-security-policy` → presente
      (ou o teste equivalente com supertest)
- [ ] `script-src` da política **não** contém `'unsafe-inline'`
- [ ] `git status` limpo fora do escopo
- [ ] Linha atualizada em `plans/README.md`

## Condições de PARADA

- O número de `data-acao` não bater com 30.
- Algum `onclick` ter argumento interpolado (não deveria; se tiver, a conversão
  mecânica não serve — reporte).
- A CSP quebrar algum teste de integração existente.
- Você se vir removendo o favicon (plano 028) ou mexendo no `active` da Etapa 1
  (plano 029).

## Notas de manutenção

- **Botão novo**: use `data-acao`/`data-arg` e registre a função em `ACOES`. O
  teste do Passo 3, caso 2, falha se esquecerem do registro.
- **Depois do plano 028**: a exceção `https://www.google.com` em `img-src` pode
  cair, e a política fica `img-src 'self' data:`.
- **O que fica por fazer**: `style-src 'unsafe-inline'` é concessão consciente.
  Apertar exigiria converter 125 atributos `style=`, o que não se paga hoje.
