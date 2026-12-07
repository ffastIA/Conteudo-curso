# Plan 019: Rótulos de aula/seção trocados nos traces quando há paralelismo

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- server.js observabilidade.js`
> Se algum deles mudou desde este plano, compare os trechos de "Estado atual"
> com o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: LOW (observabilidade, não o produto)
- **Depends on**: plano 015 ajuda a testar o caminho `secoes`; não é bloqueante
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O contexto de observabilidade é **um por requisição** e vive num
`AsyncLocalStorage`. O rótulo da unidade em andamento (`aula`, `secao`,
`consulta`) é gravado mutando esse objeto compartilhado:

```js
observabilidade.definirContexto({ aula: i + 1 });
```

Com `CONTEUDO_PARALELISMO=2`, duas aulas rodam ao mesmo tempo **dentro do mesmo
store**. A última a escrever vence, e os spans da aula 1 aparecem no Langfuse
como `aula: 2`. O mesmo vale para `secao`, e para `consulta` na curadoria, que
roda em lotes com `Promise.all`.

Isso não corrompe o conteúdo gerado nem o custo total — mas é exatamente a
situação em que alguém vai olhar o trace para entender um problema: "a aula 7
estourou tokens" ou "esta seção custou caro". O dado estará errado, sem aviso, e
só quando há paralelismo — ou seja, precisamente na configuração mais difícil de
depurar.

## Estado atual

O store compartilhado (`observabilidade.js:392` e `:396-399`):

```js
  const executar = (ctx, fn) => als.run(ctx, fn);
...
  function definirContexto(patch) {
    const ctx = contexto();
    if (ctx) Object.assign(ctx.meta, patch);
  }
```

Um contexto por requisição `/api` (`server.js`, middleware logo abaixo do gate
de conteúdo incompleto — procure por `observabilidade.criarContexto({`).

Os oito usos de `definirContexto`:

```
server.js:2552   observabilidade.definirContexto({ consulta: consulta.id });   ← dentro de Promise.all
server.js:3147   observabilidade.definirContexto({ aula: i + 1 });             ← /api/plano-aula (sequencial)
server.js:3647   observabilidade.definirContexto({ modulo: modulo.titulo });
server.js:4268   observabilidade.definirContexto({ secao: s.titulo });         ← dentro da geração por seções
server.js:4279   observabilidade.definirContexto({ secao: undefined });
server.js:4310   observabilidade.definirContexto({ secao: titulo });
server.js:4323   observabilidade.definirContexto({ secao: undefined });
server.js:4572   observabilidade.definirContexto({ aula: i + 1 });             ← dentro de `processar`, paralelizável
```

O paralelismo de `/api/conteudo` (`server.js:4532-4536`):

```js
    // Até 2 aulas ao mesmo tempo (CONTEUDO_PARALELISMO, padrão 1). Com 2 aulas em
    // paralelo os tokens delas se misturariam na tela: só o progresso é enviado e o
    // texto completo chega no evento `done`.
    const paralelismo = Math.min(2, Math.max(1, parseInt(process.env.CONTEUDO_PARALELISMO, 10) || 1));
```

e os trabalhadores (`server.js:4693-4707`):

```js
    const trabalhador = async () => {
      while (!falha && !client.disconnected) {
        const i = proximo++;
        if (i >= aulas.length) return;
        try {
          await processar(i);
...
    await Promise.all(Array.from({ length: paralelismo }, trabalhador));
```

O lote da curadoria (`server.js:2686-2688`), mesmo padrão:

```js
      const resultados = await Promise.all(batch.map(async (achado) => {
```

**O caminho da correção já existe no código.** `chamarOpenAI` recebe um quarto
argumento `meta` e já repassa um campo dele para os atributos do span
(`server.js:246` e `:276-280`):

```js
async function chamarOpenAI(tipo, params, options, meta = {}) {
...
  const registrar = (r) => {
    const resumo = observabilidade.registrarGeneration({
      nome, modelo: params?.model, parametros, input: entrada, inicio, ...r,
      extra: { tentativa: meta.tentativa, papel: governanca.papelDe(nome) || undefined }
    });
```

E `extra` **sobrepõe** `ctx.meta` nos atributos do span
(`observabilidade.js`, em `atributosComuns`):

```js
    const meta = { etapa: ctx.etapa, ...ctx.meta, ...extra };
```

Ou seja: o rótulo que viaja **junto com a chamada** já ganha do rótulo
compartilhado. A correção é fazer `aula` e `secao` viajarem por aí, em vez de
morarem no store mutável.

Importante não quebrar: os acumuladores do trace (`ctx.geracoes`, `ctx.tokens`,
`ctx.custoUsd`, em `observabilidade.js:526-531`) são somados **no store
compartilhado** e isso está **certo** — eles são totais da requisição. Qualquer
solução que clone o contexto por tarefa quebraria essa soma. Por isso este plano
**não** clona contexto.

Convenções do repo:

- `server.js` sem `console.*`; JSDoc em português quando a assinatura muda.
- Nenhuma dependência npm nova.
- `LANGFUSE_ENABLED=false` na suíte (`tests/setup-env.js`); os testes de
  observabilidade ligam a flag no próprio arquivo, sempre com `fetch` simulado.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Testes de observabilidade | `npx jest $(grep -rln "observabilidade" tests/ \| tr '\n' ' ')` | todos passam |
| Com paralelismo | `CONTEUDO_PARALELISMO=2 npx jest tests/integration/conteudo-secoes.test.js` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — `chamarOpenAI` (repasse de `meta`) e os pontos de rotulagem
  dentro dos caminhos paralelizáveis
- `observabilidade.js` — **só** se o repasse de `extra` exigir ajuste; leia antes
- testes de observabilidade

**Fora de escopo — NÃO toque:**

- Os acumuladores do trace (`ctx.geracoes`, `ctx.tokens`, `ctx.custoUsd`) e
  `finalizarContexto` — a soma por requisição está correta.
- Clonar o contexto por tarefa / criar trace por aula — quebraria a soma e muda
  a forma dos traces no Langfuse. É decisão de produto, não deste plano.
- `definirMetadadoTrace` — é metadado do trace inteiro, não da unidade.
- O valor padrão de `CONTEUDO_PARALELISMO` (1) — não mude.
- `server.js:3147` (plano de aula) e `:3647` (pesquisa por módulo) **se** você
  confirmar que são laços sequenciais: ali `definirContexto` é correto e barato.
  Confirme lendo o código; registre a conclusão no relatório.

## Git workflow

- Branch: `advisor/019-contexto-paralelo`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Confirmar o mecanismo antes de mudar

Leia e confirme, anotando no relatório:

1. que `atributosComuns` aplica `extra` **depois** de `ctx.meta`;
2. que `registrarGeneration` repassa `extra` para o resumo e para os atributos;
3. quais dos oito `definirContexto` estão em caminho que pode rodar concorrente
   (os de `/api/conteudo` e o da curadoria em `Promise.all`) e quais não estão.

Se o item 1 não for verdade, **STOP**: a correção deste plano não funciona e o
problema é outro.

### Passo 2: Repassar o rótulo da unidade em `chamarOpenAI`

Em `server.js:276-280`, acrescente os dois campos ao `extra`:

```js
  const registrar = (r) => {
    const resumo = observabilidade.registrarGeneration({
      nome, modelo: params?.model, parametros, input: entrada, inicio, ...r,
      extra: {
        tentativa: meta.tentativa,
        papel: governanca.papelDe(nome) || undefined,
        // Rótulo da unidade viaja COM a chamada: com CONTEUDO_PARALELISMO=2 duas
        // aulas rodam no mesmo contexto de AsyncLocalStorage, e o rótulo gravado
        // no contexto compartilhado seria o da última a escrever.
        aula: meta.aula,
        secao: meta.secao
      }
    });
```

Atualize o JSDoc de `chamarOpenAI` para documentar `meta.aula` e `meta.secao`.

**Verify**: `npm test` → exit 0 (nada muda ainda: ninguém passa esses campos).

### Passo 3: Passar o rótulo nos pontos paralelizáveis

Em `processar(i)` (`/api/conteudo`) e nas funções que ele chama, substitua a
mutação do contexto por rótulo explícito.

a. Em `server.js:4572`, remova `observabilidade.definirContexto({ aula: i + 1 });`.

b. Leve `aula: i + 1` até cada `chamarOpenAI` daquele caminho. As funções
   intermediárias (`gerarAulaPorSecoes`, `gerarAulaPassadaUnica` e o que mais
   `processar` chamar) precisam receber o número da aula e repassá-lo no quarto
   argumento:

```js
   await chamarOpenAI('chat', params, { signal: client.signal }, { nome: 'conteudo.secao', aula: numeroAula, secao: s.titulo });
```

c. Em `server.js:4268`, `:4279`, `:4310` e `:4323`, remova os
   `definirContexto({ secao: … })` e passe `secao` pelo mesmo caminho. Os dois
   com `{ secao: undefined }` eram justamente a limpeza manual do estado
   compartilhado — com o rótulo viajando na chamada, deixam de ser necessários.

d. Em `server.js:2552` (curadoria, dentro de `Promise.all`), remova o
   `definirContexto({ consulta: consulta.id })` e passe `consulta` como campo de
   `meta` na chamada correspondente — acrescentando-o ao `extra` do Passo 2, do
   mesmo jeito que `aula` e `secao`.

Faça **uma unidade de cada vez** (aula → seção → consulta), rodando `npm test`
entre elas. Se o encadeamento de um dos pontos exigir mudar a assinatura de mais
de **três** funções, pare e reporte: há um caminho mais curto que este plano não
enxergou.

**Verify**:

```bash
grep -n "definirContexto({ aula\|definirContexto({ secao\|definirContexto({ consulta" server.js
# Esperado: só a de /api/plano-aula (:3147), se você confirmou que é sequencial
npm test
CONTEUDO_PARALELISMO=2 npx jest tests/integration/conteudo-secoes.test.js
```

### Passo 4: Teste que prova o isolamento

Nos testes de observabilidade (`grep -rln "observabilidade" tests/`), acrescente
um caso que:

1. ligue a captura (como os testes vizinhos já fazem — eles ativam
   `LANGFUSE_ENABLED` localmente e simulam `fetch`);
2. rode `/api/conteudo` com `CONTEUDO_PARALELISMO=2` e duas aulas;
3. afirme que **cada** generation capturada tem o `aula` correspondente à sua
   própria aula — concretamente, que existe pelo menos um span com `aula: 1` e
   pelo menos um com `aula: 2`, e que nenhum span de uma aula carrega o rótulo
   da outra.

A asserção mais fácil de tornar determinística: correlacione o rótulo `aula` com
algo do próprio prompt/nome da chamada que identifique a aula. Leia como os
testes existentes inspecionam os spans capturados antes de escrever.

**Se não for possível tornar isso determinístico** com o mock, faça a verificação
estrutural — nenhum `definirContexto({ aula` / `{ secao` dentro do corpo de
`/api/conteudo` — no formato de `tests/integration/reconexao-sse.test.js:138-146`,
e **diga no comentário do teste** por que é estrutural.

**Verify**: o teste passa; e falha se você reverter o Passo 3 (verifique).

### Passo 5: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Teste novo** (1): rótulo correto por aula com paralelismo 2 — comportamental
  se der, estrutural com justificativa se não der.
- **Regressão**: a suíte inteira com `CONTEUDO_PARALELISMO=2` para o arquivo de
  seções; o resto da suíte roda com o padrão 1.
- **Padrão a seguir**: os testes de observabilidade existentes (captura de spans
  com `fetch` simulado) e `tests/integration/reconexao-sse.test.js` para o
  formato estrutural.
- **Verificação**: `npm test` → 56 suítes, 870 testes, exit 0.

## Critérios de conclusão

- [ ] Nenhum `definirContexto({ aula`/`{ secao`/`{ consulta` em caminho que roda
      sob `Promise.all` (verificado por grep e por leitura)
- [ ] `chamarOpenAI` documenta `meta.aula` e `meta.secao` no JSDoc
- [ ] `npm test` exit 0
- [ ] `CONTEUDO_PARALELISMO=2 npx jest tests/integration/conteudo-secoes.test.js` passa
- [ ] O teste novo falha quando o Passo 3 é revertido (verificado)
- [ ] `ctx.geracoes`, `ctx.tokens` e `ctx.custoUsd` continuam somados no contexto
      da requisição — `git diff observabilidade.js` não toca nessas linhas
- [ ] `npm run lint:docs` exit 0
- [ ] Linha do plano 019 atualizada em `plans/README.md`

## STOP conditions

- `extra` **não** sobrepor `ctx.meta` nos atributos (Passo 1) — a premissa do
  plano cai.
- Encadear o rótulo exigir mudar a assinatura de mais de três funções num mesmo
  caminho.
- Surgir a ideia de clonar o contexto por aula ou criar um trace por aula:
  quebra a soma de custo/tokens da requisição. Reporte em vez de fazer.
- Algum teste de custo ou de governança mudar de resultado — os acumuladores não
  podem ter sido tocados.

## Notas de manutenção

- A regra que fica: **estado por unidade de trabalho não mora no contexto
  compartilhado**; viaja com a chamada. Todo laço novo que rodar sob
  `Promise.all` deve seguir isso.
- `definirContexto` continua válido para laços sequenciais (`/api/plano-aula`,
  `/api/pesquisa-modulos`). Se algum deles ganhar paralelismo no futuro, cai no
  mesmo bug — vale um comentário no ponto da mutação avisando disso.
- Os logs estruturados (`registrarGeracaoLog`) usam o resumo da geração, que
  agora carrega `aula`/`secao` vindos de `extra`. Confira no relatório se a linha
  de log passou a mostrar o rótulo certo; se continuar lendo do contexto
  compartilhado, é o mesmo bug um nível abaixo — reporte, não corrija aqui.
