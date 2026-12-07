# Plan 015: Fazer a suíte rodar no modo de geração que produção usa

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- tests/ server.js`
> Se `tests/setup-env.js` mudou desde este plano, compare com "Estado atual"
> antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MEDIUM (não muda produção; muda o que a suíte prova)
- **Depends on**: none
- **Destrava**: planos 008, 010, 012, 017, 019, 021 — todos querem testar
  comportamento que só existe no caminho `secoes`
- **Category**: tests
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

A Etapa 5 tem dois caminhos de geração:

- **`secoes`** — o padrão em produção: gera um roteiro de seções e depois cada
  seção, com verificação de completude, metas de palavras, `.partial.txt`,
  estados `completa`/`curta`/`incompleta`;
- **`unico`** — legado: uma chamada por aula.

A suíte inteira roda em **`unico`**, por uma linha em `tests/setup-env.js`. Só
um arquivo (`tests/integration/conteudo-secoes.test.js`) liga `secoes`.

Ou seja: dezenas de testes de integração que parecem cobrir a Etapa 5 estão
exercitando o caminho que quase ninguém usa. Toda a lógica de seções — a parte
mais nova, mais complexa e mais sujeita a regressão do sistema — tem uma rede de
segurança de um arquivo só.

Isso não é só dívida de teste: é o motivo pelo qual vários outros planos desta
leva (008, 010, 012, 017, 019, 021) só conseguem propor **verificação estrutural**
em vez de comportamental. Destravar isto aumenta o valor de todos eles.

## Estado atual

`tests/setup-env.js:1-7` — a linha que decide tudo:

```js
'use strict';

// Os testes herdados de /api/conteudo esperam UMA resposta do mock por aula
// (passada única). A geração por seções (padrão em produção) faz várias
// chamadas por aula e é coberta por tests/integration/conteudo-secoes.test.js,
// que ativa CONTEUDO_MODO=secoes explicitamente.
process.env.CONTEUDO_MODO = 'unico';
```

O comentário é honesto: foi uma decisão deliberada, registrada também em
`openspec/changes/archive/2026-10-25-conteudo-completo-por-secoes/design.md`,
decisão **D7**:

> `CONTEUDO_MODO=unico` mantém a passada única (legado/rollback) […] o padrão é
> `secoes`. Os testes herdados de `/api/conteudo` rodam em `unico`
> (`tests/setup-env.js`).

O que o código faz com a variável (`server.js:4048`):

```js
const conteudoModo = () => ((process.env.CONTEUDO_MODO || 'secoes').toLowerCase() === 'unico' ? 'unico' : 'secoes');
```

Note: a leitura é **por chamada**, não no carregamento do módulo. Isso é o que
torna este plano viável — dá para alternar o modo por arquivo de teste e até
dentro de um teste.

O padrão de opt-in que já funciona (`tests/integration/conteudo-secoes.test.js:44,48`):

```js
  process.env.CONTEUDO_MODO = 'secoes';
});

afterAll(() => {
  process.env.CONTEUDO_MODO = 'unico';
```

E o padrão de opt-out pontual, dentro de um teste (`:261-276`):

```js
  test('modo legado (passada única) também continua em length e bloqueia quando esgota', async () => {
    process.env.CONTEUDO_MODO = 'unico';
    try {
      ...
    } finally {
      process.env.CONTEUDO_MODO = 'secoes';
    }
  });
```

Arquivos que hoje mencionam a variável:

```
tests/integration/avaliacao-integral.test.js
tests/integration/conteudo-secoes.test.js
tests/integration/custo-logs.test.js
tests/integration/geracao-retomavel.test.js
tests/integration/governanca-custo.test.js
tests/integration/pesquisa-cache.test.js
tests/integration/pesquisa-modulos.test.js
tests/integration/reconexao-sse.test.js
tests/setup-env.js
```

Tamanho do problema: 18 arquivos em `tests/integration/`, 38 em `tests/unit/`.
Nem todos tocam `/api/conteudo` — a maioria dos unitários não.

O mock da OpenAI é `tests/__mocks__/openai.js` (mapeado em `jest.config.js` via
`moduleNameMapper`). Leia-o **antes** de começar: entender como ele enfileira
respostas (`__setFinishReasons`, e o que mais ele expõe) é o pré-requisito deste
plano inteiro. No modo `secoes` uma aula consome **várias** respostas: uma do
roteiro + uma por seção.

Convenções do repo:

- Nenhuma dependência npm nova (nada de `jest-environment` novo).
- `npm test` verde antes e depois. Commits em português.
- Mudanças de comportamento passam por OpenSpec; **esta não muda comportamento
  de produção**, só o que a suíte exercita — não precisa de change, mas a decisão
  D7 arquivada precisa ser atualizada por escrito (Passo 5).

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Suíte completa | `npm test` | 56 suítes / 869 testes, exit 0 |
| Um arquivo | `npx jest tests/integration/<arquivo>` | — |
| Só os que falham | `npx jest --onlyFailures` | — |
| Cobertura | `npm run test:coverage` | gate de 70% de linhas |
| Lint JSDoc | `npm run lint:docs` | exit 0 |

## Escopo

**Em escopo:**

- `tests/setup-env.js` — a linha do modo
- os arquivos de teste que precisarem declarar o modo explicitamente
- `tests/__mocks__/openai.js` — **só** se for preciso um helper novo para
  enfileirar respostas de seção; não reescreva o mock
- `openspec/changes/archive/2026-10-25-conteudo-completo-por-secoes/design.md`
  — uma nota de atualização na decisão D7 (ver Passo 5)

**Fora de escopo — NÃO toque:**

- **`server.js`, `conteudo-secoes.js`, `skills.js` e qualquer código de produção.**
  Este plano não corrige bug nenhum. Se a conversão revelar um bug real no
  caminho `secoes` — e pode revelar —, **documente e reporte**; não corrija aqui.
  Esse é o resultado mais valioso que este plano pode produzir.
- Remover o modo `unico` — ele é o caminho de rollback declarado em D7.
- Mudar `jest.config.js` (`collectCoverageFrom`, threshold) — assunto do plano 018.
- Converter testes unitários que não chamam `/api/conteudo`.

## Git workflow

- Branch: `advisor/015-suite-modo-producao`
- **Um commit por arquivo de teste convertido**, mais um commit final para o
  `setup-env.js`. Se a suíte quebrar depois, `git bisect` isola.
- Não faça push nem abra PR.

## Passos

### Passo 0: Baseline e mapa do terreno

```bash
npm test 2>&1 | tail -5     # anote: suítes e testes passando
grep -rln "api/conteudo" tests/ | sort
```

A segunda lista é o seu universo de trabalho: só esses arquivos podem ser
afetados pela troca de modo. Anote-a no relatório.

Leia `tests/__mocks__/openai.js` inteiro agora. Responda para si mesmo, por
escrito no relatório final:

1. Como o mock decide o que responder a cada chamada?
2. Como um teste enfileira respostas diferentes em sequência?
3. O que acontece quando o código pede **mais** respostas do que o teste
   enfileirou?

A resposta 3 é o que vai quebrar quando você inverter o modo.

### Passo 1: Inverter o padrão, com opt-out explícito em todos os arquivos

Em `tests/setup-env.js`, troque o bloco por:

```js
// A suíte roda no modo de produção (`secoes`): é o caminho que o usuário
// exercita, e era ele que ficava sem rede de segurança enquanto a suíte inteira
// rodava no modo legado. Os arquivos que ainda dependem de UMA resposta do mock
// por aula declaram `CONTEUDO_MODO = 'unico'` no próprio beforeAll, com o motivo.
process.env.CONTEUDO_MODO = 'secoes';
```

Em **cada** arquivo da lista do Passo 0, acrescente no `beforeAll` (ou no topo,
seguindo o que o arquivo já faz):

```js
  // TODO(plano 015): ainda em passada única — <motivo específico>.
  process.env.CONTEUDO_MODO = 'unico';
```

e restaure no `afterAll` para `'secoes'`.

Isso é de propósito: primeiro você torna o padrão correto **sem quebrar nada**,
e cada arquivo passa a declarar sua própria dívida. A suíte fica verde ao fim
deste passo.

**Verify**:

```bash
npm test   # Esperado: exit 0, mesmos números do baseline
grep -rn "CONTEUDO_MODO = 'unico'" tests/ | wc -l   # anote: é a sua lista de trabalho
```

### Passo 2: Converter os arquivos, um a um

Para cada arquivo marcado com `TODO(plano 015)`, na ordem abaixo (do mais
valioso para o menos):

1. `tests/integration/geracao-retomavel.test.js` — retomada e estado das aulas
2. `tests/integration/avaliacao-integral.test.js` — Etapa 6
3. `tests/integration/governanca-custo.test.js` — disjuntor e orçamento
4. `tests/integration/custo-logs.test.js`
5. `tests/integration/reconexao-sse.test.js`
6. os demais da lista do Passo 0

Para cada um:

a. Remova o `CONTEUDO_MODO = 'unico'` e rode o arquivo.
b. Leia as falhas. A falha típica é "o mock acabou as respostas": no modo
   `secoes` uma aula consome o roteiro + uma resposta por seção.
c. Ajuste **a fixture do teste**, não o código de produção: enfileire as
   respostas que o modo `secoes` consome, usando o jeito que
   `tests/integration/conteudo-secoes.test.js` já faz.
d. Se as asserções do arquivo forem sobre contagem de chamadas ao modelo,
   atualize os números — e deixe um comentário dizendo que o número vem do modo
   `secoes` (roteiro + N seções).
e. Rode o arquivo até ficar verde, depois rode `npm test` inteiro antes de
   seguir para o próximo.
f. Commit.

**Se um arquivo levar mais de duas rodadas sérias de ajuste**, pare com ele:
restaure o `CONTEUDO_MODO = 'unico'`, troque o `TODO` por um comentário
explicando **exatamente** o que impediu a conversão, e siga para o próximo. Um
arquivo não convertido com o motivo escrito vale mais que um arquivo convertido
com asserções enfraquecidas.

**Verify** (após cada arquivo): `npm test` → exit 0.

### Passo 3: Conferir o que passou a ser coberto

```bash
npm run test:coverage 2>&1 | grep -E "conteudo-secoes|server.js|All files"
```

Compare com o baseline do Passo 0. A cobertura de `conteudo-secoes.js` deve
**subir**. Se não subir nada, os arquivos convertidos não estavam realmente
exercitando a Etapa 5 — diga isso no relatório.

### Passo 4: Registrar o que sobrou

No topo de `tests/setup-env.js`, deixe a lista final dos arquivos que
permaneceram em `unico` e o porquê, em uma linha cada. Esse comentário é o
inventário da dívida restante.

### Passo 5: Atualizar a decisão arquivada

A decisão **D7** de
`openspec/changes/archive/2026-10-25-conteudo-completo-por-secoes/design.md`
diz que os testes herdados rodam em `unico`. Isso deixou de ser verdade.

Acrescente **abaixo** do texto de D7 (não apague o original — é registro
histórico):

```markdown
> **Atualização (plano 015, <data>)**: a suíte passou a rodar em `secoes` por
> padrão (`tests/setup-env.js`). O modo `unico` continua existindo como rollback
> e é declarado arquivo a arquivo pelos testes que ainda dependem dele — a lista
> está no topo de `tests/setup-env.js`.
```

**Verify**: `npx openspec validate --specs` → 0 failed (o arquivo é de change
arquivada e não deve afetar a validação; se afetar, pare e reporte).

### Passo 6: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Nenhum teste novo.** O produto deste plano é a *mudança de regime* dos testes
  existentes: os mesmos casos passam a exercitar o caminho de produção.
- **Padrão a seguir**: `tests/integration/conteudo-secoes.test.js` — é o único
  arquivo que já roda em `secoes` e mostra como alimentar o mock.
- **Verificação**: `npm test` → exit 0 com o **mesmo** número de testes do
  baseline. Teste que some é regressão de escopo; se você precisar remover algum,
  pare e reporte.

## Critérios de conclusão

- [ ] `grep -n "CONTEUDO_MODO" tests/setup-env.js` mostra `'secoes'`
- [ ] `npm test` exit 0 com o mesmo número de testes do baseline
- [ ] Cobertura de `conteudo-secoes.js` maior que no baseline (números no relatório)
- [ ] Todo arquivo que ainda usa `'unico'` tem comentário com o motivo
- [ ] Nenhum `TODO(plano 015)` sobrando — ou virou conversão, ou virou motivo escrito
- [ ] `git diff --stat` não mostra `server.js`, `conteudo-secoes.js` nem `skills.js`
- [ ] D7 atualizada no design arquivado
- [ ] Linha do plano 015 atualizada em `plans/README.md`

## STOP conditions

- **Você encontrar um bug real no caminho `secoes`.** Pare, documente (arquivo,
  linha, o que o teste esperava, o que aconteceu) e reporte. Não corrija: o
  conserto é outro plano, e misturá-lo aqui torna impossível saber se a suíte
  ficou verde por mérito ou por ajuste.
- Mais da metade dos arquivos não conseguir ser convertida — o mock provavelmente
  precisa de um helper que este plano não previu. Pare e reporte com a lista.
- A conversão exigir mudar código de produção, mesmo que "só um parâmetro".
- O número total de testes cair.

## Notas de manutenção

- Depois deste plano, a regra passa a ser: **teste novo de Etapa 5 nasce em
  `secoes`**; usar `unico` exige comentário com o motivo. O inventário no topo de
  `tests/setup-env.js` é o lugar de conferir isso em revisão.
- O modo `unico` continua sendo o rollback declarado em D7 — não o remova. Ele
  merece um punhado de testes próprios, não a suíte inteira.
- Este plano é pré-requisito prático dos planos 008, 010, 012, 017, 019 e 021:
  cada um deles pode trocar verificação estrutural por verificação comportamental
  depois que isto estiver feito. Se você executar algum deles antes, deixe o
  teste estrutural **e** registre no plano que a versão comportamental ficou
  pendente.
