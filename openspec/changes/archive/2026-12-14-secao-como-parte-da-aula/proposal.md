## Why

Na Etapa 5 cada aula é gerada em duas passadas (`CONTEUDO_MODO=secoes`, o
padrão): `roteiroAulaSkill` planeja as seções e `secaoConteudoSkill` redige cada
uma em chamada própria. O sistema está tratando **cada seção como se fosse uma
aula completa**: todas terminam com "💡 Dica de Ouro", "✅ Verificação de
Aprendizagem" e "📌 Na Próxima Aula" — e o "📌 Na Próxima Aula" de cada seção
anuncia o assunto da *seção seguinte*, não da aula seguinte. O "Quadro Sinótico
— Revisão da Aula Anterior", que deveria ser um quadro-resumo da aula anterior,
vem com "### Fundamentação técnica / ### Exemplos práticos / ### Erros comuns" e
com os mesmos fechamentos.

A causa é concreta. `skills.js` decide o escopo de cada bloco por `secao.tipo`:

```js
// skills.js:103-105 (estruturaFixaBlock), :81-82 (orientacoesRegras)
const tipo = secao?.tipo ?? null;
const sinótico = tipo === 'sinótico';
const síntese  = tipo === 'sintese' || tipo === null;   // ausência de tipo vira "síntese"
```

Mas `server.js:4221` remonta o objeto da seção **descartando `tipo`**:

```js
const secoes = plano.map((s, n) => ({ titulo: s.titulo, objetivo: s.objetivo, meta: metas[n], texto: '', truncada: false }));
```

Em runtime, portanto, `tipo === undefined → null` em **todas** as seções, e
todas passam por síntese da aula. O gate `!sinótico` nunca é verdadeiro, então o
Quadro Sinótico também cai no ramo genérico de formato.

Dois defeitos acessórios no mesmo caminho: `secaoConteudoSkill` injeta
`## Orientações do Instrutor` duas vezes no mesmo prompt (`skills.js:835` e
`:839`, regressão introduzida em `febfa3e`), e `expandirSecaoSkill` não recebe
`orientacoesRegras` nem `estruturaFixaBlock` — uma seção expandida perde as
regras de escopo.

E há um defeito de concepção acima dos bugs: o prompt da seção nunca diz ao
modelo que ela é **parte de uma aula contínua**. Mesmo com `tipo` corrigido,
nada impede o modelo de abrir cada seção recapitulando e fechá-la como aula.

## What Changes

- **Fonte única do tipo da seção.** Novo `tipoDaSecao()` em `conteudo-secoes.js`
  devolve `'sinótico' | 'sintese' | 'conteudo'` e nunca `null`: a ausência de
  tipo passa a significar "seção de conteúdo", não "síntese". Hoje o tipo é
  decidido em três lugares que divergem (`secao.tipo`, `/s[ií]ntese/i` sobre o
  título, `ehSintese`).

- **O tipo chega à skill.** `server.js` propaga `tipo` para o objeto da seção e
  `parseRoteiroAula` passa a normalizá-lo e a garantir mecanicamente o sinótico
  como primeira seção (removido na aula 1), do mesmo jeito que já garante a
  síntese por último.

- **A seção é escrita como parte da aula.** `secaoConteudoSkill` ganha um bloco
  de escopo: a seção é parte de uma aula contínua; não recapitular a aula
  anterior (papel exclusivo do Quadro Sinótico), não apresentar nem encerrar a
  aula, não anunciar a próxima aula, continuar de onde as anteriores pararam.

- **Os elementos de fechamento ganham escopo por tipo.** A "✅ Verificação de
  Aprendizagem" continua ao final de cada seção; "💡 Dica de Ouro" e
  "📌 Na Próxima Aula" passam a existir uma única vez por aula, na Síntese; o
  Quadro Sinótico não recebe nenhum dos três nem as subseções técnicas.

- **As orientações do instrutor passam a declarar escopo de aula.** O bloco
  injetado em cada seção informa que as orientações descrevem a aula inteira e
  que elementos de abertura ou fechamento pedidos nelas aparecem uma única vez.
  A injeção duplicada é removida.

- **Garantia mecânica, não só instrução.** Nova
  `limparFechamentosForaDeEscopo()` remove deterministicamente os blocos que
  aparecerem fora da seção permitida e o servidor emite `warning` no log da
  etapa quando isso acontece.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `sectioned-lesson-generation`: a seção passa a ser um subconjunto declarado da
  aula — tipo normalizado, posição garantida do sinótico, escopo explícito no
  prompt e limpeza mecânica dos fechamentos fora de escopo.
- `content-generation`: as orientações do instrutor valem para a aula inteira e
  não são reaplicadas a cada seção.

## Non-goals

- Não muda a liberdade do modelo de dividir a aula em quantas seções quiser,
  nem o número de seções, nem as metas de palavras.
- Não remove a "✅ Verificação de Aprendizagem" por seção — decisão do usuário:
  ela continua ao final de cada seção de conteúdo.
- Não altera o modo legado de passada única (`CONTEUDO_MODO=unico`) além do que
  a normalização de tipo exige para preservar o comportamento atual.
- Não regenera seção que viole as regras: a garantia é limpeza mecânica com
  aviso, sem custo adicional de LLM.
- Nenhuma dependência npm nova.

## Impact

- `conteudo-secoes.js` — `tipoDaSecao`, `parseRoteiroAula`,
  `limparFechamentosForaDeEscopo` e os exports do módulo
- `server.js` — `gerarAulaPorSecoes` (propagação de `tipo`, chamada da limpeza,
  evento `warning`, contexto passado a `expandirSecaoSkill`)
- `skills.js` — `orientacoesBlock`, `orientacoesRegras`, `estruturaFixaBlock`,
  `secaoConteudoSkill`, `expandirSecaoSkill`
- `PROJECT.md` — lista de helpers de prompt (§5), hoje incompleta
- Texto gerado: aulas novas passam a ter os fechamentos uma única vez. Aulas já
  gravadas em disco não são alteradas.
