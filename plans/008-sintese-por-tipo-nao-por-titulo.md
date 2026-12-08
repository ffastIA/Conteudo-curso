# Plan 008: Reconhecer a seção de síntese pelo `tipo`, não pelo título

> **ATENÇÃO (2026-12-08)**: `distribuirMetaPalavras`, citada neste plano, foi
> substituída por `metasPorSecao` na troca do dimensionamento por duração pelo
> dimensionamento por objetivo. A função nova já resolve o peso por
> `tipoDaSecao` em vez de por título — que era metade do que este plano
> propunha, e inclui agora o quadro sinótico. Reavalie o escopo antes de
> executar: provavelmente restou só o ponto de `ehSintese` em
> `verificarCompletude`.

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- conteudo-secoes.js`
> Se o arquivo mudou desde este plano, compare os trechos de "Estado atual" com
> o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (fica mais seguro depois do plano 015, que põe o caminho `secoes` nos testes)
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O módulo `conteudo-secoes.js` declara `tipoDaSecao()` como "fonte única para todo
o sistema" — é ele que decide se uma seção é síntese, quadro sinótico ou conteúdo,
olhando primeiro o campo `tipo` que o modelo devolve e só depois o título. A
change `secao-como-parte-da-aula` estabeleceu essa invariante.

Dois pontos do mesmo arquivo não a respeitam: olham só o título. Quando o modelo
devolve `{"titulo": "Consolidação Final", "tipo": "sintese"}` — perfeitamente
válido pelo contrato do roteiro, e o parser até move a seção para o fim — a
verificação de completude conclui que "a síntese não está no final da aula",
marca a aula inteira como `incompleta`, o texto vai só para `.partial.txt`, o
`.txt` oficial nunca é escrito, e as Etapas 5★/6/7 ficam bloqueadas até o usuário
regerar a aula e torcer para o modelo escolher outro título. O mesmo descuido faz
a seção receber a cota cheia de palavras em vez da cota reduzida de síntese, o
que ainda a marca como "curta".

É uma aula inteira de geração jogada fora por causa de uma escolha de título.

## Estado atual

- `conteudo-secoes.js` — geração do conteúdo por seções; roteiro, metas de
  palavras e verificação de completude.

A fonte única declarada (`conteudo-secoes.js:68-80`):

```js
function tipoDaSecao(secao) {
  const tipo = norm(secao?.tipo);
  if (tipo === 'sinotico') return 'sinótico';
  if (tipo === 'sintese') return 'sintese';
  const titulo = secao?.titulo;
  if (ehSinotico(titulo)) return 'sinótico';
  if (ehSintese(titulo)) return 'sintese';
  return 'conteudo';
}
```

O helper que só vê o título (`conteudo-secoes.js:42`):

```js
const ehSintese = (titulo) => norm(titulo).includes('sintese');
```

O parser **já** grava o tipo resolvido no objeto e move a síntese para o fim —
ou seja, o dado certo está disponível (`conteudo-secoes.js:127,132-134`):

```js
    secoes.push({ ...bruta, tipo: tipoDaSecao(bruta) });
...
  // Síntese sempre por último (move a existente ou acrescenta uma).
  const idxSintese = secoes.findIndex(s => s.tipo === 'sintese');
  if (idxSintese >= 0) secoes.push(...secoes.splice(idxSintese, 1));
```

Os dois pontos que ignoram o `tipo`:

```js
// conteudo-secoes.js:167 — meta de palavras
  const pesos = secoes.map(s => (ehSintese(s.titulo) ? PESO_SINTESE : 1));

// conteudo-secoes.js:222-223 — verificação de completude
    const ultima = secoes[secoes.length - 1];
    if (ultima && !ehSintese(ultima.titulo)) motivos.push('a síntese não está no final da aula');
```

A consequência, duas linhas abaixo (`conteudo-secoes.js:230-232`):

```js
  const incompleta = motivos.length > 0;
  return {
    estado: incompleta ? 'incompleta' : (curtas.length ? 'curta' : 'completa'),
```

E o que `incompleta` dispara em `server.js:4662-4666`: o texto vai para
`.partial.txt`, o `.txt` oficial não é escrito, e o middleware de
`server.js:740-751` bloqueia as etapas seguintes.

Convenções do repo:

- JSDoc em português em toda função exportada nova ou alterada.
- Nenhuma dependência npm nova.
- `npm test` verde antes e depois.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Testes alvo | `npx jest tests/unit/conteudo-secoes.test.js tests/integration/conteudo-secoes.test.js` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0 |
| Docs | `npm run docs` | exit 0 |

## Escopo

**Em escopo:**

- `conteudo-secoes.js` — apenas as linhas 167 e 223
- `tests/unit/conteudo-secoes.test.js` — testes novos

**Fora de escopo — NÃO toque:**

- `ehSintese` e `ehSinotico` em si — continuam sendo o *fallback por título*
  dentro de `tipoDaSecao`. Removê-los quebra a detecção quando o modelo não manda `tipo`.
- `tipoDaSecao` — já está correta; é a função que você vai passar a usar.
- `parseRoteiroAula` — já grava o tipo certo.
- `server.js` — nada muda do lado da rota.
- As outras checagens de `verificarCompletude` (seções ausentes, truncadas,
  bloco de código aberto, cauda aberta) — não mexa em nenhuma.

## Git workflow

- Branch: `advisor/008-sintese-por-tipo`
- Um commit, mensagem em português. Exemplo do histórico:
  `Trata seção como parte da aula e melhora a tela do disjuntor`
- Não faça push nem abra PR.

## Passos

### Passo 1: Usar `tipoDaSecao` na verificação de completude

Em `conteudo-secoes.js:222-223`, troque:

```js
    const ultima = secoes[secoes.length - 1];
    if (ultima && !ehSintese(ultima.titulo)) motivos.push('a síntese não está no final da aula');
```

por:

```js
    const ultima = secoes[secoes.length - 1];
    // Pelo `tipo`, não pelo título: `tipoDaSecao` é a fonte única do sistema e o
    // roteiro já grava o tipo resolvido em cada seção. Olhar só o título condena a
    // aula inteira a `incompleta` quando o modelo chama a síntese de "Consolidação
    // Final" — um título válido, com `tipo: 'sintese'` correto.
    if (ultima && tipoDaSecao(ultima) !== 'sintese') motivos.push('a síntese não está no final da aula');
```

**Verify**: `npx jest tests/unit/conteudo-secoes.test.js` → todos passam.

### Passo 2: Usar `tipoDaSecao` na distribuição de metas de palavras

Em `conteudo-secoes.js:167`, troque:

```js
  const pesos = secoes.map(s => (ehSintese(s.titulo) ? PESO_SINTESE : 1));
```

por:

```js
  const pesos = secoes.map(s => (tipoDaSecao(s) === 'sintese' ? PESO_SINTESE : 1));
```

Se o JSDoc de `distribuirMetaPalavras` declarar o parâmetro como
`Array<{titulo: string}>`, atualize para `Array<{titulo: string, tipo: (string|undefined)}>`
— a assinatura mudou de fato de comportamento.

**Verify**: `npm run lint:docs` → exit 0, sem avisos.

### Passo 3: Testes que provam os dois caminhos

Em `tests/unit/conteudo-secoes.test.js`, acrescente:

```js
test('síntese com título livre não condena a aula a incompleta', () => {
  const secoes = [
    { titulo: 'Introdução', tipo: 'conteudo', texto: '...' },
    { titulo: 'Consolidação Final', tipo: 'sintese', texto: '...' }
  ];
  // preencha `texto` e `meta` como os testes vizinhos deste arquivo fazem,
  // para que nenhum OUTRO motivo (seção curta, cauda aberta) entre em `motivos`.
  const r = conteudoSecoes.verificarCompletude({ secoes });
  expect(r.motivos).not.toContain('a síntese não está no final da aula');
});

test('ausência real de síntese continua sendo detectada', () => {
  const secoes = [
    { titulo: 'Introdução', tipo: 'conteudo', texto: '...' },
    { titulo: 'Exercícios', tipo: 'conteudo', texto: '...' }
  ];
  const r = conteudoSecoes.verificarCompletude({ secoes });
  expect(r.motivos).toContain('a síntese não está no final da aula');
});

test('síntese com título livre recebe a meta reduzida de palavras', () => {
  const metas = conteudoSecoes.distribuirMetaPalavras(1000, [
    { titulo: 'Introdução', tipo: 'conteudo' },
    { titulo: 'Fechamento da Jornada', tipo: 'sintese' }
  ]);
  expect(metas[1]).toBeLessThan(metas[0]);
});
```

Leia os testes já existentes no arquivo para copiar a forma exata de montar
`secoes` (campos `meta`, `truncada`, tamanho mínimo de `texto`) — se faltar algum
campo, outros motivos entram em `motivos` e o primeiro teste falha por engano.

**Verify**: `npx jest tests/unit/conteudo-secoes.test.js` → todos passam, com 3
testes a mais. Depois confirme que eles **pegam** o bug: reverta temporariamente
o Passo 1, rode (o primeiro teste deve **falhar**), e restaure.

### Passo 4: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Novos testes** (3), em `tests/unit/conteudo-secoes.test.js`: síntese com
  título livre aceita; ausência real de síntese ainda detectada (anti-regressão —
  é o caso que a checagem existe para pegar); meta de palavras reduzida aplicada
  pelo tipo.
- **Padrão a seguir**: os testes de `verificarCompletude` já presentes no mesmo arquivo.
- **Verificação**: `npm test` → 56 suítes, 872 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n "ehSintese(" conteudo-secoes.js` retorna ocorrências **apenas**
      dentro de `tipoDaSecao` (a definição em `:42` e o uso em `:74`)
- [ ] `npm test` exit 0, com os 3 testes novos passando
- [ ] O teste "síntese com título livre" falha quando o Passo 1 é revertido (verificado)
- [ ] `npm run lint:docs` exit 0
- [ ] `git diff --stat` mostra apenas `conteudo-secoes.js` e `tests/unit/conteudo-secoes.test.js`
- [ ] Linha do plano 008 atualizada em `plans/README.md`

## STOP conditions

- `tipoDaSecao` não existir mais, ou não aceitar o objeto da seção inteiro.
- Depois do Passo 1, algum teste existente que afirma `estado: 'incompleta'`
  passar a falhar: pode ser um teste que, sem perceber, dependia do bug. Leia-o e
  **reporte** em vez de ajustá-lo — mudar a expectativa de um teste existente para
  fazer o seu passar está fora do que este plano autoriza.
- O primeiro teste novo continuar falhando mesmo com o Passo 1 aplicado: provavelmente
  outro motivo entrou em `motivos` (seção curta, cauda aberta). Ajuste a fixture,
  não o código de produção. Se não resolver em duas tentativas, pare e reporte.

## Notas de manutenção

- Depois desta mudança, `ehSintese`/`ehSinotico` passam a ser usados **só** dentro
  de `tipoDaSecao`. Se aparecer um terceiro chamador por título, é regressão da
  mesma classe — vale uma asserção estrutural no teste, como o repo já faz em
  `tests/integration/reconexao-sse.test.js`.
- Quem revisar deve conferir que o teste de ausência real de síntese continua lá:
  sem ele, a correção pode ser confundida com "desligar a checagem".
- Deliberadamente fora deste plano: o fato de a verificação de completude e a
  distribuição de metas olharem a seção de ângulos diferentes em geral — só os dois
  pontos de síntese foram corrigidos.
