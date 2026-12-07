# Plan 011: Estender o gate de aula incompleta ao documento final e ao export

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- server.js`
> Se `server.js` mudou desde este plano, compare os trechos de "Estado atual"
> com o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (combina bem com o plano 007, mesmo tema)
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

Existe um middleware que impede as etapas seguintes de rodarem enquanto alguma
aula estiver `incompleta` (resposta cortada por limite de tokens). Ele protege
quatro rotas — e deixa de fora justamente as duas que **produzem o entregável
que o usuário leva embora**:

- `POST /api/finalizar-conteudo`, que escreve `conteudo_final.txt` e
  `conteudo_final.docx`;
- `POST /api/export/conteudo`, que escreve `<curso>_conteudo.docx`.

Ou seja: o sistema recusa gerar o relatório de qualidade sobre um curso
mutilado, mas entrega o curso mutilado em `.docx` sem dizer nada. O usuário
abre o arquivo, vê a aula 7 parando no meio de uma frase e não tem como saber
que o sistema sabia disso.

## Estado atual

O gate (`server.js:735-751`):

```js
// Etapa 5 bloqueada: enquanto houver aula de conteúdo incompleto (resposta
// cortada), as etapas que dependem do conteúdo não rodam — a aula precisa ser
// regenerada antes (GET /api/conteudo?aulas=N). Rotas SSE respondem com o evento
// `error`; as demais, com 409.
app.use([
  '/api/qualidade', '/api/ppc', '/api/revisao-qualidade', '/api/aplicar-melhorias'
], (req, res, next) => {
  const sess = getSession(req, res);
  const incompletas = aulasIncompletas(sess);
  if (!incompletas.length) return next();
  const lista = incompletas.map(n => String(n).padStart(2, '0')).join(', ');
  const mensagem = `Conteúdo incompleto: a(s) aula(s) ${lista} foi(ram) cortada(s) por limite de tokens e não foi(ram) gravada(s) como pronta(s). ` +
    `Regenere-a(s) na Etapa 5 antes de continuar.`;
  if (req.method === 'GET') return sseError(res, mensagem);
  return res.status(409).json({ error: mensagem });
});
```

A rota do documento final, sem proteção (`server.js:6132-6138`):

```js
app.post('/api/finalizar-conteudo', async (req, res) => {
  const sess = getSession(req, res);

  const conteudo = sess.conteudo || readMemory(sess, 'conteudo');
  if (!conteudo) {
    return res.status(400).json({ error: 'Sem conteúdo para finalizar. Conclua a Etapa 5.' });
  }
```

O export, também sem proteção — `POST /api/export/:step` monta o `.docx` a
partir de `textMap[step]` (`server.js:5154-5163`):

```js
  const textMap = {
    metodologia: getMetodologia(sess),
    pesquisa: sess.pesquisa,
    'plano-ensino': sess.planoEnsino,
    'plano-aula': sess.planoAula,
    conteudo: sess.conteudo,
```

Repare que o export atende **todas** as etapas por um único handler
parametrizado: só o `step === 'conteudo'` deve ser bloqueado. Exportar o plano
de ensino com uma aula de conteúdo incompleta é legítimo.

Por isso o caminho **não** é só acrescentar dois caminhos ao array de
`app.use(...)`: `/api/export` cobriria todas as etapas. É preciso um gate por
rota para o export.

Convenções do repo:

- `server.js` **não pode usar `console.*`** — use `logger.warn`/`logger.error`
  (enforçado por `tests/integration/custo-logs.test.js:191`).
- Rotas não-SSE respondem 409 com `{ error }`; rotas SSE usam `sseError(res, msg)`.
- JSDoc em português. Nenhuma dependência npm nova.
- `tests/unit/docs-sincronizadas.test.js` confere a contagem de rotas do
  `PROJECT.md` e a tabela do `README.md`. **Este plano não cria nem remove rota**
  (middleware não conta), então nada deve mudar lá — se mudar, é sinal de erro.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/integration/conteudo-incompleto.test.js` | todos passam (se o arquivo existir; confirme o nome com `ls tests/integration \| grep -i incomplet`) |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — o array do gate e/ou uma checagem local nas duas rotas
- o teste de integração do gate (localize-o com
  `grep -rln "Conteúdo incompleto" tests/`)

**Fora de escopo — NÃO toque:**

- `aulasIncompletas` — a função que detecta já está certa e é usada por outros
  pontos; mudá-la muda o comportamento das quatro rotas já protegidas.
- Bloquear o export das outras etapas (`metodologia`, `pesquisa`,
  `plano-ensino`, `plano-aula`, `qualidade`, `ppc`) — elas não dependem do
  conteúdo estar completo.
- O `GET /api/download/:arquivo` (se existir no arquivo) — ele serve o que já
  está em disco; bloquear download de arquivo já gravado é outra discussão.
- A geração em si, o truncamento e o `.partial` — outros planos.

## Git workflow

- Branch: `advisor/011-gate-conteudo-incompleto`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Extrair a mensagem e a checagem para um helper reutilizável

Logo acima do `app.use([...])` de `server.js:739`, crie:

```js
/**
 * Mensagem padrão de recusa quando há aula de conteúdo incompleta (cortada por
 * limite de tokens). Centralizada para que o gate das etapas seguintes e as
 * rotas de entrega (documento final, export do conteúdo) falem a mesma coisa.
 * @param {number[]} incompletas Números das aulas incompletas (base 1).
 * @returns {string} Texto pronto para o evento SSE `error` ou para o corpo 409.
 */
function mensagemConteudoIncompleto(incompletas) {
  const lista = incompletas.map(n => String(n).padStart(2, '0')).join(', ');
  return `Conteúdo incompleto: a(s) aula(s) ${lista} foi(ram) cortada(s) por limite de tokens e não foi(ram) gravada(s) como pronta(s). ` +
    `Regenere-a(s) na Etapa 5 antes de continuar.`;
}
```

E faça o middleware existente usá-la, sem mudar o texto produzido (o teste atual
casa com esse texto; se você alterar uma vírgula, ele quebra).

**Verify**:

```bash
npm test   # Esperado: 56 suítes / 869 testes, exit 0 — texto idêntico ao anterior
```

### Passo 2: Bloquear `POST /api/finalizar-conteudo`

Dentro do handler, logo após `const sess = getSession(req, res);` e **antes** de
`const conteudo = ...`:

```js
  // O documento final é o entregável: não pode sair de um curso com aula
  // cortada. O gate de server.js:739 cobre as etapas de análise, mas não as
  // rotas de entrega — e era justamente aqui que o curso mutilado escapava.
  const incompletas = aulasIncompletas(sess);
  if (incompletas.length) {
    return res.status(409).json({ error: mensagemConteudoIncompleto(incompletas) });
  }
```

**Verify**: `grep -n "aulasIncompletas(sess)" server.js` → deve mostrar o uso no
middleware e este novo.

### Passo 3: Bloquear `POST /api/export/:step` apenas quando `step === 'conteudo'`

Dentro do handler do export, antes de montar o `.docx` (antes da linha
`const content = textMap[step];` serve), insira:

```js
  // Só o export do conteúdo depende das aulas estarem completas — exportar o
  // plano de ensino com uma aula cortada continua legítimo.
  if (step === 'conteudo') {
    const incompletas = aulasIncompletas(sess);
    if (incompletas.length) {
      return res.status(409).json({ error: mensagemConteudoIncompleto(incompletas) });
    }
  }
```

Confirme, lendo o handler, qual é o nome real da variável do parâmetro de rota
(`step`, `req.params.step` ou uma normalização dele) e use o nome correto.

**Verify**: `npm test` → exit 0.

### Passo 4: Testes

Localize o teste do gate existente:

```bash
grep -rln "Conteúdo incompleto" tests/
```

No mesmo arquivo, acrescente três casos, seguindo exatamente o jeito como os
testes vizinhos montam uma sessão com `estadoAulas` marcando uma aula
`incompleta`:

1. `POST /api/finalizar-conteudo` com aula incompleta → **409**, e a mensagem
   cita o número da aula;
2. `POST /api/export/conteudo` com aula incompleta → **409**;
3. `POST /api/export/plano-ensino` com a mesma sessão → **não** é 409
   (regressão: o bloqueio não pode vazar para as outras etapas).

O caso 3 é o que impede a correção de virar um bloqueio grande demais.

**Verify**: rode o arquivo de teste → todos passam. Depois confirme que os testes
**pegam** o bug: reverta temporariamente os Passos 2 e 3, rode (os casos 1 e 2
devem **falhar**, o 3 deve continuar passando), e restaure.

### Passo 5: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Novos testes** (3, descritos no Passo 4), no arquivo que já testa o gate.
- **Padrão a seguir**: os testes já existentes desse arquivo — eles mostram como
  montar `sess.estadoAulas` com uma aula `incompleta` sem gerar nada.
- **Verificação**: `npm test` → 56 suítes, 872 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n "mensagemConteudoIncompleto" server.js` → 3 ocorrências (definição + 2 usos) + o uso no middleware
- [ ] `npm test` exit 0, com os 3 testes novos passando
- [ ] Os testes 1 e 2 falham quando os Passos 2–3 são revertidos (verificado)
- [ ] O export de `plano-ensino` continua funcionando com aula incompleta
- [ ] `npm run lint:docs` exit 0
- [ ] Nenhum `console.*` novo em `server.js`
- [ ] `tests/unit/docs-sincronizadas.test.js` continua verde sem editar `PROJECT.md`/`README.md`
- [ ] Linha do plano 011 atualizada em `plans/README.md`

## STOP conditions

- O texto da mensagem mudar e o teste existente do gate quebrar — o Passo 1 deve
  ser puramente mecânico. Se quebrar, restaure o texto exato e reporte.
- Você concluir que o bloqueio precisa acontecer no middleware com
  `/api/export` inteiro no array — isso bloquearia o export de todas as etapas.
  Pare e reporte em vez de fazer.
- `aulasIncompletas` não existir mais ou mudar de assinatura.

## Notas de manutenção

- Toda rota nova que produza um entregável a partir de `sess.conteudo` precisa
  deste mesmo gate. O helper do Passo 1 existe para tornar isso uma linha.
- Quem revisar deve conferir o teste 3 (export de outra etapa continua passando):
  sem ele, a correção pode silenciosamente bloquear etapas legítimas.
- Se um dia o usuário precisar exportar um rascunho deliberadamente incompleto,
  o caminho é um parâmetro explícito (`?permitirIncompleto=1`) com aviso no
  documento — não remover o gate.
