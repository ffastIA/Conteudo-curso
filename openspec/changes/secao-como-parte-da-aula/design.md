## Context

A geração por seções (`gerarAulaPorSecoes`, `server.js:4203-4286`) faz uma
chamada por seção. Cada chamada é independente: não há conversa compartilhada,
então todo o enquadramento precisa ser remontado no prompt de cada seção. É por
isso que uma regra pensada para a aula ("termine com uma Dica de Ouro") acaba
executada N vezes — uma por chamada.

O código já tinha a intenção certa (`estruturaFixaBlock` distingue `sinótico`,
`sintese` e o resto), mas a informação necessária não chegava lá. O ponto exato
é `server.js:4221`, que remonta a seção sem `tipo`.

## Goals / Non-Goals

**Goals**

- A aula é a unidade didática; a seção é um subconjunto dela, com abertura e
  fechamento pertencendo à aula, não à seção.
- Uma única fonte de verdade para "que tipo de seção é esta".
- Conformidade garantida por código, não só por instrução ao modelo.
- Prefixo estável do prompt preservado (cache de prompt da OpenAI).

**Non-Goals**

- Limitar quantas seções o modelo pode criar.
- Mudar a "✅ Verificação de Aprendizagem", que permanece por seção.
- Reescrever o modo legado de passada única.

## Decisions

### 1. `tipoDaSecao` em `conteudo-secoes.js`, não em `skills.js`

Hoje o tipo é inferido em três lugares com critérios diferentes:

| Local | Critério |
|---|---|
| `skills.js:819` | `/s[ií]ntese/i.test(secao.titulo)` |
| `skills.js:820`, `:103-105` | `secao.tipo` |
| `conteudo-secoes.js:42,118,174` | `ehSintese(titulo)` |

Uma síntese que o modelo rotule `tipo: "teorica"` cai em ramos opostos conforme
o local. `tipoDaSecao(secao)` passa a ser a única leitura: normaliza `tipo` e,
faltando ou fora do enum, deduz do título.

`conteudo-secoes.js` é o lugar certo: é o módulo puro da geração por seções, já
tem `norm`/`ehSintese` e **não importa `skills.js`** — `skills.js` pode importá-lo
sem ciclo (hoje importa apenas `./config/modelos`).

**Decisão-chave**: `tipoDaSecao` nunca devolve `null`. O default deixa de ser
"síntese" e passa a ser `'conteudo'`. O caso "aula inteira" (modo legado) é
expresso explicitamente por `secao === null` no chamador, não por um tipo
ausente. Era essa conflação que transformava o bug de `server.js:4221` em
fechamento repetido.

### 2. Garantir o sinótico no parse, como já se faz com a síntese

`parseRoteiroAula` já move/insere a síntese ao final (`:89-92`). A posição do
sinótico, ao contrário, é só texto de prompt (`skills.js:801-805`) — se o modelo
desobedecer, não há correção. Passa a ser simétrico: `parseRoteiroAula(resposta,
{ primeiraAula })` move a seção sinótica para a primeira posição, ou a remove
quando é a aula 1.

Parâmetro opcional com default → chamadas e testes de um argumento continuam
válidos.

### 3. Escopo no prefixo estável; regras no sufixo variável

`secaoConteudoSkill` monta o `user` em duas partes, deliberadamente
(`skills.js:829-830`): um prefixo idêntico para todas as seções da aula (bom
para o cache de prompt) e um sufixo variável. A divisão se mantém:

- **Prefixo** (igual em toda a aula): o bloco "ESCOPO DESTA CHAMADA" e a nota de
  escopo das orientações. Ambos são invariantes dentro da aula.
- **Sufixo** (varia por seção): `orientacoesRegras` e `estruturaFixaBlock`, que
  dependem do tipo da seção.

`tests/unit/prompt-prefixo.test.js:30-43` afere que o prefixo compartilhado é
`> 60%` do prompt; mover texto fixo para o prefixo melhora essa razão.

### 4. Limpeza mecânica antes **e** depois da expansão

`limparFechamentosForaDeEscopo` é pura, idempotente e barata (só regex sobre o
texto das seções). Roda em dois pontos de `gerarAulaPorSecoes`:

1. logo após o laço de seções — **antes** de `verificarCompletude`, para que a
   remoção possa ser compensada pela passada de expansão em vez de marcar a
   seção como curta sem recurso;
2. logo após o laço de expansão — para cobrir o que a reescrita reintroduzir.

Alternativa descartada: limpar só no final. Removeria texto depois da última
chance de expandir, podendo rebaixar a aula de `completa` para `curta` por
efeito da própria limpeza.

Alternativa descartada: regenerar a seção violadora. Custa tokens e tempo a cada
violação, e o usuário escolheu explicitamente a limpeza com aviso.

### 5. Recorte do bloco a remover

Cada `s.texto` é uma seção isolada, já normalizada por `comTituloDaSecao`
(`server.js:4188`). Basta cortar do marcador até o próximo heading (`##`/`###`)
ou até o fim do texto. A detecção é tolerante a `**…**`, caixa, acento e
variação de emoji — a saída real do modelo traz tanto `💡 Dica de Ouro` quanto
`🎯 Dica de Ouro`, e às vezes sem emoji nenhum.

Matriz do que cada tipo pode conter:

| Tipo | 💡 Dica de Ouro | ✅ Verificação | 📌 Na Próxima Aula |
|---|---|---|---|
| `sinótico` | remove | remove | remove |
| `conteudo` | remove | **mantém** | remove |
| `sintese` | mantém | mantém | mantém; remove na última aula |

### 6. Orientações do instrutor: escopo declarado, não filtrado

Não se tenta interpretar nem reescrever o texto livre do instrutor. O bloco
`## Orientações do Instrutor` ganha, no modo seção, uma nota dizendo que as
orientações descrevem a **aula inteira** e que elementos de abertura ou
fechamento pedidos nelas aparecem uma única vez, na seção indicada em
"## Elementos Estruturais Obrigatórios". Isso cobre o caso genérico; a regra
específica de "dica de ouro" (`orientacoesRegras`) continua existindo e agora
acerta o alvo.

## Risks / Trade-offs

- **O modelo pode ignorar as proibições.** Mitigado pela limpeza mecânica, que é
  determinística. O aviso no log torna a desobediência visível.
- **A limpeza pode cortar texto legítimo** se o modelo usar "Na Próxima Aula"
  como frase corrida no meio da seção. Mitigado exigindo que o marcador esteja
  em início de linha, opcionalmente em negrito, seguido de `:`.
- **Mudança de prompt altera a saída de todo curso novo.** É o objetivo; aulas
  já gravadas em disco não são tocadas.
- **`parseRoteiroAula` ganha um parâmetro.** Opcional com default, logo não
  quebra chamador nem teste existente.

## Migration Plan

Mudança apenas de geração. Não há migração de dados: `projeto.json`,
`scr/*.txt` e `.docx` existentes continuam válidos. Aulas geradas antes
continuam com os fechamentos repetidos até serem refeitas — o ciclo de melhoria
e o "Refazer Tudo" já existentes bastam para isso.

## Open Questions

Nenhuma.
