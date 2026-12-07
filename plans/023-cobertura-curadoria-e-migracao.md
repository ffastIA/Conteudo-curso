# Plan 023: Cobrir a Etapa 2.5 (curadoria) e a migração legada de pastas

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- server.js tests/`

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: LOW (só acrescenta teste; nenhum código de produção muda)
- **Depends on**: none
- **Category**: tests
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

**Curadoria (Etapa 2.5)** são quatro rotas e ~300 linhas de `server.js`
(`:2659` a `:2960`), com quatro capabilities especificadas
(`openspec/specs/curadoria-extracao`, `curadoria-pesquisa-objetivos`,
`curadoria-temas`, `curadoria-ui`). Procurando por "curadoria" em `tests/`
aparece **um único** resultado — e é uma asserção estrutural de outro assunto
(`tests/integration/reconexao-sse.test.js:117`, que verifica que a rota **não**
tem heartbeat).

Ou seja: a etapa é pré-requisito obrigatório do plano de ensino, tem lote
paralelo com `Promise.all`, parse de JSON vindo do modelo, e **zero teste de
comportamento**.

**`migrarSeNecessario`** (`server.js:4788`) renomeia **todos** os `.txt` e o
`projeto.json` de um projeto legado para dentro de `scr/`. É a única função do
sistema que move arquivos do usuário em massa, roda automaticamente em
`POST /api/carregar-projeto`, e também não tem teste. Se ela errar, o usuário
perde a organização do projeto — e o `catch` só registra o erro, com os arquivos
já parcialmente movidos.

Nenhum dos dois é bug conhecido. São as duas maiores áreas do sistema sem rede
de segurança, e a próxima mudança por perto vai ser feita no escuro.

## Estado atual

As quatro rotas (confirme com `grep -n "api/curadoria" server.js`):

```
server.js:2659  app.get('/api/curadoria/extrair', …)                  (SSE)
server.js:2777  app.get('/api/curadoria/consolidar', …)               (SSE)
server.js:2845  app.post('/api/curadoria/confirmar', …)
server.js:2899  app.get('/api/curadoria/pesquisa-complementar', …)    (SSE)
```

O lote paralelo em `extrair` (`server.js:2679-2688`):

```js
    const paralelismo = Math.min(2, Math.max(1, parseInt(process.env.CONTEUDO_PARALELISMO, 10) || 1));
...
    for (let i = 0; i < achados.length; i += paralelismo) {
      if (client.disconnected) return;
      const batch = achados.slice(i, i + paralelismo);
      const resultados = await Promise.all(batch.map(async (achado) => {
```

O parse do JSON do modelo em `consolidar` (procure por `JSON.parse` entre
`:2777` e `:2845`) — é o ponto mais frágil: resposta malformada do modelo
precisa virar erro tratado, não exceção crua.

A migração (`server.js:4788-4806`), inteira:

```js
function migrarSeNecessario(slug) {
  const legacyDir = path.join(SAIDAS_ROOT, slug);
  const scrDir = path.join(SAIDAS_ROOT, slug, 'scr');
  const legacyProjetoPath = path.join(legacyDir, 'projeto.json');
  if (!fs.existsSync(legacyProjetoPath)) return;
  if (fs.existsSync(path.join(scrDir, 'projeto.json'))) return; // já migrado
  try {
    fs.mkdirSync(scrDir, { recursive: true });
    const files = fs.readdirSync(legacyDir);
    for (const file of files) {
      if (file.endsWith('.txt') || file === 'projeto.json') {
        fs.renameSync(path.join(legacyDir, file), path.join(scrDir, file));
      }
    }
    logger.info(`[migração] Projeto "${slug}" migrado para estrutura /scr`);
  } catch (err) {
    logger.error(`[migração] Erro ao migrar "${slug}":`, err.message);
  }
}
```

Quem a chama (`server.js`, em `POST /api/carregar-projeto`):

```js
  const slugLegado = path.basename(baseDir);
  if (path.dirname(baseDir) === SAIDAS_ROOT) migrarSeNecessario(slugLegado);
```

— note a guarda: só roda para projetos **dentro de `saídas/`**. Seu teste tem de
respeitar isso (ou chamar a função direto, se ela estiver exportada; confira com
`grep -n "module.exports.*migrarSeNecessario" server.js`).

Convenções e infraestrutura de teste:

- `tests/__mocks__/openai.js` substitui o cliente (via `moduleNameMapper`).
- `tests/setup-env.js` define o ambiente da suíte.
- Os testes de integração usam `supertest` e montam sessão + pasta temporária —
  copie a montagem de um arquivo existente, não invente a sua.
- `jest.config.js` tem `coverageThreshold: { global: { lines: 70 } }`.
- Nenhuma dependência npm nova.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Cobertura | `npm run test:coverage` | gate de 70%; anote o número de `server.js` |
| Lint JSDoc | `npm run lint:docs` | exit 0 |

## Escopo

**Em escopo:**

- `tests/integration/curadoria.test.js` — criar
- `tests/integration/migracao-scr.test.js` — criar (ou acrescentar ao arquivo de
  `carregar-projeto`, se existir)

**Fora de escopo — NÃO toque:**

- **Qualquer arquivo de produção.** Este plano só acrescenta teste. Se um teste
  revelar bug, **documente e reporte** — o conserto é outro plano, com sua
  própria revisão.
- Exportar funções de `server.js` só para facilitar o teste. Se
  `migrarSeNecessario` não estiver exportada, teste-a **pela rota**
  `POST /api/carregar-projeto`, que é como o usuário a aciona.
- `jest.config.js` — nem `collectCoverageFrom`, nem o threshold.
- Testar a UI da curadoria (`public/app.js`) — não há ferramenta de DOM no
  projeto.
- Reescrever o mock da OpenAI. Estenda-o apenas se for indispensável, e de forma
  aditiva.

## Git workflow

- Branch: `advisor/023-cobertura-curadoria`
- Dois commits: (1) curadoria; (2) migração.
- Não faça push nem abra PR.

## Passos

### Passo 0: Baseline de cobertura

```bash
npm run test:coverage 2>&1 | grep -E "server.js|All files"
```

Anote os números. No fim, a cobertura de `server.js` deve subir — é a medida
objetiva deste plano.

Leia também, inteiras, as quatro rotas de curadoria (`server.js:2659-2960`) e as
specs correspondentes em `openspec/specs/curadoria-*`. As specs dizem o que o
comportamento **deveria** ser; é delas que saem as asserções. Se o código
divergir de uma spec, isso é um achado — anote, não conserte.

### Passo 1: Caminho feliz da curadoria

Crie `tests/integration/curadoria.test.js`, copiando a montagem de sessão de um
arquivo de integração existente que já chega até a Etapa 2 (procure o que
monta `sess.pesquisa`). Cubra, nesta ordem:

1. **`GET /api/curadoria/extrair`** — com achados de pesquisa na sessão, emite
   `progress` por consulta e termina em `done`; o número de tópicos extraídos
   bate com o que o mock devolveu.
2. **`GET /api/curadoria/consolidar`** — produz o catálogo de temas; o resultado
   fica em `sess.catalogoTemas` (confirme o nome do campo lendo a rota).
3. **`POST /api/curadoria/confirmar`** — a seleção do usuário é persistida e é
   ela que fica valendo.
4. **`GET /api/curadoria/pesquisa-complementar`** — termina em `done` e
   acrescenta ao que já existia, sem apagar.

Use o contrato de eventos SSE do projeto nas asserções: `progress`/`error` em
`msg.message`, `warning` em `msg.text`.

**Verify**: `npx jest tests/integration/curadoria.test.js` → todos passam.

### Passo 2: Os caminhos que quebram

No mesmo arquivo:

5. **JSON malformado do modelo** em `consolidar`: o mock devolve algo que não é
   JSON válido → a rota emite evento `error` com mensagem compreensível e
   **não** derruba o processo nem vaza um stack trace para o cliente.
6. **Pré-requisito ausente**: chamar `extrair` sem pesquisa na sessão → `error`
   SSE explicando o que falta (confira na rota qual é a mensagem exata).
7. **Catálogo exigido adiante**: `GET /api/plano-ensino` sem catálogo de temas
   deve recusar — este comportamento é pré-requisito declarado da Etapa 3.
   Se já houver teste disso em outro arquivo, **não duplique**: cite-o num
   comentário e siga.

O caso 5 é o de maior valor: é o modo de falha mais provável em produção, porque
depende do modelo devolver JSON bem formado.

**Verify**: `npx jest tests/integration/curadoria.test.js` → todos passam.
Commit 1.

### Passo 3: A migração legada

Crie `tests/integration/migracao-scr.test.js`. A montagem é a parte delicada: a
migração só roda para pastas **dentro de `saídas/`**, então o teste precisa
criar um projeto legado ali. Use um nome de slug inconfundível
(`__teste_migracao_<timestamp>`) e **remova a pasta no `afterEach`**, sempre,
mesmo se o teste falhar.

Cubra:

1. **Migra**: pasta legada com `projeto.json` e três `.txt` na raiz → depois de
   `POST /api/carregar-projeto`, os quatro arquivos estão em `scr/` e nenhum
   sobrou na raiz.
2. **Idempotente**: rodar de novo não move nada e não apaga nada.
3. **Não toca em quem já está migrado**: pasta com `scr/projeto.json` fica
   intacta.
4. **Preserva o que não é `.txt`**: um `.docx` e um `.json` qualquer na raiz
   **continuam** na raiz — a função move só `.txt` e `projeto.json`, e esse
   recorte precisa estar fixado em teste.
5. **Sem `projeto.json` na raiz**: nada acontece (retorno antecipado).

O caso 4 é o que protege o usuário: é ele que garante que uma mudança futura no
filtro de arquivos não mova os entregáveis `.docx` junto.

**Verify**: `npx jest tests/integration/migracao-scr.test.js` → todos passam.
Rode duas vezes seguidas para confirmar que a limpeza funciona.
Commit 2.

### Passo 4: Conferir o ganho

```bash
npm run test:coverage 2>&1 | grep -E "server.js|All files"
```

Compare com o Passo 0 e **registre os dois números no relatório**. Se a
cobertura de `server.js` não tiver subido pelo menos alguns pontos, os testes
provavelmente não estão passando pelos caminhos que você pensa — investigue
antes de dar por concluído.

### Passo 5: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **`tests/integration/curadoria.test.js`**: 6–7 casos (4 de caminho feliz,
  2–3 de falha).
- **`tests/integration/migracao-scr.test.js`**: 5 casos.
- **Padrão a seguir**: o arquivo de integração existente que mais se aproxima da
  Etapa 2 (montagem de sessão com pesquisa) e
  `tests/integration/geracao-retomavel.test.js` (manipulação de pasta temporária).
- **Verificação**: `npm test` → 58 suítes, ~881 testes, exit 0.

## Critérios de conclusão

- [ ] `npx jest tests/integration/curadoria.test.js tests/integration/migracao-scr.test.js` → todos passam
- [ ] `npm test` exit 0
- [ ] `npm run test:coverage` com cobertura de `server.js` **maior** que o
      baseline (números no relatório)
- [ ] `git diff --stat` mostra **apenas** arquivos novos em `tests/`
- [ ] Nenhuma pasta de teste sobrou em `saídas/` depois da suíte:
      `ls saídas/ | grep __teste_migracao` → sem saída
- [ ] Rodar a suíte duas vezes seguidas dá o mesmo resultado
- [ ] Linha do plano 023 atualizada em `plans/README.md`

## STOP conditions

- **Um teste revelar bug de produção.** Documente (rota, entrada, esperado,
  obtido) e **reporte**. Não corrija: este plano não autoriza mudar produção, e
  um conserto misturado aos testes impede saber se o verde é mérito ou ajuste.
- A montagem da sessão de curadoria exigir mudar código de produção.
- O teste de migração precisar escrever fora de `saídas/<slug de teste>`.
- Um teste ficar intermitente (passa/falha alternando): investigue a limpeza
  entre casos; se não resolver em duas tentativas, remova o caso instável e
  reporte — teste intermitente é pior que teste ausente.

## Notas de manutenção

- Depois deste plano, mudança na curadoria ou na migração tem rede. Antes, não
  tinha — e a curadoria é pré-requisito obrigatório do plano de ensino, ou seja,
  uma regressão ali trava o fluxo inteiro.
- O caso "preserva o que não é `.txt`" é o mais importante do arquivo de
  migração: ele protege os `.docx` do usuário. Quem revisar deve exigir que ele
  continue lá.
- Se o plano 015 (suíte no modo de produção) já tiver sido executado, nada muda
  aqui: a curadoria não depende de `CONTEUDO_MODO`.
- Fica de fora, e vale registrar como próximo passo: a UI da curadoria em
  `public/app.js` continua sem cobertura — exigiria uma ferramenta de DOM que o
  projeto não tem (e que seria dependência nova).
