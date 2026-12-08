# Plan 029: A primeira tela mostra uma etapa só

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- public/index.html public/app.js public/style.css`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

Numa carga fria da interface — primeira visita, ou abertura de um projeto que só
tem a Etapa 0 — **duas seções renderizam ao mesmo tempo**: a Base Pedagógica
BNCC e o formulário de Configuração do Curso, empilhadas, enquanto a barra de
navegação indica que o usuário está na Etapa 0.

É a primeira coisa que qualquer usuário novo vê, e está assim desde o commit
inicial do projeto. Passou despercebido por três auditorias porque
`public/index.html` nunca tinha sido aberto em profundidade por nenhuma delas.

A causa é de uma linha: duas `<section>` nascem com a classe `active`, e nada no
carregamento corrige isso antes da pintura.

## Estado atual

### Arquivos envolvidos

- `public/index.html` — as nove seções de etapa e as pills de navegação.
- `public/app.js` — `goStep()` e os três pontos que saem da Etapa 0.
- `public/style.css` — as duas regras que controlam a visibilidade.

### `public/index.html` — nove seções, e **duas** nascem visíveis

```
43:  <button class="step-pill active" data-step="0">0 · Base Pedagógica</button>
44:  <button class="step-pill" data-step="1">1 · Configuração</button>
...
55:  <section class="step-section active" id="step0">
127:  <section class="step-section active" id="step1">   <-- o defeito
229:  <section class="step-section" id="step2">
266:  <section class="step-section" id="step25">
333:  <section class="step-section" id="step3">
360:  <section class="step-section" id="step4">
394:  <section class="step-section" id="step5">
504:  <section class="step-section" id="step6">
576:  <section class="step-section" id="step7">
```

Repare que **só a pill da Etapa 0 tem `active`** (`:43`) e as outras oito seções
não têm. A intenção do estado inicial é inequívoca: mostrar a Etapa 0 e mais
nada. O `active` da linha 127 é o único fora do padrão.

### `public/style.css:299-300` — o que `active` significa

```css
.step-section { display: none; }
.step-section.active { display: block; }
```

Duas seções com `active` = duas seções com `display: block`.

### `public/app.js:59-73` — `goStep` é o único lugar que limpa o `active`

```js
function goStep(n) {
  state.currentStep = n;
  document.querySelectorAll('.step-section').forEach(s => s.classList.remove('active'));
  document.getElementById(`step${n}`).classList.add('active');
  ...
}
```

### Por que nada corrige antes da pintura

Verificado:

- `public/index.html` tem **três** tags de script, todas externas e com `defer`
  (`:629-631`): `markdown.js`, `orcamento.js`, `app.js`. **Nenhum script inline.**
- `public/app.js` **não tem** `DOMContentLoaded`, nem função `init()`, nem
  chamada de `goStep` em nível superior.
- A única chamada automática de `goStep` é `public/app.js:1948`, dentro de
  `carregarProjeto`, e ainda assim condicionada:
  `if (maxStep > 0) setTimeout(() => goStep(maxStep), 800);`

Ou seja: com `maxStep === 0` (projeto novo ou só com a Etapa 0), `goStep` nunca
roda, e as duas seções ficam visíveis indefinidamente.

### Os três pontos que saem da Etapa 0 — e que já fazem a coisa certa

```
public/app.js:472  goStep(1);   // confirmar seleção BNCC
public/app.js:545  goStep(1);   // salvar seleção BNCC
public/app.js:553  goStep(1);   // botão "pular Etapa 0"
```

Os três chamam `goStep(1)`, que limpa o `active` de todas as seções e põe no
`step1`. Depois da correção eles continuam funcionando sem alteração — passam a
ser o **único** jeito de o `step1` aparecer, que é o desenho pretendido.

### Convenções do repositório a seguir

- Frontend **vanilla, sem build**. Nada de framework, nada de módulo ES.
- `public/app.js` usa `addEventListener` como padrão para eventos.
- **Comentário em português** quando a razão de uma linha não for óbvia.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 65 suítes, exit 0 |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |
| Contar seções visíveis | `grep -c 'class="step-section active"' public/index.html` | `1` depois da correção |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `public/index.html`
- `tests/unit/` — um arquivo de teste novo (ver Plano de teste)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `public/app.js` — **não** acrescente um `goStep(0)` de bootstrap no fim do
  arquivo. Ver "Decisão de desenho" abaixo.
- `public/style.css` — as duas regras estão certas.
- `goStep()` e os três `goStep(1)` de `:472`, `:545`, `:553`.
- A lógica de `carregarProjeto` e o `setTimeout` de `:1948`.
- Os 30 `onclick=` inline de `public/index.html`. São outro achado (SEC-01,
  confirmado e não planejado); não comece a convertê-los aqui.

### Decisão de desenho: remover o `active`, não acrescentar um bootstrap

Havia dois consertos possíveis. Escolhemos o primeiro, de propósito:

1. **Remover `active` de `index.html:127`** — o HTML passa a nascer no estado
   correto. Zero JavaScript novo, funciona antes de qualquer script rodar, e
   nenhum flash de conteúdo.
2. Chamar `goStep(0)` no fim de `app.js` — resolveria também, mas o HTML
   continuaria nascendo errado e a correção dependeria de o JS carregar. Com
   `defer`, as duas seções apareceriam brevemente antes de o script rodar.

Se você achar que a opção 2 é necessária por algum motivo que este plano não
previu, **pare e reporte** em vez de implementá-la.

## Git

- Branch: `advisor/029-primeira-tela`
- Commit **em português**, imperativo. Exemplo real do `git log`: "Corrige escopo
  da retomada, sessão perdida e parcial na pré-visualização".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: escrever o teste que falha hoje

Crie `tests/unit/estado-inicial-da-interface.test.js` e **confirme que falha**
antes de corrigir.

O projeto não tem jsdom, então o teste é estrutural — e aqui isso é legítimo,
porque o que se quer provar **é** uma propriedade estática do HTML: "exatamente
uma seção de etapa nasce visível". Siga o padrão de
`tests/unit/exemplos-controle-ui.test.js:1-43` (ler o arquivo, asserções sobre a
estrutura).

Casos:

1. `public/index.html` contém **exatamente uma** ocorrência de
   `class="step-section active"`, e ela é a do `id="step0"`.
2. Há tantas `<section class="step-section"` quanto pills `data-step` — a
   navegação e as seções não saem de sincronia. (Conte e compare; hoje são 9 e 9.)
3. A pill que nasce `active` é a mesma etapa da seção que nasce `active` (hoje,
   `0` nos dois casos). **Este é o teste que importa**: é a invariante de verdade,
   e ela não depende de o número 0 continuar sendo o início.

**Verifique**: `npm test -- estado-inicial` → o caso 1 e o caso 3 **falham**. Se
passarem, o teste não reproduz o defeito; corrija o teste, não a asserção.

### Passo 2: remover o `active` da Etapa 1

Em `public/index.html:127`, troque:

```html
  <section class="step-section active" id="step1">
```

por:

```html
  <section class="step-section" id="step1">
```

Nada mais. Não altere o conteúdo da seção.

**Verifique**:
- `grep -c 'class="step-section active"' public/index.html` → `1`
- `npm test -- estado-inicial` → verde

### Passo 3: conferir que a saída da Etapa 0 continua funcionando

Os três caminhos que levam à Etapa 1 (`public/app.js:472`, `:545`, `:553`)
chamam `goStep(1)`, que adiciona o `active`. Confirme por leitura que nenhum
deles **dependia** de o `step1` já estar visível — por exemplo, lendo altura,
posição ou estilo computado de um elemento dentro do `step1` antes de chamar
`goStep`.

```
sed -n '465,480p;540,560p' public/app.js
```

**Esperado**: os três fazem só `showBnccSection(null)` / `markDone(0)` /
`goStep(1)` (ou um subconjunto). Se algum ler geometria de elemento do `step1`
antes do `goStep`, é condição de PARADA.

### Passo 4: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro.

## Plano de teste

O arquivo novo `tests/unit/estado-inicial-da-interface.test.js`, com os três
casos do Passo 1.

Padrão estrutural a seguir: `tests/unit/exemplos-controle-ui.test.js` — mesmo
estilo de leitura do arquivo e de asserção, mesmo cabeçalho `@module`.

**Limite declarado, escreva no comentário do arquivo**: este teste prova o
estado **inicial** do HTML, não o comportamento de `goStep` em tempo de
execução. O projeto não tem ferramenta de DOM, então a transição entre etapas
continua sem cobertura automatizada. Dizer isso explicitamente vale mais do que
deixar a impressão de que a navegação está coberta.

Verificação: `npm test` → 65 suítes verdes + a nova, com 3 testes a mais.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0; total de testes ≥ 998
- [ ] `grep -c 'class="step-section active"' public/index.html` → `1`
- [ ] `grep -n 'class="step-section active"' public/index.html` → a linha é a do `id="step0"`
- [ ] `grep -c 'onclick=' public/index.html` → ainda `30` (SEC-01 fora de escopo, intocado)
- [ ] `git diff --stat` mostra `public/index.html` com **1 linha** alterada, mais o arquivo de teste novo
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- No Passo 1 os testes **passarem** antes da correção.
- No Passo 3, algum dos três caminhos de saída da Etapa 0 ler geometria ou
  estilo computado de um elemento do `step1` antes de chamar `goStep(1)`.
- Você se vir acrescentando `goStep(0)`, `DOMContentLoaded` ou qualquer
  bootstrap a `public/app.js`. Ver "Decisão de desenho".
- Você se vir mexendo nos 30 `onclick=` inline.
- O número de seções e o número de pills não baterem (hoje são 9 e 9). Isso
  indicaria um problema maior que este plano; reporte os dois números.
- O código em "Estado atual" não bater com os trechos citados.

## Notas de manutenção

- **O que vai interagir com isto**: acrescentar uma etapa nova ao pipeline. A
  seção nova entra **sem** `active`, e a pill correspondente também — o teste do
  Passo 1, caso 2, é o que garante que as duas listas não saiam de sincronia.
- **O que o revisor deve olhar**: que o diff de `public/index.html` tenha
  exatamente uma linha. Qualquer coisa além disso é escopo que vazou.
- **Limite conhecido, deliberado**: a navegação em tempo de execução continua sem
  teste. Cobri-la exigiria jsdom ou uma ferramenta de DOM, que o projeto não tem
  e cuja adição é decisão do dono (dependência nova precisa de aprovação
  explícita, por `CLAUDE.md`).
- **Nota para quem fizer SEC-01 depois**: este plano não mexe nos `onclick`
  inline de propósito, para que o diff fique trivial de revisar. Os dois
  trabalhos tocam o mesmo arquivo; faça este primeiro.
