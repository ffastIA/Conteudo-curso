# Plan 017: Comparar o texto inteiro ao decidir se a aula mudou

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
- **Risk**: MEDIUM (muda um limiar que governa decisões automáticas)
- **Depends on**: plano 015 (sem ele, o teste comportamental da Etapa 6 é frágil)
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

`textSimilarity(a, b)` compara apenas as **primeiras 120 palavras** de cada
texto. Isso é razoável para o que a função foi escrita: detectar aulas
duplicadas entre si.

Mas ela virou também o **detector de "esta aula mudou"** na Etapa 6. E aí a
truncagem inverte o resultado: uma aula de 3.000 palavras cuja introdução
permaneceu igual e cujo corpo inteiro foi reescrito tem similaridade ≈ 1,00.
Consequências encadeadas:

- o usuário vê "conteúdo pouco alterado (100% similar ao original) — verifique
  se as observações foram aplicadas", quando na verdade quase tudo mudou;
- a aula fica **fora** da lista `alteradas` (`similaridade <= 0.90`), e o
  realinhamento do plano de aula não acontece para ela — o plano continua
  descrevendo o conteúdo antigo.

O comentário do código deixa claro que esse filtro é deliberado e importante:
"sem mudança real de conteúdo, o plano deve permanecer intocado para aquela
aula". A intenção está certa; o detector é que mede a coisa errada.

## Estado atual

A função (`server.js:1300-1314`), com o `.slice(0, 120)` destacado:

```js
function textSimilarity(a, b) {
  const words = s => (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .slice(0, 120);
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  if (!wa.size || !wb.size) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size);
}
```

(No arquivo, o `replace` da linha 3 traz os caracteres combinantes literais;
não os reescreva — mexa só no `.slice`.)

Os seis usos, que **não** são todos a mesma coisa:

```
server.js:1211   const similaridade = textSimilarity(corpoAntigo, corpoSanitizado);
server.js:5287   const sim = textSimilarity(aula.texto, aulas[j].texto);
server.js:5504   const simObs = textSimilarity(novasObsText, obsAntText);
server.js:5825   (max, outro) => Math.max(max, textSimilarity(texto1, outro)), 0
server.js:5895   const similaridade = textSimilarity(textoAntigo || '', textoMesclado);
server.js:5995   const similaridadePlano = textSimilarity(planoAntigoSemHeading, corpo);
```

- `:5287` e `:5825` — **duplicação entre aulas diferentes**. É o uso original;
  as primeiras 120 palavras são um proxy barato e aceitável. **Não mexa.**
- `:5504` — comparação de listas de observações (textos curtos). **Não mexa.**
- `:5895` e `:5995` — **mesma aula, antes × depois**. É aqui que a truncagem
  mente. São os alvos deste plano.
- `:1211` — leia o contexto e decida: se também for "mesmo texto, antes ×
  depois", é alvo; se for outra coisa, não é. Registre a decisão no relatório.

O consumo do resultado (`server.js:5897-5899` e `:5944`):

```js
      if (similaridade > 0.90) {
        send(res, { type: 'progress', message: `Aula ${i + 1}: conteúdo pouco alterado (${Math.round(similaridade * 100)}% similar ao original) — verifique se as observações foram aplicadas` });
      }
...
      const alteradas = metricasPorAula.filter(m => m.similaridade <= 0.90);
```

Note também o denominador: `common / Math.min(wa.size, wb.size)`. Com textos de
tamanhos muito diferentes isso tende a superestimar a similaridade (um texto
curto contido num longo dá 1,00). Com a truncagem removida, esse efeito fica
**mais** visível, não menos — está em "Notas de manutenção".

Convenções do repo:

- JSDoc em português; assinatura mudou ⇒ JSDoc atualizado.
- `server.js` sem `console.*`. Nenhuma dependência npm nova.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/integration/avaliacao-integral.test.js` | todos passam |
| Unitários de similaridade | `grep -rln "textSimilarity" tests/` e rodar o que achar | — |
| Lint JSDoc | `npm run lint:docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — `textSimilarity` (parâmetro novo) e os dois (ou três) chamadores
  de "antes × depois"
- testes: um unitário novo para a função e um de integração para a Etapa 6

**Fora de escopo — NÃO toque:**

- Os chamadores de detecção de duplicação (`:5287`, `:5825`) e o de observações
  (`:5504`) — o comportamento deles **não pode mudar**. Há um teste de duplicação
  entre aulas; ele é a sua prova de que você não os afetou.
- Trocar o algoritmo por outro (Jaccard, cosseno, diff de linhas) — tentador e
  fora de escopo. A mudança mínima que corrige o bug é não truncar.
- O limiar `0.90` dos usos de duplicação.
- A lógica de realinhamento em si.

## Git workflow

- Branch: `advisor/017-similaridade-texto-inteiro`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Medir antes de mudar

Escreva um script temporário **fora do repositório** (use o diretório de
scratchpad da sua sessão, nunca `plans/` nem a árvore do projeto) que:

1. carregue dois textos de aula reais — se houver fixtures em `tests/`, use-as;
   senão, construa dois textos de ~600 palavras com a mesma introdução de 150
   palavras e corpos completamente diferentes;
2. imprima a similaridade com `.slice(0, 120)` e sem o slice.

Anote os dois números no relatório. É essa diferença que justifica a mudança e
que vai orientar o limiar.

### Passo 2: Parametrizar o limite, sem mudar o padrão

Em `server.js:1300`, mude a assinatura:

```js
/**
 * Similaridade entre dois textos pela interseção de palavras significativas.
 * Por padrão compara só as primeiras 120 palavras — barato e suficiente para
 * detectar duplicação ENTRE aulas. Para comparar a MESMA aula antes e depois de
 * uma reescrita, passe `limite: 0` (texto inteiro): com a truncagem, uma aula
 * que manteve a introdução e reescreveu todo o corpo aparece como 100% igual.
 * @param {string} a
 * @param {string} b
 * @param {{limite: (number|undefined)}} [opcoes] `limite` = nº máximo de palavras comparadas; 0 = sem limite.
 * @returns {number} Similaridade de 0 a 1.
 * @example
 * textSimilarity(aulaA, aulaB);                 // duplicação entre aulas (120 palavras)
 * textSimilarity(antes, depois, { limite: 0 }); // "esta aula mudou?" (texto inteiro)
 */
function textSimilarity(a, b, { limite = 120 } = {}) {
```

e, dentro de `words`, troque `.slice(0, 120)` por:

```js
    .slice(0, limite > 0 ? limite : Infinity);
```

Como o padrão não muda, **nenhum chamador atual muda de comportamento** neste
passo.

**Verify**:

```bash
npm test          # Esperado: 56 suítes / 869 testes, exit 0 — nada mudou ainda
npm run lint:docs # exit 0
```

### Passo 3: Usar o texto inteiro onde a pergunta é "mudou?"

Em `server.js:5895`:

```js
      // Texto inteiro: com o limite padrão de 120 palavras, uma aula que manteve
      // a introdução e reescreveu todo o corpo apareceria como ~100% similar e
      // ficaria de fora de `alteradas` — o plano de aula não seria realinhado.
      const similaridade = textSimilarity(textoAntigo || '', textoMesclado, { limite: 0 });
```

Em `server.js:5995`, o mesmo para `similaridadePlano`.

Se você concluiu no "Estado atual" que `:1211` também é antes × depois, aplique
lá também — e diga isso no relatório.

**Verify**: `npm test` → exit 0. Se algum teste de Etapa 6 falhar aqui, leia-o
com atenção: pode ser um teste que, sem perceber, dependia da similaridade
inflada. Veja as STOP conditions.

### Passo 4: Conferir o limiar

Com o texto inteiro, os valores de similaridade caem. Os dois consumidores do
limiar `0.90`:

- o aviso "conteúdo pouco alterado" — agora só dispara quando o texto realmente
  mudou pouco, que é o comportamento desejado;
- o filtro `alteradas` — agora inclui as aulas que de fato mudaram.

Com os números do Passo 1 em mãos, confirme que `0.90` continua separando
"praticamente igual" de "mudou de verdade" **nos dados que você mediu**. Se
estiver claramente fora de lugar (por exemplo: duas versões quase idênticas
dando 0,70), **não ajuste o número por conta própria** — reporte a medição e
pare. Calibrar limiar é decisão do dono do projeto.

Documente a verificação num comentário acima de `const alteradas = ...`:

```js
      // Limiar 0.90 sobre a similaridade de TEXTO INTEIRO (ver textSimilarity):
      // antes era sobre as primeiras 120 palavras, o que deixava passar por
      // "inalterada" uma aula com o corpo todo reescrito.
```

### Passo 5: Testes

**Unitário** — crie ou estenda o arquivo que já testa `textSimilarity`
(`grep -rln "textSimilarity" tests/`). Se não houver, crie
`tests/unit/text-similarity.test.js` seguindo a forma dos outros unitários:

```js
test('com o limite padrão, corpo reescrito passa despercebido', () => {
  const intro = 'palavras significativas da introducao '.repeat(40);
  const a = intro + 'alfa beta gama delta epsilon '.repeat(40);
  const b = intro + 'zeta eta teta iota kappa '.repeat(40);
  expect(textSimilarity(a, b)).toBeGreaterThan(0.9);          // o bug, documentado
  expect(textSimilarity(a, b, { limite: 0 })).toBeLessThan(0.9); // a correção
});

test('textos realmente iguais continuam ~1 nos dois modos', () => {
  const t = 'conteudo pedagogico identico em ambos '.repeat(60);
  expect(textSimilarity(t, t, { limite: 0 })).toBeCloseTo(1, 2);
});
```

Confirme como `textSimilarity` é alcançável a partir do teste (`server.js`
exporta algumas funções no fim do arquivo — procure por `module.exports`). Se
**não** estiver exportada, **não a exporte só para testar**: faça a verificação
dentro de um teste de integração da Etapa 6 e diga isso no relatório.

**Integração** — em `tests/integration/avaliacao-integral.test.js`: um ciclo de
melhorias em que o mock devolve uma aula com a mesma introdução e corpo
diferente deve classificar a aula como **alterada** (e, por consequência,
disparar o realinhamento do plano). Este teste é muito mais fácil depois do
plano 015; se você o estiver executando antes, e a montagem não for viável,
registre isso explicitamente em vez de escrever um teste fraco.

**Verify**: `npm test` → exit 0 com os testes novos passando; e confirme que o
unitário **pega** o bug (reverta o Passo 3, o teste de integração deve falhar).

### Passo 6: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Unitário novo** (2 casos): a truncagem esconde a reescrita; sem limite, não
  esconde. O primeiro caso **documenta o comportamento legado de propósito** —
  deixe isso escrito no teste, senão alguém o "corrige" depois.
- **Integração** (1 caso): a aula com corpo reescrito entra em `alteradas`.
- **Padrão a seguir**: os unitários puros de `tests/unit/` e
  `tests/integration/avaliacao-integral.test.js`.
- **Verificação**: `npm test` → 56+ suítes, 872 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n "slice(0, limite" server.js` → 1 ocorrência
- [ ] `grep -n "textSimilarity(.*limite: 0" server.js` → 2 (ou 3, se `:1211` entrou)
- [ ] Os usos de duplicação (`:5287`, `:5825`) e de observações (`:5504`)
      continuam **sem** opções
- [ ] `npm test` exit 0 com os testes novos
- [ ] O teste de integração falha quando o Passo 3 é revertido (verificado)
- [ ] `npm run lint:docs` exit 0
- [ ] Os números do Passo 1 (com e sem truncagem) estão no relatório
- [ ] Linha do plano 017 atualizada em `plans/README.md`

## STOP conditions

- Algum teste existente de duplicação entre aulas mudar de resultado: você mexeu
  num chamador fora de escopo. Reverta e reporte.
- A medição do Passo 4 indicar que `0.90` precisa mudar — **reporte, não ajuste**.
- `textSimilarity` não estar exportada e você sentir vontade de exportá-la só
  para o teste: não faça; use o caminho de integração.
- Algum teste de Etapa 6 passar a falhar de um jeito que só se resolve
  enfraquecendo a asserção.

## Notas de manutenção

- Sobra um viés conhecido: o denominador `Math.min(wa.size, wb.size)` faz um
  texto curto contido num longo pontuar 1,00. Isso fica **mais** perceptível sem
  a truncagem. Se aparecer um falso "não mudou" com textos de tamanhos bem
  diferentes, é por aqui — e a correção (denominador pela união, isto é Jaccard)
  muda todos os limiares de uma vez, então merece plano próprio.
- Quem revisar deve conferir **quais** chamadores receberam `{ limite: 0 }`: a
  correção certa é cirúrgica. Aplicá-la a todos reintroduz o problema do outro
  lado (duplicação entre aulas ficaria cara e mais ruidosa).
- O limiar `0.90` passa a significar outra coisa depois desta mudança. O
  comentário do Passo 4 existe para que a próxima pessoa saiba disso.
