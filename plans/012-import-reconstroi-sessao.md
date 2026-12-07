# Plan 012: Import de aula não atualiza o curso em memória nem o estado da aula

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
- **Effort**: M
- **Risk**: MEDIUM
- **Depends on**: nenhum obrigatório. Fica mais fácil de testar depois do plano
  015 (modo `secoes` nos testes), mas não depende dele.
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O usuário pode editar uma aula fora do sistema e reimportá-la (`POST /api/salvar-stage`
com `stage = aula07_conteudo`). O import grava o `.txt`, regenera o `.docx` e
atualiza `sess.conteudoPorAula[6].texto` — e **para por aí**. Duas coisas não
acontecem:

1. **`sess.conteudo` não é reconstruído.** É dele que saem o
   `conteudo_final.docx` (`POST /api/finalizar-conteudo`) e o export da Etapa 5
   (`textMap.conteudo`). Então o entregável final continua com o texto **antigo**
   da aula editada. O usuário vê a aula nova na tela, abre o `.docx` e encontra a
   velha — sem nenhum aviso.

2. **`estadoAulas` não é tocado.** Se a aula estava `incompleta`, continua
   `incompleta` depois de o usuário importar a versão corrigida: as Etapas 5★/6/7
   seguem bloqueadas, e `aulaJaCompleta` continua mandando regerar a aula que o
   usuário acabou de consertar à mão.

O resultado é que o caminho "edite fora e reimporte" — que existe e está na
interface — não funciona de verdade para conteúdo de aula.

## Estado atual

O que o import faz hoje (`server.js:5118-5123`):

```js
    // Atualiza sessão
    const { sessField } = allStages[stage];
    if (sessField) {
      sess[sessField] = texto;
    } else if (/^aula(\d{2})_conteudo$/.test(stage)) {
      const idx = parseInt(stage.match(/^aula(\d{2})/)[1], 10) - 1;
      if (sess.conteudoPorAula?.[idx]) sess.conteudoPorAula[idx].texto = texto;
    }
```

O padrão de reconstrução que já existe no projeto, em `/api/carregar-projeto`
(`server.js:4983-4988`) — é exatamente a montagem que você deve reutilizar:

```js
  // Reconstrói sess.conteudo a partir dos arquivos individuais de aula (conteudo.txt não é mais gerado)
  if (!sess.conteudo && sess.conteudoPorAula?.length) {
    sess.conteudo = sess.conteudoPorAula.map((a, i) =>
      `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${a.titulo}\n\n${a.texto || ''}`
    ).join('');
  }
```

Repare no `if (!sess.conteudo ...)`: ali a reconstrução é **lazy** e só roda
quando o campo está vazio. No import, ao contrário, ela precisa rodar **sempre**,
porque o objetivo é justamente sobrescrever um valor que já existe.

O formato de `estadoAulas` que a geração grava (`server.js:4650-4659`):

```js
        sess.estadoAulas[numero] = {
          estado, modo: resultado.modo, palavras: resultado.palavras, finishReason: resultado.finishReason,
          completionTokens: resultado.completionTokens, continuacoes: resultado.continuacoes, motivos: resultado.motivos,
          secoes: resultado.secoes?.map(s => ({ titulo: s.titulo, palavras: conteudoSecoes.contarPalavras(s.texto), meta: s.meta })),
          dossie: dossie.modo === 'nenhum' ? undefined : { modo: dossie.modo, fontes: dossie.fontes },
          citacoes: citacoes || undefined,
          assinatura: assinaturaAula(sess, aula),
          geradoEm: new Date().toISOString()
        };
```

Quem consome esse estado (`server.js:4085-4090`):

```js
function aulaJaCompleta(sess, aula, i) {
  const numero = String(i + 1).padStart(2, '0');
  const e = sess.estadoAulas?.[numero];
  return !!e && ['completa', 'curta'].includes(e.estado) && e.assinatura === assinaturaAula(sess, aula) &&
    !!readMemory(sess, `aula${numero}_conteudo`).trim();
}
```

— ou seja, para o sistema aceitar a aula importada como pronta, o estado precisa
de `estado` em `completa`/`curta` **e** de `assinatura` igual a
`assinaturaAula(sess, aula)`.

E quem consome `sess.conteudo` (`server.js:5159` e `server.js:6135`):

```js
    conteudo: sess.conteudo,
...
  const conteudo = sess.conteudo || readMemory(sess, 'conteudo');
```

Convenções do repo:

- `server.js` **não pode usar `console.*`** — use `logger.warn`/`logger.error`.
- JSDoc em português em toda função nova. Nenhuma dependência npm nova.
- `saveProject(sess, ...)` é quem persiste `projeto.json`; o import já o chama.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/integration/importar.test.js` (confirme o nome com `ls tests/integration \| grep -iE "import\|salvar"`) | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — o bloco "Atualiza sessão" de `POST /api/salvar-stage`, mais um
  helper de reconstrução extraído
- o teste de integração do import (localize com
  `grep -rln "salvar-stage" tests/`)

**Fora de escopo — NÃO toque:**

- A detecção de stage do `.docx` (`POST /api/importar`) — outro handler, outro problema.
- A sincronização do `.docx` no import (já funciona; é o bloco logo acima).
- `aulaJaCompleta` e `assinaturaAula` — você vai **usar** essas funções, não mudá-las.
- A reconstrução lazy em `/api/carregar-projeto` — ela está correta para o caso dela.
- Reavaliar a completude do texto importado com `conteudoSecoes.verificarCompletude`
  — tentador, mas o texto importado não tem o roteiro de seções da geração; ver
  "Notas de manutenção". Marque como `completa` e pronto.

## Git workflow

- Branch: `advisor/012-import-reconstroi-sessao`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Extrair a reconstrução de `sess.conteudo` para um helper

Acima de `/api/carregar-projeto` (ou perto dos outros helpers de sessão), crie:

```js
/**
 * Remonta `sess.conteudo` a partir das aulas individuais — é esse campo que
 * alimenta o documento final (`/api/finalizar-conteudo`) e o export da Etapa 5.
 * Sempre sobrescreve: use quando o texto de alguma aula mudou.
 * @param {Object} sess Sessão do curso.
 * @returns {void}
 * @example
 * sess.conteudoPorAula[6].texto = textoEditado;
 * remontarConteudo(sess); // o .docx final passa a sair com a aula 7 editada
 */
function remontarConteudo(sess) {
  if (!sess.conteudoPorAula?.length) return;
  sess.conteudo = sess.conteudoPorAula.map((a, i) =>
    `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${a.titulo}\n\n${a.texto || ''}`
  ).join('');
}
```

Faça `/api/carregar-projeto` usar o helper, **preservando** o `if (!sess.conteudo ...)`
de lá (lá a reconstrução é lazy de propósito — só quando o campo está vazio):

```js
  if (!sess.conteudo && sess.conteudoPorAula?.length) remontarConteudo(sess);
```

**Verify**:

```bash
npm test          # Esperado: 56 suítes / 869 testes, exit 0 — nada muda de comportamento ainda
npm run lint:docs # exit 0
```

### Passo 2: Reconstruir o curso e marcar a aula como pronta no import

Substitua o bloco de `server.js:5118-5123` por:

```js
    // Atualiza sessão
    const { sessField } = allStages[stage];
    if (sessField) {
      sess[sessField] = texto;
    } else if (/^aula(\d{2})_conteudo$/.test(stage)) {
      const numero = stage.match(/^aula(\d{2})/)[1];
      const idx = parseInt(numero, 10) - 1;
      if (sess.conteudoPorAula?.[idx]) {
        sess.conteudoPorAula[idx].texto = texto;
        // Sem isto, o conteudo_final.docx e o export da Etapa 5 continuariam
        // saindo com o texto ANTIGO desta aula: eles leem sess.conteudo, não
        // sess.conteudoPorAula.
        remontarConteudo(sess);
        // O usuário importou a aula por inteiro: ela deixa de estar incompleta.
        // Sem a assinatura atual, aulaJaCompleta ignoraria o import e mandaria
        // regerar a aula que acabou de ser consertada à mão.
        sess.estadoAulas = sess.estadoAulas || {};
        sess.estadoAulas[numero] = {
          estado: 'completa',
          fonte: 'usuario',
          palavras: texto.trim().split(/\s+/).filter(Boolean).length,
          assinatura: assinaturaAula(sess, sess.conteudoPorAula[idx]),
          geradoEm: new Date().toISOString()
        };
      }
    }
```

Note o `fonte: 'usuario'`: distingue no `projeto.json` o que foi gerado do que
foi importado, no mesmo espírito do `saveProject(sess, { ..., fonte: 'usuario' })`
que o handler já faz.

**Verify**:

```bash
grep -n "remontarConteudo" server.js   # Esperado: definição + 2 usos
npm test                                # Esperado: exit 0
```

### Passo 3: Testes

Localize o teste do import (`grep -rln "salvar-stage" tests/`) e acrescente:

1. **O documento final reflete o import**: monte uma sessão com 2 aulas e
   `sess.conteudo` já preenchido; importe `aula02_conteudo` com um texto que
   contenha um marcador único (ex.: `TEXTO-IMPORTADO-XYZ`); depois chame
   `POST /api/finalizar-conteudo` e afirme que `conteudo_final.txt` contém o
   marcador. **Este é o teste que prova o bug.**
2. **A aula importada deixa de bloquear**: marque a aula 2 como
   `incompleta` em `sess.estadoAulas` antes do import; depois do import, afirme
   que `sess.estadoAulas['02'].estado === 'completa'` e que
   `POST /api/finalizar-conteudo` **não** responde 409 (o gate do plano 011, se
   já estiver aplicado; se não estiver, basta a primeira asserção).
3. **Regressão de import de outra etapa**: importar `plano-ensino` não altera
   `sess.conteudo` nem `estadoAulas`.

**Verify**: rode o arquivo → todos passam. Depois confirme que o teste 1 **pega**
o bug: reverta temporariamente o `remontarConteudo(sess)` do Passo 2, rode (deve
**falhar**), e restaure.

### Passo 4: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Novos testes** (3, descritos no Passo 3), no arquivo de integração do import.
- **Padrão a seguir**: os testes já existentes desse arquivo (montagem de sessão
  e diretório do projeto) e `tests/integration/avaliacao-integral.test.js` para
  asserções sobre arquivos gravados.
- **Verificação**: `npm test` → 56 suítes, 872 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n "remontarConteudo" server.js` → definição + uso em
      `/api/carregar-projeto` + uso no import
- [ ] `npm test` exit 0, com os 3 testes novos passando
- [ ] O teste 1 falha quando o `remontarConteudo(sess)` do import é revertido (verificado)
- [ ] `npm run lint:docs` exit 0
- [ ] Nenhum `console.*` novo em `server.js`
- [ ] `git diff --stat` mostra apenas `server.js` e o arquivo de teste
- [ ] Linha do plano 012 atualizada em `plans/README.md`

## STOP conditions

- `assinaturaAula` exigir um objeto de aula com campos que
  `sess.conteudoPorAula[idx]` não tem. Leia as duas estruturas antes de assumir
  que são compatíveis (em `/api/conteudo` a assinatura é calculada sobre o objeto
  de `sess.aulas`; confirme que `conteudoPorAula` carrega `titulo`, `modulo` e
  `objetivos` — o `{ ...aula, texto }` de `server.js:4979` indica que sim). Se
  não for, use `sess.aulas[idx]` e diga isso no relatório.
- O `if (!sess.conteudo ...)` de `/api/carregar-projeto` deixar de existir.
- Algum teste existente depender de o import **não** mexer em `estadoAulas` —
  leia-o e reporte; não o ajuste.
- Você concluir que o texto importado deveria passar por
  `verificarCompletude` — isso está explicitamente fora de escopo. Reporte a
  ideia em vez de implementá-la.

## Notas de manutenção

- Marcar a aula importada como `completa` é uma decisão de confiança: o sistema
  acredita no usuário. Se um dia o import passar a validar o texto, o lugar é
  aqui, e a decisão deve ser registrada numa change OpenSpec — `verificarCompletude`
  espera o roteiro de seções da geração, que o texto importado não traz.
- Quem revisar deve conferir as duas metades: `sess.conteudo` remontado **e**
  `estadoAulas` atualizado. Corrigir só a primeira deixa a aula bloqueando as
  etapas seguintes; só a segunda entrega o `.docx` com o texto antigo.
- Se o plano 011 (gate no documento final) já tiver sido aplicado, os dois se
  reforçam: o gate recusa o curso incompleto, e o import é o caminho de conserto.
