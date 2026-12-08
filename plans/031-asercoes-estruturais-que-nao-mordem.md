# Plan 031: Trocar por comportamento as asserções estruturais que não mordem

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- tests/ server.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: tests
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

Esta base de código tem um padrão repetido, encontrado sete vezes na auditoria
de 2026-12-08 por dois auditores independentes: **o teste afirma uma invariante
no nome e não a verifica no corpo**, porque a asserção é sobre o *texto-fonte* de
outro arquivo (`fs.readFileSync` + `toMatch`/`toContain`/`includes`) em vez de
sobre o comportamento.

Nem toda asserção estrutural é ruim — algumas provam invariantes arquiteturais
que não têm equivalente dinâmico, e essas ficam (ver a lista em "Fora de
escopo"). O que este plano corrige são três casos em que a asserção estrutural
ocupa o lugar de uma prova que **já é possível fazer**, porque a infraestrutura
necessária já existe na suíte.

**A. O contrato de rate limit não é verificado.** O projeto depende de o SDK da
OpenAI **não** retentar sozinho: `comRateLimit` (`server.js:95-199`) é quem
retenta, de forma visível, abortável e contabilizada no orçamento. O teste que
guarda isso é `expect(src).toMatch(/maxRetries: 0/)` — e a string
`maxRetries: 0` aparece **três vezes** em `server.js`: nas linhas 79 e 87, que
são comentários, e na 80, que é a configuração real. Trocar a linha 80 para
`maxRetries: 3` deixa o teste verde pelos comentários. Se o SDK voltar a
retentar, cada 429 vira 2–4 chamadas invisíveis: o teto de custo
(`governanca.antes`) não as vê, o SSE não emite "Limite da API atingido —
aguardando Ns", e o usuário vê a etapa parada sem explicação.

**B. A tarifa por busca web não é verificada.** É a etapa com tarifa fixa por
chamada — a que mais foge da conta por tokens — e o teste só confere, por regex,
que duas strings existem em `server.js`. O mock **já devolve** um item
`web_search_call`, então a prova de verdade está disponível e não foi usada.

**C. Duas asserções negativas que não podem falhar por motivo relevante.**
Proíbem literais específicos que já não existem. Valor baixo por asserção, mas
ocupam o lugar de uma prova e dão falsa segurança a quem lê o arquivo.

## Estado atual

### `tests/integration/geracao-retomavel.test.js:367` — item A

```js
    expect(eventos.some(e => e.type === 'progress' && /Limite da API atingido — aguardando \d+s/.test(e.message))).toBe(true);
    expect(OpenAI.__getMock()).toHaveBeenCalledTimes(2); // a tentativa que levou 429 + a repetição bem-sucedida
    expect(fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8')).toMatch(/maxRetries: 0/);
```

**A linha de cima já é a prova.** `toHaveBeenCalledTimes(2)` — exatamente duas
chamadas num cenário de 429 — é o contrato "o SDK não retenta sozinho", medido
em comportamento. A terceira linha não acrescenta nada e dá a impressão de
acrescentar.

### `server.js:79-87` — as três ocorrências

```
79:// maxRetries: 0 — o retry de 429/5xx é feito por comRateLimit (visível e abortável).
80:const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });
87:// não duplicar texto já enviado ao cliente. O cliente OpenAI usa maxRetries: 0 —
```

### `tests/unit/custo-governanca.test.js:78-84` — item B

```js
  test('o servidor soma a tarifa por chamada de busca (web_search_call) nas respostas da Responses API', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
    expect(src).toMatch(/item\.type === 'web_search_call'/);
    expect(src).toMatch(/tarifaUsd: buscas \* custo\.tarifaBuscaWeb\(\)/);
  });
```

Casa com comentário: a mesma string num comentário manteria o teste verde com o
código removido.

### `tests/__mocks__/openai.js:113,133-134` — a infraestrutura que já existe

```js
113:      { type: 'web_search_call', status: 'completed' },
133:  yield { type: 'response.output_item.added', item: { type: 'web_search_call', status: 'in_progress' } };
134:  yield { type: 'response.web_search_call.completed', item: { type: 'web_search_call', status: 'completed' } };
```

Confirmado por `tests/unit/openai-mock.test.js:78,97`. E a rota de pesquisa já é
exercitada em `tests/integration/pesquisa-web.test.js` e
`tests/integration/consumo-de-tokens.test.js`.

### `tests/integration/geracao-retomavel.test.js:309` — item C

```js
    expect(Date.now() - t0).toBeLessThan(3000); // CONTEUDO_PAUSA_MS=0 no setup-env.js
    expect(fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8')).not.toMatch(/setTimeout\(r,\s*4000\)|PAUSA_ENTRE_AULAS_MS/);
```

Proíbe um literal (`4000`) e um identificador (`PAUSA_ENTRE_AULAS_MS`) que não
existem mais em lugar nenhum. Um `setTimeout(r, 5000)` novo ou um
`PAUSA_FIXA_MS` passam.

### `tests/unit/orcamento-de-saida.test.js:190-195` — item C

```js
    expect(corpo).not.toMatch(/0\.9|1\.15/);
```

Só pega a reintrodução dos dois literais antigos; `0.95` inline passa. A
asserção de valor da linha acima (`expect(c.FATORES_NIVEL).toEqual(...)`) é o que
realmente protege a calibração.

### Convenções do repositório a seguir

- Testes de integração: `jest.mock('openai')` no topo, `request.agent(app)` para
  manter a sessão, pasta temporária em `os.tmpdir()`.
- O mock expõe `OpenAI.__getMock()`, `OpenAI.__setResponder()` e
  `OpenAI.__lastOptions` — use-os em vez de inspecionar `server.js` como texto.
- **Exemplar de asserção estrutural bem-feita**, quando ela é mesmo necessária:
  `tests/unit/orcamento-de-saida.test.js:196-210` **remove os comentários** antes
  de buscar no texto. Se precisar de uma asserção sobre fonte, faça assim.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 65 suítes, 995 testes, exit 0 |
| Filtrado | `npm test -- geracao-retomavel` | verde |
| Filtrado | `npm test -- custo-governanca` | verde |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `tests/integration/geracao-retomavel.test.js`
- `tests/unit/custo-governanca.test.js`
- `tests/unit/orcamento-de-saida.test.js`
- `tests/integration/custo-logs.test.js`

**Fora de escopo** (NÃO toque):
- **`server.js` e qualquer código de produção.** Este plano mexe só em testes. Se
  algum teste novo falhar contra o código atual, isso é um **achado**, não uma
  licença para corrigir o código: pare e reporte.
- As asserções estruturais que **valem a pena e devem ficar**, auditadas uma a
  uma:
  - `tests/unit/observabilidade-wrapper.test.js:27-39` e
    `tests/integration/governanca-custo.test.js:482-490` — "nenhuma chamada ao SDK
    fora de `chamarOpenAI`" é invariante arquitetural sem equivalente dinâmico.
  - `tests/integration/consolidado-reflete-disco.test.js:152-171` — ordem
    guarda-antes-de-atribuição, com âncora escolhida justamente para não passar
    com o bug.
  - `tests/unit/orcamento-de-saida.test.js:196-210` — pureza do módulo.
  - `tests/unit/docs-sincronizadas.test.js:35-39` — foi o que pegou a Etapa 2.5
    invisível.
- `tests/unit/observabilidade-wrapper.test.js:50` (a âncora de "≥ 15 chamadas
  instrumentadas"). É do tipo alarme-falso, não cegueira: atrito em refatoração
  de comentário, sem risco de deixar bug passar. Não vale o churn.
- `tests/unit/esc-html.test.js` — é o **plano 028**. Não mexa aqui.
- `tests/integration/orcamento-no-servidor.test.js` — é o **plano 024**.

## Git

- Branch: `advisor/031-asercoes-que-mordem`
- **Três commits**, um por item (A, B, C), em português e no imperativo.
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1 (A): provar o contrato de rate limit por comportamento

Em `tests/integration/geracao-retomavel.test.js`, **remova** a linha 367
(`expect(...).toMatch(/maxRetries: 0/)`) e, no lugar, reforce a asserção
comportamental que já está ali.

A linha 366 já faz `expect(OpenAI.__getMock()).toHaveBeenCalledTimes(2)`.
Acrescente um comentário explicando que **é esta** a prova do contrato:

```js
    // ESTA é a prova de que o SDK não retenta sozinho: num cenário de 429, o
    // total de chamadas é exatamente 2 — a que levou 429 e a repetição feita por
    // comRateLimit. Se `maxRetries` do cliente OpenAI voltar a ser > 0, o SDK
    // retentaria internamente e esta contagem subiria.
    expect(OpenAI.__getMock()).toHaveBeenCalledTimes(2);
```

**Verificação contra o bug revertido** (obrigatória): mude temporariamente
`server.js:80` para `maxRetries: 2`, rode `npm test -- geracao-retomavel` e
confirme que **falha**. Depois **desfaça a alteração em `server.js`** — ela não
entra no commit.

Se o teste **não** falhar com `maxRetries: 2`, pare e reporte: significa que o
mock não simula o retry interno do SDK, e então a asserção estrutural (feita
direito, sem comentários) é o melhor possível. Nesse caso, substitua a linha 367
por uma versão que remova os comentários antes de buscar, no padrão de
`tests/unit/orcamento-de-saida.test.js:196-210`.

**Commit A**.

### Passo 2 (B): provar a tarifa de busca web pelo log resultante

Em `tests/unit/custo-governanca.test.js`, substitua o teste de `:78-84` por um
que exercite a rota de pesquisa e asserte o **valor** gravado.

- O mock já devolve `web_search_call` (`tests/__mocks__/openai.js:113`).
- A rota já é exercitada em `tests/integration/pesquisa-web.test.js` e
  `tests/integration/consumo-de-tokens.test.js` — leia os dois para ver como
  montar o cenário, e considere mover o teste para um deles se ele deixar de ser
  unitário.
- Asserte que o `tarifaUsd` (ou o campo equivalente) do log de geração reflete
  `nº de buscas × tarifaBuscaWeb()`. Com uma busca, o valor é a tarifa; com
  zero, é zero.

Inclua o caso de **zero buscas**: é o que pega a regressão "filtrar o `output` da
resposta errada e contar zero".

**Verificação contra o bug revertido**: comente temporariamente a linha de
`server.js:332` que conta os `web_search_call`, confirme que o teste falha, e
desfaça.

**Commit B**.

### Passo 3 (C): apagar as duas asserções que não podem falhar

- `tests/integration/geracao-retomavel.test.js:309` — remova a asserção
  `not.toMatch(/setTimeout\(r,\s*4000\)|PAUSA_ENTRE_AULAS_MS/)`.
- `tests/unit/orcamento-de-saida.test.js:190-195` — remova o
  `expect(corpo).not.toMatch(/0\.9|1\.15/)`. A asserção de valor da linha acima
  (`expect(c.FATORES_NIVEL).toEqual(...)`) continua e é a que protege.

Em `tests/integration/custo-logs.test.js:188`, **amplie** a regex de
`console.(log|warn|error)` para cobrir também `info`, `debug`, `table` e `trace`
— são justamente os que escapariam do logger estruturado — e remova os
comentários do fonte antes de buscar, para não dar alarme falso com um
`@example` de JSDoc:

```js
    const semComentarios = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(semComentarios).not.toMatch(/\bconsole\.(log|warn|error|info|debug|table|trace)\(/);
```

Confirmado: `grep -cE "console\.(info|debug|table|trace)\(" server.js` → `0`
hoje, então ampliar não quebra nada.

Em `tests/integration/geracao-retomavel.test.js:308`, acrescente um comentário
registrando o **limite declarado**: a asserção de tempo
(`Date.now() - t0 < 3000`) só é verdadeira porque `tests/setup-env.js:16` fixa
`CONTEUDO_PAUSA_MS=0`; o valor de produção (2000 ms entre aulas,
`server.js:4801`) não é exercido por nenhum teste. Dizer isso vale mais do que
deixar a impressão de cobertura.

**Verifique**: `npm test` → verde.

**Commit C**.

### Passo 4: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro.

## Plano de teste

Este plano é sobre testes, então o "plano de teste" é a verificação contra o bug
revertido, que é obrigatória em cada passo:

1. (A) `maxRetries: 2` em `server.js` → `geracao-retomavel` falha. Desfazer.
2. (B) comentar a contagem de `web_search_call` em `server.js:332` → o teste novo
   falha. Desfazer.
3. (B) caso de zero buscas → tarifa zero.
4. (C) `console.info(` acrescentado temporariamente a `server.js` → `custo-logs`
   falha. Desfazer.

**Nenhuma dessas alterações de `server.js` entra em commit.** São experimentos
de verificação; confirme com `git diff server.js` vazio antes de cada commit.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0
- [ ] `grep -c "maxRetries: 0" tests/integration/geracao-retomavel.test.js` → `0`
- [ ] `grep -c "PAUSA_ENTRE_AULAS_MS" tests/integration/geracao-retomavel.test.js` → `0`
- [ ] `grep -c "console.(log|warn|error|info|debug|table|trace)" tests/integration/custo-logs.test.js` → ≥ `1`
- [ ] `grep -c "tarifaUsd: buscas" tests/unit/custo-governanca.test.js` → `0` (a regex saiu)
- [ ] **`git diff server.js` vazio** — nenhuma linha de produção alterada
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] `git log --oneline` mostra 3 commits (A, B, C)
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- Um teste novo falhar contra o código atual de um jeito que sugira bug real.
  **Não corrija o código** — este plano não tem licença para isso. Reporte o
  `arquivo:linha` e o comportamento observado.
- No Passo 1, o teste **não** falhar com `maxRetries: 2`. Siga a instrução
  alternativa do próprio passo e registre no relatório que o mock não simula
  retry interno.
- Você se vir alterando `tests/unit/esc-html.test.js` (plano 028) ou
  `tests/integration/orcamento-no-servidor.test.js` (plano 024).
- `git diff server.js` não estiver vazio na hora de commitar.
- O código em "Estado atual" não bater com os trechos citados.

## Notas de manutenção

- **O padrão a vigiar em revisão**: `fs.readFileSync(...server.js...)` dentro de
  um teste. Nem sempre é errado — a lista em "Fora de escopo" tem quatro casos
  legítimos —, mas é sempre uma pergunta: *existe um jeito de medir o
  comportamento?* Se existir e não tiver sido usado, o teste está dando falsa
  segurança.
- **Regra prática que vale registrar**: se a asserção for sobre texto-fonte,
  **remova os comentários antes**. Metade dos casos deste plano era cegueira
  causada por a string existir num comentário.
- **O que o revisor deve olhar**: que `git diff server.js` esteja vazio. As
  verificações contra o bug revertido exigem mexer em `server.js`
  temporariamente, e é fácil uma delas escapar para o commit.
- **Limite que continua declarado**: a pausa de produção entre aulas
  (`CONTEUDO_PAUSA_MS = 2000`) segue sem teste, porque a suíte fixa `0`. É um
  achado menor já registrado em `plans/README.md`, não um buraco que este plano
  fecha.
