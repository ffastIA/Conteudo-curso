# Plan 014: Heartbeat nas três rotas SSE longas que ficaram de fora

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- server.js openspec/`
> Se `server.js` ou as specs mudaram desde este plano, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

A causa raiz da queda de conexão em cursos longos já foi diagnosticada e
corrigida: sem tráfego na conexão, algum intermediário de camada 7 fecha o
stream por ociosidade. A correção é o comentário SSE `: ping` periódico, e o
helper `heartbeatSSE(res, ms)` existe para isso.

Ele foi aplicado a quatro rotas. Outras três podem ficar abertas vários minutos
sem emitir evento nenhum e **não** têm heartbeat:

- `GET /api/qualidade` — relatório técnico-pedagógico sobre o curso inteiro;
  quando não cabe numa chamada, roda análise por módulo e depois síntese.
- `GET /api/ppc` — gera o PPC em várias chamadas encadeadas (perfil do egresso,
  e as seguintes), cada uma **sem streaming** (`chamarOpenAI('chat', …)` com
  resposta completa): entre um `progress` e o próximo não passa um byte.
- `GET /api/pesquisa-modulos` — pesquisa web por módulo, a parte mais lenta e
  mais variável do sistema.

`/api/ppc` é o caso mais claro: respostas não-streaming significam silêncio total
na conexão durante cada chamada ao modelo.

## Estado atual

O helper (`server.js:1848-1852`):

```js
function heartbeatSSE(res, ms = Number(process.env.SSE_HEARTBEAT_MS) || 15_000) {
  const timer = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, ms);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}
```

Onde já é usado — exatamente quatro pontos:

```
server.js:3102  const pararPing = heartbeatSSE(res); // rota longa: um plano por aula, curso inteiro
server.js:4444  const pararPing = heartbeatSSE(res);
server.js:5304  const heartbeat = heartbeatSSE(res);
server.js:5594  const pararPing = heartbeatSSE(res); // rota longa: reescreve o curso inteiro aula a aula
```

As três rotas alvo, com a abertura idêntica em todas (`server.js:2216-2223`,
`:2269-2276`, `:3603-3608`):

```js
app.get('/api/qualidade', async (req, res) => {
  const sess = getSession(req, res);
  if (!sess.conteudo && !sess.conteudoPorAula?.length) {
    return sseError(res, 'Conclua ao menos a Etapa 5 antes de gerar o relatório de qualidade.');
  }
  sseHeaders(res);
  const client = clientAbort(res);
  send(res, { type: 'progress', message: 'Iniciando análise pedagógica...' });
```

O encerramento de `/api/qualidade` (`server.js:2263-2265`) — hoje só `res.end()`:

```js
  } finally {
    res.end();
  }
});
```

**Atenção — há um teste que conta as aberturas**
(`tests/integration/reconexao-sse.test.js:106-108`):

```js
  test('as quatro rotas longas abrem o heartbeat e o encerram no finally', () => {
    const aberturas = FONTE.match(/^\s*const \w+ = heartbeatSSE\(res/gm) || [];
    expect(aberturas).toHaveLength(4); // conteudo, plano-aula, aplicar-melhorias/confirmar, revisao-qualidade
```

Este plano **muda deliberadamente** esse número para 7. É a única alteração
autorizada em teste existente aqui, e o nome do teste muda junto.

**E há uma spec que nomeia as quatro rotas**
(`openspec/specs/sse-client-disconnect/spec.md`, requisito "Heartbeat nas rotas
SSE de longa duração"):

```
As rotas cobertas SHALL ser `GET /api/conteudo`, `GET /api/plano-aula`,
`GET /api/aplicar-melhorias/confirmar` e `GET /api/revisao-qualidade`.
```

Por isso esta mudança passa por OpenSpec (regra do `CLAUDE.md` / PROJECT.md §11):
é alteração de comportamento já especificado, não refino interno.

Convenções do repo:

- JSDoc em português; `npm run lint:docs` limpo.
- Nenhuma dependência npm nova. Commits em português.
- `openspec validate <nome-da-change>` (sem `--change`); a frase com SHALL tem de
  estar na **primeira linha** do corpo do requisito, ou a validação falha.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/integration/reconexao-sse.test.js` | todos passam |
| Validar a change | `npx openspec validate heartbeat-rotas-restantes` | change valid |
| Validar specs | `npx openspec validate --specs` | 0 failed |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — as três rotas listadas (abertura + `finally`)
- `tests/integration/reconexao-sse.test.js` — a contagem de 4 → 7
- `openspec/changes/heartbeat-rotas-restantes/` — change nova
- `openspec/specs/sse-client-disconnect/spec.md` — sincronização do delta

**Fora de escopo — NÃO toque:**

- `heartbeatSSE` em si — o helper está certo.
- `sseHeaders` — a decisão D1 (arquivada em
  `openspec/changes/archive/2026-12-01-revisao-qualidade-estabilidade/design.md`)
  mantém o heartbeat **fora** dele de propósito, para não acoplar rotas curtas.
  Mover o helper para lá parece simplificar e viola uma decisão registrada.
- As rotas de curadoria (`/api/curadoria/*`) e demais rotas curtas — há um teste
  que garante que elas **não** têm heartbeat; mantenha-o passando.
- O valor do intervalo e `SSE_HEARTBEAT_MS`.
- A reconexão do cliente (`public/app.js`) — outro assunto.

## Git workflow

- Branch: `advisor/014-heartbeat-rotas-restantes`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Abrir a change OpenSpec antes do código

```bash
npx openspec new change heartbeat-rotas-restantes
```

Se o comando não existir nesta versão, crie a pasta à mão:
`openspec/changes/heartbeat-rotas-restantes/` com `proposal.md`, `design.md`,
`tasks.md` e `specs/sse-client-disconnect/spec.md`, copiando a **forma** de
`openspec/changes/reconexao-sse-geracao/` (leia esses arquivos primeiro).

O delta (`openspec/changes/heartbeat-rotas-restantes/specs/sse-client-disconnect/spec.md`)
deve conter o requisito **inteiro** em `## MODIFIED Requirements` — o validador
rejeita um MODIFIED que perca cenários que a spec principal tem. Copie o
requisito "Heartbeat nas rotas SSE de longa duração" verbatim de
`openspec/specs/sse-client-disconnect/spec.md` e mude **apenas** a frase das
rotas cobertas para:

```
As rotas cobertas SHALL ser `GET /api/conteudo`, `GET /api/plano-aula`,
`GET /api/aplicar-melhorias/confirmar`, `GET /api/revisao-qualidade`,
`GET /api/qualidade`, `GET /api/ppc` e `GET /api/pesquisa-modulos` — toda rota
SSE cuja execução possa passar do intervalo do heartbeat sem emitir evento.
```

Acrescente um cenário ao mesmo requisito:

```
#### Scenario: Rota sem streaming não fica em silêncio
- **WHEN** `GET /api/ppc` aguarda uma chamada não-streaming ao modelo por mais que o intervalo do heartbeat
- **THEN** o servidor escreve `: ping` na resposta
- **AND** a conexão permanece aberta
```

**Verify**: `npx openspec validate heartbeat-rotas-restantes` → change valid.
Se falhar com "must contain SHALL or MUST", a frase com SHALL não está na
**primeira linha** do corpo do requisito — mova-a para lá.

### Passo 2: Aplicar o heartbeat nas três rotas

Em cada uma das três, logo após `const client = clientAbort(res);`:

```js
  const pararPing = heartbeatSSE(res); // rota longa: <motivo específico>
```

Motivos a usar (um por rota, não genérico):

- `/api/qualidade`: `// rota longa: análise por módulo + síntese do curso inteiro`
- `/api/ppc`: `// rota longa: chamadas encadeadas sem streaming entre os progress`
- `/api/pesquisa-modulos`: `// rota longa: pesquisa web por módulo`

E no `finally` de cada uma, **antes** do `res.end()`:

```js
  } finally {
    pararPing();
    res.end();
  }
```

Confirme, lendo cada rota, que o `finally` existe e é alcançado em todos os
caminhos (inclusive nos `return` antecipados por desconexão). Se alguma rota
**não** tiver `try/finally` em volta do corpo, pare e reporte — envolver o
handler inteiro é mudança maior do que este plano prevê.

**Verify**:

```bash
grep -cn "heartbeatSSE(res" server.js   # Esperado: 8 (1 definição + 7 usos)
npm test                                 # Esperado: 1 teste falhando — o da contagem (esperado agora)
```

### Passo 3: Atualizar o teste da contagem

Em `tests/integration/reconexao-sse.test.js:106-108`:

```js
  test('as sete rotas longas abrem o heartbeat e o encerram no finally', () => {
    const aberturas = FONTE.match(/^\s*const \w+ = heartbeatSSE\(res/gm) || [];
    expect(aberturas).toHaveLength(7); // conteudo, plano-aula, aplicar-melhorias/confirmar,
    //                                    revisao-qualidade, qualidade, ppc, pesquisa-modulos
```

Não mexa nas outras asserções do mesmo teste (encerramentos ≥ aberturas; nenhum
`setInterval` de ping solto) nem no teste "rotas SSE curtas seguem sem heartbeat".

**Verify**: `npx jest tests/integration/reconexao-sse.test.js` → todos passam.

### Passo 4: Teste comportamental de uma das rotas novas

O arquivo já tem um teste que lê o stream bruto e procura `: ping`
(`tests/integration/reconexao-sse.test.js`, em torno da linha 97 —
`const bruto = await sseBruto(ag, '/api/conteudo'); expect(bruto).toContain(': ping');`).
Acrescente o equivalente para `/api/ppc`, reutilizando o mesmo helper `sseBruto`
e o mesmo ajuste de `SSE_HEARTBEAT_MS` que o teste existente usa (leia o `beforeAll`
do arquivo antes de escrever: o intervalo é encurtado por variável de ambiente).

Se o pré-requisito de sessão de `/api/ppc` (`sess.conteudo` preenchido) tornar o
teste pesado, faça-o para `/api/qualidade`, que aceita `conteudoPorAula`. Um dos
dois basta — diga no relatório qual você escolheu e por quê.

**Verify**: `npx jest tests/integration/reconexao-sse.test.js` → todos passam,
com 1 teste a mais.

### Passo 5: Sincronizar o delta com a spec principal

Aplique a mudança do requisito em `openspec/specs/sse-client-disconnect/spec.md`
(o mesmo requisito, com a lista de rotas nova e o cenário novo). A spec principal
**nunca** contém cabeçalhos `## MODIFIED Requirements` — tudo vive sob
`## Requirements`.

**Verify**: `npx openspec validate --specs` → 0 failed.

### Passo 6: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

Marque as tarefas de `openspec/changes/heartbeat-rotas-restantes/tasks.md` como
feitas; deixe para o usuário a verificação manual, se você criar alguma.

## Plano de testes

- **Teste alterado** (1): a contagem de aberturas, 4 → 7, com o nome do teste
  atualizado. Esta alteração é parte da mudança, não um ajuste para fazer passar.
- **Teste novo** (1): `: ping` presente no stream bruto de `/api/ppc` (ou
  `/api/qualidade`), no formato do teste já existente para `/api/conteudo`.
- **Verificação**: `npm test` → 56 suítes, 870 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -c "heartbeatSSE(res" server.js` → 8
- [ ] `grep -c "pararPing();" server.js` ≥ 6
- [ ] `npm test` exit 0
- [ ] O teste "rotas SSE curtas seguem sem heartbeat" continua passando
- [ ] `npx openspec validate heartbeat-rotas-restantes` → change valid
- [ ] `npx openspec validate --specs` → 0 failed
- [ ] `npm run lint:docs` exit 0
- [ ] Linha do plano 014 atualizada em `plans/README.md`

## STOP conditions

- Alguma das três rotas não ter `try/finally` envolvendo o corpo — reporte em vez
  de reestruturar o handler.
- O teste "rotas SSE curtas seguem sem heartbeat" quebrar: você aplicou o
  heartbeat em rota fora da lista.
- Surgir a ideia de mover `heartbeatSSE` para dentro de `sseHeaders` — isso
  contraria a decisão D1 arquivada. Não faça; reporte.
- `openspec validate` falhar por motivo que você não consiga resolver em duas
  tentativas — leia `openspec/changes/reconexao-sse-geracao/specs/` como exemplo
  de delta que passa, e se ainda assim falhar, pare e reporte.

## Notas de manutenção

- A regra prática, agora registrada na spec: **toda rota SSE que possa passar do
  intervalo do heartbeat sem emitir evento precisa do helper.** Rota SSE nova e
  longa nasce com `heartbeatSSE` + `pararPing()` no `finally`.
- O teste de contagem é proposital: ele força quem adicionar rota longa a decidir
  conscientemente. Se o número virar incômodo, a evolução é um teste que detecte
  rotas longas sem heartbeat em vez de contar — mas isso exige classificar as
  rotas, e é outro trabalho.
- Quem revisar deve conferir que cada `pararPing()` está **antes** do `res.end()`
  e dentro do `finally`, não no caminho feliz.
