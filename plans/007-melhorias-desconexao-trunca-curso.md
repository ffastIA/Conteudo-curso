# Plan 007: Impedir que uma desconexão na Etapa 6 trunque o curso em memória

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

`GET /api/aplicar-melhorias/confirmar` (Etapa 6) reescreve o curso aula a aula.
O laço interrompe corretamente quando o cliente desconecta — mas logo depois do
laço o código sobrescreve o curso inteiro em memória com **apenas as aulas que
deram tempo de rodar**. Fechar a aba na aula 3 de 10 deixa `sess.conteudo` com
3 aulas.

A partir daí nada repara: `restoreConteudoPorAula` retorna cedo porque o campo
não está vazio, e os dois caminhos que produzem o entregável final
(`/api/finalizar-conteudo` e `POST /api/export/conteudo`) leem `sess.conteudo`.
O usuário recebe um `conteudo_final.docx` com o curso mutilado, sem nenhum aviso.
A fase de realinhamento, que roda logo em seguida, também reescreve o
`plano_de_aula` a partir desse estado parcial.

A rota irmã `/api/revisao-qualidade` já faz a coisa certa uma rota acima. Este
plano copia esse comportamento. Nada é perdido ao abortar: cada aula já foi
persistida em disco incrementalmente dentro do laço.

## Estado atual

- `server.js` — Express + 37 rotas. Trechos relevantes abaixo.

Entrada do laço, aula a aula (`server.js:5664-5665`):

```js
    for (let i = 0; i < aulas.length; i++) {
      if (client.disconnected) break;
      governanca.aplicarDegradacao(sess); // perfil só muda entre aulas
```

Persistência por aula, **dentro** do laço (`server.js:5916-5917`) — é o que
garante que abortar não perde trabalho:

```js
      const numero = String(i + 1).padStart(2, '0');
      await persistStage(sess, `aula${numero}_conteudo`, `Conteúdo — Aula ${i + 1}: ${aula.titulo}`, textoMesclado);
    }
```

O bug, logo depois do fechamento do laço (`server.js:5920-5921`):

```js
    sess.conteudoPorAula = novasPorAula;
    sess.conteudo = fullText;

    // ── Fase de realinhamento: sincroniza o plano de aula com o conteúdo ─────
```

O padrão correto, que já existe na rota irmã (`server.js:5379`):

```js
      resumosMelhoriasPorAula.push(extractResumoMelhorias(texto));
    }
    if (client.disconnected) return;

    notasPorAula.sort((a, b) => a.numero - b.numero);
```

Por que o `break` é alcançável sem exceção: o `catch` do portão de score em
`server.js:5875-5879` engole um abort (define `aceita = false`) em vez de
relançar, então a iteração seguinte cai no `break` por caminho normal.

Consumidores do estado truncado, para você entender o alcance:

- `server.js:6135` — `POST /api/finalizar-conteudo` lê `sess.conteudo`
- `server.js:5159` — `POST /api/export/:step` com `step = 'conteudo'`
- `server.js:1653` — `restoreConteudoPorAula` retorna cedo se `sess.conteudoPorAula` não estiver vazio

Convenções do repo que se aplicam:

- `server.js` **não pode usar `console.*`** — use `logger.warn` / `logger.error`.
  Isso é enforçado por `tests/integration/custo-logs.test.js:191`.
- Comentário e JSDoc em português. Commits em português.
- Nenhuma dependência npm nova.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/integration/avaliacao-integral.test.js` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — somente o trecho de `/api/aplicar-melhorias/confirmar` descrito nos passos
- `tests/integration/avaliacao-integral.test.js` — teste novo

**Fora de escopo — NÃO toque:**

- A lógica de merge, score ou rubrica dentro do laço — este plano não muda o que
  cada aula faz, só o que acontece **depois** do laço quando ele foi interrompido.
- `restoreConteudoPorAula` (`server.js:1653`) — mudar o retorno antecipado dele
  parece resolver o mesmo problema e cria outro (reconstruir estado bom por cima
  de estado bom, em todo request).
- `/api/revisao-qualidade` — já está correta; é a referência, não o alvo.
- Os outros furos do mesmo tema (`/api/finalizar-conteudo` sem gate) — são do plano 011.

## Git workflow

- Branch: `advisor/007-melhorias-desconexao`
- Um commit, mensagem em português. Exemplo do histórico:
  `Corrige retomada após restart e adiciona relatório pós-geração`
- Não faça push nem abra PR.

## Passos

### Passo 1: Devolver o controle antes de sobrescrever o estado da sessão

Em `server.js`, imediatamente antes de `sess.conteudoPorAula = novasPorAula;`
(hoje linha 5920), insira:

```js
    // Desconexão no meio do ciclo: o laço saiu por `break` com só parte das aulas
    // reescritas. Sobrescrever a sessão aqui deixaria `sess.conteudo` com um curso
    // mutilado que nada repara (restoreConteudoPorAula volta cedo com o campo não
    // vazio), e é dele que saem o conteudo_final.docx e o export da Etapa 5.
    // Cada aula já foi persistida em disco dentro do laço: abortar não perde nada.
    // Mesmo tratamento de /api/revisao-qualidade (server.js:5379).
    if (client.disconnected) return;
```

Não mexa em mais nada: o `finally` da rota já chama `pararPing()` e `res.end()`.

**Verify**:

```bash
grep -n "if (client.disconnected) return;" server.js | wc -l
# Esperado: pelo menos 3 ocorrências (revisao-qualidade, conteudo e a nova)
npm test
# Esperado: 56 suítes / 869 testes, exit 0 — nenhuma regressão
```

### Passo 2: Provar que o estado não é mais sobrescrito

Acrescente um teste em `tests/integration/avaliacao-integral.test.js`.

**Tente primeiro o teste comportamental**: dispare a rota, aborte a requisição no
meio (o helper de SSE do arquivo já existe — leia o topo do arquivo e reutilize),
e afirme que `sess.conteudoPorAula` continua com o número original de aulas.

**Se o abort no meio do stream não for determinístico** com o mock da OpenAI —
e provavelmente não será; há precedente documentado em
`tests/integration/sse.test.js` e em `tests/integration/reconexao-sse.test.js:135-137` —
use a verificação estrutural, no mesmo formato já adotado pelo repo:

```js
test('o ciclo de melhorias devolve o controle antes de sobrescrever a sessão', () => {
  const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
  const inicio = FONTE.indexOf("app.get('/api/aplicar-melhorias/confirmar'");
  const trecho = FONTE.slice(inicio, FONTE.indexOf('sess.conteudoPorAula = novasPorAula', inicio));
  // A última checagem de desconexão antes da sobrescrita precisa ser um `return`,
  // não um `break`: o `break` só sai do laço e deixa a sobrescrita acontecer.
  const ultima = trecho.lastIndexOf('if (client.disconnected)');
  expect(trecho.slice(ultima, ultima + 60)).toContain('return;');
});
```

Escreva no comentário do teste **por que** ele é estrutural, como fazem os testes
vizinhos — um leitor futuro precisa saber que não é preguiça.

**Verify**: `npx jest tests/integration/avaliacao-integral.test.js` → todos passam,
com 1 teste a mais. Depois, confirme que o teste **pega** o bug: troque
temporariamente seu `return;` de volta por `break;`, rode o teste (deve **falhar**),
e restaure o `return;`.

### Passo 3: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Novo teste**: em `tests/integration/avaliacao-integral.test.js` — desconexão
  no meio do ciclo não reduz `sess.conteudoPorAula` / não sobrescreve `sess.conteudo`.
- **Padrão a seguir**: os testes do próprio arquivo para o caminho comportamental
  (`avaliacao-integral.test.js:272,292` já afirmam sobre o `.txt` reescrito); para
  o caminho estrutural, `tests/integration/reconexao-sse.test.js:138-146`.
- **Verificação**: `npm test` → 56 suítes, 870 testes, exit 0.

## Critérios de conclusão

- [ ] `npm test` exit 0, com o teste novo passando
- [ ] O teste novo falha quando o `return` é revertido para `break` (verificado no Passo 2)
- [ ] `npm run lint:docs` exit 0
- [ ] `git diff --stat` mostra apenas `server.js` e `tests/integration/avaliacao-integral.test.js`
- [ ] Nenhum `console.log`/`console.error` novo em `server.js`
- [ ] Linha do plano 007 atualizada em `plans/README.md`

## STOP conditions

- O trecho `sess.conteudoPorAula = novasPorAula;` não existir mais, ou já estiver
  precedido de uma checagem de desconexão — o bug foi corrigido por outra via.
- `npm test` ficar vermelho depois do Passo 1: significa que algum teste **depende**
  de a sessão ser sobrescrita mesmo após desconexão. Não ajuste o teste para
  passar — reporte, porque isso contradiz a premissa do plano.
- Você concluir que a correção exige mexer em `restoreConteudoPorAula` ou no merge.

## Notas de manutenção

- Se um dia a Etapa 6 ganhar retomada (hoje não tem — ver plano de direção A no
  índice), esta linha vira o ponto onde decidir entre "descartar o parcial" e
  "persistir progresso parcial com marcação". Hoje descartar é o correto porque
  não existe estado de ciclo parcial no `projeto.json`.
- Quem revisar deve conferir que o `return` ficou **antes** das duas atribuições
  e **antes** da fase de realinhamento, não no meio delas.
