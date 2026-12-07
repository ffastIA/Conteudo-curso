# Plan 010: Não gravar como oficial um plano de aula cortado por limite de tokens

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- server.js`
> Se `server.js` mudou desde este plano, compare os trechos de "Estado atual"
> com o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

`GET /api/plano-aula` gera o plano de cada aula e grava o `.txt` dela assim que
termina — bom, é o ponto de retomada. O problema é que ele grava **mesmo quando
a resposta veio cortada** por limite de tokens: o resultado traz `truncada: true`
e ninguém lê esse campo.

Depois, a rota decide que terminou olhando apenas se o arquivo de cada aula
existe (`fs.existsSync`), consolida tudo em `plano_de_aula.txt`/`.docx` e **apaga
os arquivos por aula**. Rodar a etapa de novo não conserta: o `.txt` em cache
curto-circuita a regeração daquela aula.

O estrago é silencioso e se propaga: `extractLessonBlock` injeta esse bloco
truncado no prompt de conteúdo de todas as aulas e na fase de realinhamento da
Etapa 6. Só `?refazer=1` — que descarta os planos do curso inteiro — recupera.

A rota irmã `/api/conteudo` trata exatamente a mesma condição do jeito certo:
marca a aula como `incompleta` em `estadoAulas` e manda o texto para
`.partial.txt`, nunca para o arquivo oficial. Este plano leva o mesmo princípio
para o plano de aula.

## Estado atual

- `server.js` — Express + 37 rotas; `GET /api/plano-aula` começa em `server.js:3098`.

A chamada que pode truncar, **sem** `governar: true` (por isso o truncamento
volta como valor em vez de virar erro de disjuntor) — `server.js:3176-3178`:

```js
      let r;
      try {
        r = await gerarComContinuacao(res, skill, sess, client, { maxTokens: PLANO_AULA_MAX_TOKENS, nome: 'plano-aula.aula' });
```

A gravação que ignora `r.truncada` (`server.js:3185-3188`):

```js
      if (client.disconnected) break;
      fullText += r.texto;
      // Grava a aula assim que termina: é o ponto de retomada se o servidor cair.
      fs.writeFileSync(arquivoAula(i), r.texto, 'utf-8');
```

A decisão de conclusão por mera existência do arquivo, seguida da consolidação e
da **remoção** dos arquivos por aula (`server.js:3191-3199`):

```js
    const aulasFaltando = aulas.some((_, i) => !fs.existsSync(arquivoAula(i)));
    if (!aulasFaltando) {
      sess.planoAula = fullText;
      await persistStage(sess, 'plano_de_aula', 'Plano de Aula', fullText);
      // Consolidado gravado: o progresso temporário não é mais necessário.
      fs.rmSync(manifestoPath, { force: true });
      aulas.forEach((_, i) => fs.rmSync(arquivoAula(i), { force: true }));
      send(res, { type: 'progress', message: 'Concluído' });
      send(res, { type: 'done', fullText });
```

O caminho de reuso, no começo do laço (`server.js:3153-3158`) — leia este trecho
no arquivo antes de começar: é ele que faz um `.txt` existente pular a aula.

O padrão correto, na rota irmã (`server.js:4651-4666`): quando o estado é
`incompleta`, o texto vai para `aulaNN_conteudo.partial.txt`, o `.txt` oficial
não é escrito, e o cliente recebe um evento `warning` explicando.

Convenções do repo:

- `server.js` **não pode usar `console.*`** — use `logger.warn`/`logger.error`
  (enforçado por `tests/integration/custo-logs.test.js:191`).
- Eventos SSE do projeto: o cliente lê `msg.text` em `warning` e `msg.message` em
  `progress`/`error`. Usar o campo errado faz a mensagem aparecer como `undefined`.
- JSDoc em português. Nenhuma dependência npm nova.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/integration/geracao-retomavel.test.js` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — somente o corpo de `GET /api/plano-aula`
- `tests/integration/geracao-retomavel.test.js` — teste novo (ou um arquivo novo
  `tests/integration/plano-aula-truncado.test.js`, se preferir isolar)

**Fora de escopo — NÃO toque:**

- `gerarComContinuacao` — a função já devolve `truncada` corretamente; o bug é
  quem a consome. Mudar a função afeta cinco chamadores.
- Ligar `governar: true` nesta chamada — mudaria o comportamento de custo e
  disjuntor da etapa inteira; é decisão de produto, não deste plano.
- `/api/conteudo` — é a referência, não o alvo.
- O formato de `plano_de_aula.docx`.

## Git workflow

- Branch: `advisor/010-plano-aula-truncado`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Não gravar o `.txt` oficial da aula quando a resposta veio truncada

Em `server.js:3185-3188`, troque a gravação incondicional por:

```js
      if (client.disconnected) break;
      fullText += r.texto;
      if (r.truncada) {
        // Resposta cortada por limite de tokens: o parcial fica registrado para
        // diagnóstico, mas NUNCA no .txt oficial — senão a aula truncada vira o
        // plano definitivo e a execução seguinte a pula pelo cache. Mesmo princípio
        // de /api/conteudo, que manda o truncado para aulaNN_conteudo.partial.txt.
        fs.writeFileSync(`${arquivoAula(i)}.partial`, r.texto, 'utf-8');
        logger.warn(`[plano-aula] Aula ${i + 1} cortada por limite de tokens — não gravada como pronta.`);
        send(res, { type: 'warning', text: `Plano da aula ${i + 1} cortado por limite de tokens — execute a etapa de novo para completá-lo.` });
        continue;
      }
      // Grava a aula assim que termina: é o ponto de retomada se o servidor cair.
      fs.writeFileSync(arquivoAula(i), r.texto, 'utf-8');
```

Confirme o nome exato do helper `arquivoAula` lendo a definição dele acima no
mesmo bloco da rota, e confirme que `logger` já está no escopo do arquivo (está:
`server.js` usa `logger.warn` em dezenas de pontos).

Atenção ao campo do evento: `warning` usa **`text`**, não `message`.

**Verify**:

```bash
grep -n "r.truncada" server.js     # Esperado: ao menos a linha nova
npm test                            # Esperado: 56 suítes / 869 testes, exit 0
```

### Passo 2: Não dar a etapa por concluída com arquivo vazio

Em `server.js:3191`, troque:

```js
    const aulasFaltando = aulas.some((_, i) => !fs.existsSync(arquivoAula(i)));
```

por uma checagem que também rejeita arquivo vazio:

```js
    // Existir não basta: um arquivo vazio (escrita interrompida) contaria como pronto.
    const aulaPronta = (i) => {
      try { return fs.readFileSync(arquivoAula(i), 'utf-8').trim().length > 0; } catch { return false; }
    };
    const aulasFaltando = aulas.some((_, i) => !aulaPronta(i));
```

Não mexa no bloco `if (!aulasFaltando) { ... }`: com a aula truncada agora sem
`.txt`, ele naturalmente não consolida e não apaga os arquivos das aulas que
ficaram prontas — que é o comportamento desejado.

**Verify**: `npm test` → exit 0.

### Passo 3: Teste de regressão

Acrescente um teste de integração. O mock da OpenAI do projeto sabe simular
truncamento — leia `tests/__mocks__/openai.js` e procure como `finish_reason`
`'length'` é produzido; há suítes que já usam isso (procure com
`grep -rn "length" tests/integration/ | grep -i finish`).

O teste deve afirmar, após uma execução de `/api/plano-aula` em que a aula 2 vem
truncada:

1. `plano_aula02.txt` (nome exato conforme `arquivoAula`) **não** existe;
2. `plano_de_aula.txt` **não** foi consolidado (a etapa não se deu por concluída);
3. `plano_aula01.txt` continua existindo — a aula boa não foi perdida;
4. a execução seguinte, com o mock devolvendo texto completo, **chama o modelo de
   novo só para a aula 2** e então consolida.

O item 4 é o coração do bug: antes desta correção, a aula 2 jamais seria refeita.

Use `tests/integration/geracao-retomavel.test.js` como modelo estrutural — ele já
monta sessão, plano e diretório temporário do jeito certo.

**Verify**: `npx jest <arquivo do teste>` → todos passam. Depois confirme que o
teste **pega** o bug: reverta temporariamente o Passo 1, rode (deve **falhar**),
e restaure.

### Passo 4: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Novo teste** (4 asserções, descritas no Passo 3), em
  `tests/integration/geracao-retomavel.test.js` ou em arquivo próprio.
- **Padrão a seguir**: `tests/integration/geracao-retomavel.test.js` (fixtures de
  sessão/pasta) e `tests/integration/conteudo-secoes.test.js` (asserções sobre
  `.partial.txt`).
- **Verificação**: `npm test` → 56 suítes, 870+ testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n "r.truncada" server.js` mostra a checagem antes da gravação oficial
- [ ] `grep -n "type: 'warning', text:" server.js` inclui a mensagem nova (campo `text`, não `message`)
- [ ] `npm test` exit 0 com o teste novo passando
- [ ] O teste novo falha quando o Passo 1 é revertido (verificado)
- [ ] Nenhum `console.*` novo em `server.js`
- [ ] `git diff --stat` mostra apenas `server.js` e o arquivo de teste
- [ ] Linha do plano 010 atualizada em `plans/README.md`

## STOP conditions

- `gerarComContinuacao` não devolver mais um campo `truncada` — leia a função e
  reporte qual é o campo equivalente; não adivinhe.
- O mock da OpenAI não permitir simular truncamento de forma determinística.
  Nesse caso, faça a verificação estrutural (no formato de
  `tests/integration/reconexao-sse.test.js:138-146`) e **diga isso explicitamente**
  no comentário do teste e no seu relatório.
- Depois do Passo 2, algum teste existente que esperava consolidação com arquivo
  vazio falhar — leia-o e reporte; não relaxe a asserção.

## Notas de manutenção

- O `.partial` criado aqui não é lido por ninguém: serve de diagnóstico, como o
  `.partial.txt` do conteúdo. Se um dia a retomada passar a aproveitá-lo, este é o
  ponto de partida.
- Quem revisar deve conferir que a aula truncada **não** deixa `.txt` oficial e
  que a etapa não se declara concluída — são as duas metades do bug, e corrigir só
  uma mantém o problema.
- `PLANO_AULA_MAX_TOKENS` continua sendo o teto real. Se truncamento virar rotina,
  a discussão seguinte é aumentar esse teto ou dividir o plano por aula — fora deste plano.
