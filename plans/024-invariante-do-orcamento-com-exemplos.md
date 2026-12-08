# Plan 024: A invariante do orçamento volta a ser verdadeira e passa a ser provada de verdade

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- server.js conteudo-secoes.js tests/unit/orcamento-de-saida.test.js tests/integration/orcamento-no-servidor.test.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: bug + tests
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

O projeto passou cinco commits construindo uma garantia: *nenhuma combinação de
`.env` produz um pedido à OpenAI que não caiba no teto do modelo*. A garantia é
descrita como **estrutural** — um `Math.min` que torna a violação impossível, em
vez de uma asserção que a detecta depois do fato.

Hoje ela é falsa, e o teste que diz prová-la não a prova.

**Falsa**: `metaPorObjetivo` aplica `Math.max(metaMin, Math.min(maxPorObjetivo, …))`
— o piso vence o teto. Isso é deliberado e tem teste próprio, e era inofensivo
quando o teto era `PALAVRAS_MAX_POR_OBJETIVO`, uma escolha editorial. Desde
`b5091ff` o teto que chega ali também carrega um **limite físico**
(`palavrasQueCabem() − reserva de exemplos`), e deixar um piso editorial vencer
um limite físico produz truncamento. Com `PALAVRAS_POR_EXEMPLO > 2103` e 3
exemplos por seção, o pedido vira 800 palavras de prosa + 7.500 de artefato ≈
18.675 tokens contra um teto de 16.000. O `.env.example` marca
`PALAVRAS_POR_EXEMPLO` como **número não medido, à espera de calibração** — ou
seja, convida explicitamente o usuário a mexer justamente nele.

**Não provada**: o teste chamado "nenhum valor de ambiente produz pedido acima do
teto" reimplementa a função dentro do próprio arquivo de teste, como uma lambda
de uma linha, e essa lambda omite os dois termos que quebram a invariante. O
teste passaria intacto se `metaMaxPorObjetivo` fosse apagada do `server.js`.

Depois deste plano: o piso nunca vence o limite físico, o aviso diz a verdade
sobre o valor aplicado, e a invariante é verificada executando a função real,
varrendo também a dimensão de exemplos.

## Estado atual

### Arquivos envolvidos

- `server.js` — `metaMaxPorObjetivo()` (linha 450), `palavrasPorExemplo()`
  (466), e o ponto onde a meta é montada para a Etapa 5 (4782–4788).
- `conteudo-secoes.js` — módulo **puro** (sem `require`, sem `process.env`):
  `metaPorObjetivo()` (384), `palavrasQueCabem()` (434), `orcamentoDeSaida()` (415).
- `tests/integration/orcamento-no-servidor.test.js` — onde está o teste falso.
- `tests/unit/orcamento-de-saida.test.js` — o teste de propriedade a estender.

### `server.js:450-462` — o clamp, hoje sem piso inferior

```js
function metaMaxPorObjetivo(exemplosPorSecao = 0) {
  const pedido = Number(process.env.PALAVRAS_MAX_POR_OBJETIVO) || conteudoSecoes.PALAVRAS_MAX_POR_OBJETIVO;
  const reserva = Math.max(0, Math.round(Number(exemplosPorSecao) || 0)) * palavrasPorExemplo();
  const cabe = conteudoSecoes.palavrasQueCabem(ORCAMENTO.teto, ORCAMENTO) - reserva;
  if (pedido > cabe) {
    logger.warn(`[conteudo] PALAVRAS_MAX_POR_OBJETIVO=${pedido} não cabe no teto de saída ` +
      `(${ORCAMENTO.teto} tokens${reserva ? `, ${reserva} palavras reservadas para exemplos` : ''}); usando ${cabe}.`);
    return cabe;
  }
  return pedido;
}
```

`cabe` pode ser negativo, e o aviso anuncia `usando ${cabe}` — um valor que o
chamador em seguida descarta.

### `conteudo-secoes.js:384-396` — o piso que vence o teto (comportamento deliberado, NÃO mexa aqui)

```js
function metaPorObjetivo({
  nivel,
  maxPorObjetivo = PALAVRAS_MAX_POR_OBJETIVO,
  metaMin = META_PALAVRAS_MIN,
  fatoresNivel = FATORES_NIVEL
} = {}) {
  const n = norm(nivel);
  const f = { ...FATORES_NIVEL, ...fatoresNivel };
  const fator = n.startsWith('basic') || n.startsWith('inic') ? f.basico
    : n.startsWith('avanc') ? f.avancado
      : f.padrao;
  return Math.max(metaMin, Math.min(maxPorObjetivo, Math.round(maxPorObjetivo * fator)));
}
```

Este `Math.max` é intencional e tem teste dedicado — `tests/unit/orcamento-de-saida.test.js:147`,
"o piso é configurável e vence o teto quando conflitam". **Não altere esta
função nem aquele teste.** A correção é no chamador, que é quem sabe que o teto
agora é físico.

### `server.js:4782-4788` — o chamador, onde a correção entra

```js
    const exemplos = exemplosDaConfig(sess);
    const metaPalavrasObjetivo = conteudoSecoes.metaPorObjetivo({
      nivel,
      maxPorObjetivo: metaMaxPorObjetivo(exemplos.quantidade),
      metaMin: Number(process.env.META_PALAVRAS_MIN) || conteudoSecoes.META_PALAVRAS_MIN,
      fatoresNivel: fatoresNivelDoAmbiente()
    });
```

### `server.js:4514` — onde o termo de exemplos entra no orçamento da chamada

```js
      const maxTokensSecao = conteudoSecoes.orcamentoDeSaida(s.meta + (s.exemplos || 0) * palavrasPorExemplo(), ORCAMENTO);
```

Esta é a fórmula real cuja invariante precisa ser provada:
`orcamentoDeSaida(meta + exemplos × PALAVRAS_POR_EXEMPLO) ≤ MAX_TOKENS_AULA`.

### `tests/integration/orcamento-no-servidor.test.js:37-44` — o teste falso

```js
  test('nenhum valor de ambiente produz pedido acima do teto', () => {
    // Propriedade: para qualquer PALAVRAS_MAX_POR_OBJETIVO, o efetivo cabe.
    const efetivo = (pedido) => Math.min(pedido, conteudoSecoes.palavrasQueCabem());
    for (const pedido of [800, 6000, 7111, 7112, 20000, 999999]) {
      expect(conteudoSecoes.orcamentoDeSaida(efetivo(pedido)))
        .toBeLessThanOrEqual(conteudoSecoes.TETO_SAIDA_PADRAO);
    }
  });
```

`efetivo` é uma reimplementação da função sob teste, escrita no arquivo de
teste, sem a reserva de exemplos e sem o piso. Nada aqui toca o `server.js`.

### `tests/unit/orcamento-de-saida.test.js:71-93` — o teste de propriedade, sem a dimensão de exemplos

```js
  test('para toda combinação de teto, nível e tipo de seção', () => {
    const tetos = [800, 1200, 3000, 6000, c.palavrasQueCabem()];
    const niveis = ['basico', 'iniciante', 'intermediario', 'avancado', 'avançado', undefined];
    const quantidades = [1, 2, 3, 5, 8, 12];
    // … varre tetos × níveis × nº de seções; exemplos nunca entram na conta
```

### Convenções do repositório a seguir

- **Comentários JSDoc em português** em toda função ou constante exportada nova
  ou alterada: descrição (o quê e por quê), `@param`, `@returns`, `@example`
  quando ajudar. Ao mudar assinatura ou comportamento, atualize o comentário.
  Exemplar: o bloco sobre `metaMaxPorObjetivo` em `server.js:434-449`.
- **`conteudo-secoes.js` é um módulo puro** — zero `require`, zero
  `process.env`. Há um teste que falha se isso for violado
  (`tests/unit/orcamento-de-saida.test.js:197`, "o módulo continua puro"). Toda
  leitura de ambiente fica no `server.js`.
- **`server.js` não usa `console.*`** — use `logger.warn` / `logger.info`.
- Testes exportam internos do `server.js` via `module.exports.<nome> = <nome>`
  no fim do arquivo (linhas 6731–6776). É assim que o executor dá acesso às
  funções ao teste, e já há dezenas de precedentes.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes (tudo) | `npm test` | 65 suítes, 995 testes, exit 0 |
| Testes (filtrado) | `npm test -- orcamento` | suítes de orçamento verdes |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `server.js`
- `orcamento-etapa5.js` (criar — ver Passo 3)
- `tests/integration/orcamento-no-servidor.test.js`
- `tests/unit/orcamento-de-saida.test.js`

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `conteudo-secoes.js` — a função `metaPorObjetivo` está correta. Seu
  `Math.max(metaMin, …)` é decisão de produto com teste dedicado. Mexer nela
  quebra `tests/unit/orcamento-de-saida.test.js:147` e muda o comportamento de
  todo projeto que configurou `META_PALAVRAS_MIN`.
- `tests/unit/orcamento-de-saida.test.js:147` ("o piso é configurável e vence o
  teto quando conflitam") — este teste continua válido e deve continuar passando.
- Os valores padrão `PALAVRAS_MAX_POR_OBJETIVO = 6000`, `META_PALAVRAS_MIN = 800`
  e `PALAVRAS_POR_EXEMPLO = 400`. Este plano conserta o comportamento nos
  extremos, não recalibra o produto.
- `.env.example` e `PROJECT.md` — nenhuma variável nova é criada aqui.

## Git

- Branch: `advisor/024-invariante-do-orcamento`
- Commit **em português**, no estilo do repositório (imperativo, sem prefixo
  convencional). Exemplos reais do `git log`: "Deriva o orçamento de saída da
  meta declarada no pedido", "Tira do hardcode o teto de objetivos por aula e
  conserta sua falha".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: impedir que o clamp devolva valor negativo e fazer o aviso dizer a verdade

Em `server.js`, dentro de `metaMaxPorObjetivo`, aplique um piso de zero a `cabe`
antes de comparar e de avisar. Forma alvo:

```js
  const cabe = Math.max(0, conteudoSecoes.palavrasQueCabem(ORCAMENTO.teto, ORCAMENTO) - reserva);
```

Mantenha o resto da função como está. O aviso continua nomeando `pedido` e
`cabe` — há um teste estrutural que exige `${pedido}` e `${cabe}` no corpo
(`tests/integration/orcamento-no-servidor.test.js:24-34`); não remova essas
interpolações.

**Verifique**: `npm test -- orcamento-no-servidor` → verde.

### Passo 2: impedir que o piso editorial vença o limite físico

Em `server.js`, no bloco de 4782–4788, o `metaMin` passado a `metaPorObjetivo`
passa a ser limitado pelo teto efetivo, e a redução é avisada. Forma alvo:

```js
    const exemplos = exemplosDaConfig(sess);
    const maxPorObjetivo = metaMaxPorObjetivo(exemplos.quantidade);
    // O piso de `metaPorObjetivo` vence o teto por desenho — é escolha de
    // produto quando o teto é editorial (`PALAVRAS_MAX_POR_OBJETIVO`). Mas o
    // teto que chega aqui também carrega um limite FÍSICO (o que cabe no
    // orçamento depois de reservados os exemplos), e deixar o piso vencer esse
    // produziria um pedido maior que o teto do modelo — truncamento.
    const pisoPedido = Number(process.env.META_PALAVRAS_MIN) || conteudoSecoes.META_PALAVRAS_MIN;
    const metaMin = Math.min(pisoPedido, maxPorObjetivo);
    if (metaMin < pisoPedido) {
      logger.warn(`[conteudo] META_PALAVRAS_MIN=${pisoPedido} não cabe junto com ` +
        `${exemplos.quantidade} exemplo(s) por seção; usando ${metaMin}.`);
    }
    const metaPalavrasObjetivo = conteudoSecoes.metaPorObjetivo({
      nivel,
      maxPorObjetivo,
      metaMin,
      fatoresNivel: fatoresNivelDoAmbiente()
    });
```

Atualize o comentário que hoje está acima desse bloco (4778–4781) para
mencionar que o piso também é limitado — ele hoje só fala do `Math.min` do teto.

**Verifique**: `npm test` → verde (995 testes; nenhum a mais ainda).

### Passo 3: extrair a cadeia de orçamento para um módulo próprio

> **Este passo foi acrescentado em 2026-12-08**, pela auditoria de arquitetura.
> A versão anterior apenas exportava três funções do `server.js`
> (`module.exports.metaMaxPorObjetivo = ...`). A extração dá o mesmo resultado
> para o teste e tira ~110 linhas do `server.js`, que tem 6.775.

O problema que torna este plano necessário é, na raiz, de lugar: a garantia
central da Etapa 5 mora em funções que nenhum teste consegue importar, porque
`require('../../server')` levanta o Express inteiro. Foi isso que produziu a
lambda reimplementada no arquivo de teste.

Crie `orcamento-etapa5.js` na raiz, ao lado de `conteudo-secoes.js`, e mova para
lá o bloco coeso de `server.js:397-506`:

| Símbolo | Linha hoje |
|---|---|
| `MAX_TOKENS_AULA` | 397 |
| `ORCAMENTO` (com o getter `teto`) | 400–404 |
| `fatoresNivelDoAmbiente()` | 411 |
| `maxObjetivosPorAula()` | 430 |
| `metaMaxPorObjetivo()` | 450 |
| `palavrasPorExemplo()` | 466 |
| `exemplosDaConfig(sess)` | 481 |

As dependências do bloco são apenas `process.env`, `conteudoSecoes` e `logger` —
nada de `req`, `res`, SSE, disco ou OpenAI. `exemplosDaConfig` recebe `sess` por
parâmetro e lê dois campos; continua assim.

O arquivo novo começa com um bloco `@module` em português descrevendo o papel
(convenção do projeto para arquivo novo): *a camada que lê o ambiente e a
combina com o módulo puro `conteudo-secoes.js`, produzindo os números que a
Etapa 5 usa.*

**`logger`**: veja de onde `server.js` o obtém e importe do mesmo lugar. Se isso
criar ciclo de require, passe o logger por parâmetro ou use injeção simples —
**não** duplique a configuração do logger.

#### Pontos de chamada a atualizar

Mais numerosos do que a auditoria estimou — confira você mesmo com:

```
grep -n "metaMaxPorObjetivo(\|palavrasPorExemplo()\|exemplosDaConfig(\|maxObjetivosPorAula()\|fatoresNivelDoAmbiente()\|ORCAMENTO\|MAX_TOKENS_AULA" server.js
```

Hoje retorna, além das definições: `:3512`, `:4347`, `:4438`, `:4514`, `:4561`,
`:4611`, `:4612`, `:4782`, `:4785`, `:4787`, `:5988`, `:6020`. Note que
`MAX_TOKENS_AULA` e `ORCAMENTO` são usados bem longe do bloco (inclusive em
`:6020`), então os dois precisam ser importados de volta ao `server.js`.

#### O risco específico deste passo

`MAX_TOKENS_AULA` lê `process.env` **no tempo de carga do módulo**, e
`ORCAMENTO.teto` é um getter que o referencia. `tests/setup-env.js` define
variáveis **antes** do `require`. O módulo novo precisa manter exatamente esse
contrato: se você transformar a constante em função, ou mover a leitura para
dentro de um `require` tardio, testes que dependem da ordem vão mudar de
comportamento de um jeito difícil de diagnosticar.

**Verifique**:
- `npm test` → **verde, com o mesmo número de testes de antes** (995). Esta é a
  verificação que importa: a extração é mecânica e não deve mudar
  comportamento nenhum.
- `npm run lint:docs` → exit 0 (o arquivo novo precisa do `@module` e do JSDoc
  em português de cada função exportada)
- `grep -c "function metaMaxPorObjetivo" server.js` → `0`
- `node -e "const o=require('./orcamento-etapa5');console.log(typeof o.metaMaxPorObjetivo, typeof o.ORCAMENTO.teto);"` → `function number`

**Se a extração mostrar-se mais invasiva do que o descrito** — por exemplo, se
`logger` criar ciclo de require que exija reestruturar outra coisa — **pare e
reporte**. A alternativa de recuo é a versão original deste passo: exportar as
três funções do `server.js` com `module.exports.<nome> = <nome>`, no padrão das
~45 exportações de teste que já existem em `server.js:6731-6776`. O plano
continua válido com ela; só não ganha as 110 linhas.

### Passo 4: substituir o teste falso por um que executa a função real

Em `tests/integration/orcamento-no-servidor.test.js`, **substitua** o teste
`'nenhum valor de ambiente produz pedido acima do teto'` (linhas 37–44) por um
que importe o `server.js` e chame `metaMaxPorObjetivo` de verdade, varrendo
`PALAVRAS_MAX_POR_OBJETIVO` × `PALAVRAS_POR_EXEMPLO` × quantidade de exemplos.

Pontos obrigatórios:

- O arquivo já faz `jest.mock('openai')` no topo — mantenha. Importe o app com
  `const server = require('../../server');` e use `server.metaMaxPorObjetivo`.
- As funções leem `process.env` **a cada chamada** (não há cache), então basta
  atribuir e restaurar as variáveis dentro do teste. Restaure no `finally` ou
  num `afterEach`, para não vazar para as outras suítes do arquivo.
- A asserção é sobre a fórmula real do `server.js:4514`:
  `orcamentoDeSaida(meta + exemplos × palavrasPorExemplo()) ≤ MAX_TOKENS_AULA`,
  onde `meta` vem de `metaPorObjetivo({ maxPorObjetivo: metaMaxPorObjetivo(n), metaMin, … })`
  com o `metaMin` já limitado como no Passo 2.
- Varra pelo menos: `PALAVRAS_MAX_POR_OBJETIVO` em `[800, 6000, 20000, 999999]`,
  `PALAVRAS_POR_EXEMPLO` em `[400, 2000, 2500, 5000]`, exemplos em `[0, 1, 2, 3]`,
  níveis em `['basico', 'intermediario', 'avancado']`.

**Verificação contra o bug revertido** (obrigatória, é regra desta base de
código): antes de considerar o teste pronto, desfaça temporariamente o Passo 2
e confirme que o teste **falha** com `PALAVRAS_POR_EXEMPLO=2500` e 3 exemplos.
Depois refaça o Passo 2 e confirme que passa. Um teste que passa nos dois casos
não está testando nada.

**Verifique**: `npm test -- orcamento-no-servidor` → verde, com o teste novo
aparecendo na lista.

### Passo 5: estender o teste de propriedade com a dimensão de exemplos

Em `tests/unit/orcamento-de-saida.test.js`, dentro do `describe` "A INVARIANTE",
acrescente um teste **novo** (não altere o existente) que varre a quantidade de
exemplos. Como o módulo é puro e não lê ambiente, passe `PALAVRAS_POR_EXEMPLO`
explicitamente como valor local do teste:

```js
  test('a invariante vale com artefatos de exemplo na conta', () => {
    const porExemplo = [400, 1000, 2000];
    const exemplos = [0, 1, 2, 3];
    // meta + exemplos × porExemplo nunca estoura o teto, dado que a meta
    // efetiva já foi limitada pelo que sobra.
    for (const p of porExemplo) {
      for (const n of exemplos) {
        const teto = Math.max(0, c.palavrasQueCabem() - n * p);
        const meta = c.metaPorObjetivo({ maxPorObjetivo: teto, metaMin: Math.min(c.META_PALAVRAS_MIN, teto) });
        expect(c.orcamentoDeSaida(meta + n * p)).toBeLessThanOrEqual(c.TETO_SAIDA_PADRAO);
      }
    }
  });
```

Acrescente acima dele um comentário explicando que esta é a versão da invariante
depois de `b5091ff`, em que o pedido de uma seção tem dois termos, e que o
`Math.min` no `metaMin` é o que impede o piso de vencer o limite físico.

**Verifique**: `npm test -- orcamento-de-saida` → verde, incluindo o teste novo.

### Passo 6: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro. Se `docs/tutoriais/catalogo-de-prompts.md`
mudou, inclua-o no commit.

## Plano de teste

Testes novos, em dois arquivos:

**`tests/integration/orcamento-no-servidor.test.js`** (substitui o teste falso):
1. A invariante com a função real, varrendo teto × palavras-por-exemplo ×
   quantidade × nível (Passo 4).
2. Um caso nomeado, legível, para o cenário que hoje quebra:
   `PALAVRAS_POR_EXEMPLO=2500` com 3 exemplos — o pedido cabe, e a meta de prosa
   resultante é menor que `META_PALAVRAS_MIN`, com aviso emitido.
3. `metaMaxPorObjetivo` nunca devolve valor negativo, para qualquer combinação.

**`tests/unit/orcamento-de-saida.test.js`**:
4. A invariante com a dimensão de exemplos, no módulo puro (Passo 5).

Padrão estrutural a seguir: o `describe` "A INVARIANTE" já existente em
`tests/unit/orcamento-de-saida.test.js:64` — mesmo estilo de laço aninhado, com
comentário explicando o que a propriedade protege.

Verificação: `npm test` → 65 suítes verdes, com **pelo menos 4 testes a mais**
que os 995 atuais.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0; total de testes ≥ 999
- [ ] `grep -n "const efetivo = (pedido)" tests/integration/orcamento-no-servidor.test.js` não retorna nada
- [ ] `orcamento-etapa5.js` existe, começa com um bloco `@module` em português, e `grep -c "function metaMaxPorObjetivo" server.js` → `0`
- [ ] `node -e "const o=require('./orcamento-etapa5');console.log(typeof o.metaMaxPorObjetivo)"` → `function`
- [ ] Logo após o Passo 3, antes dos passos de teste, `npm test` passa com **exatamente 995 testes** (a extração não muda comportamento)
- [ ] `grep -n "Math.max(metaMin, Math.min(maxPorObjetivo" conteudo-secoes.js` ainda retorna a linha original (a função pura não foi tocada)
- [ ] O teste de `tests/unit/orcamento-de-saida.test.js:147` ("o piso é configurável e vence o teto quando conflitam") continua passando
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- O código nos pontos de "Estado atual" não bate com os trechos citados — a base
  mudou desde que este plano foi escrito.
- Desfazer o Passo 2 **não** faz o teste do Passo 4 falhar. Significa que o teste
  não está medindo o que diz medir; não ajuste a asserção para "funcionar" —
  reporte.
- A correção parecer exigir mudar `conteudo-secoes.js`. Ela não exige: o
  `metaMin` é parâmetro, e o chamador o controla.
- Algum teste existente que não está na lista "Em escopo" começar a falhar.
- Você descobrir que `metaPorObjetivo` é chamada em outro lugar do `server.js`
  com `metaMin` não limitado. (Há um ponto conhecido: a passada única do modo
  legado. Se existir, reporte o local em vez de corrigi-lo por conta própria —
  pode ser escopo de outro plano.)

## Notas de manutenção

- **O que vai interagir com isto**: qualquer mudança futura em
  `PALAVRAS_POR_EXEMPLO`. Esse número está marcado no código, no `.env.example` e
  no `PROJECT.md` como **não medido**, à espera de calibração com o primeiro
  curso gerado sob as regras novas. Quando ele for calibrado para valer, o teste
  do Passo 4 é o que impede a calibração de reintroduzir truncamento.
- **O que o revisor deve olhar**: se o teste novo realmente chama
  `server.metaMaxPorObjetivo` em vez de reimplementar a lógica. Essa foi
  exatamente a falha do teste anterior, e é fácil repeti-la sem perceber.
- **Deliberadamente adiado**: recalibrar `PALAVRAS_POR_EXEMPLO` e revisar se
  `META_PALAVRAS_MIN = 800` ainda é o piso certo com o dimensionamento por
  objetivo. São decisões de produto, não correções.
