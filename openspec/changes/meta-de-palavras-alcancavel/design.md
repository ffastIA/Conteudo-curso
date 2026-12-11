## Context

A Etapa 5 escreve cada aula em duas passadas: um roteiro em JSON com as seções
planejadas e, depois, uma chamada por seção. Cada seção recebe uma meta de
palavras; `orcamentoDeSaida` converte essa meta no `max_tokens` da chamada, e
`verificarCompletude` reprova a seção que ficar abaixo de `FATOR_MINIMO` (0,8)
da meta, mandando-a de volta ao modelo numa passada de expansão.

### Medição de 10/12/2026 (um curso de 20 aulas, `gpt-4o-mini`)

| Medida | Valor |
|---|---|
| Aulas marcadas "curta" | 20 de 20 |
| `finishReason` | `stop` em 20 de 20 — nada foi truncado |
| Meta por aula | 18.000 a 22.500 palavras |
| Entrega por aula | 5.133 – 7.111, mediana **6.169** |
| Seção de objetivo (meta 4.500), n=68 | mín 952 · p10 1.053 · **mediana 1.234** · p90 1.403 · máx 1.618 |
| Sinótico/síntese (meta 2.250), n=39 | mediana **1.018** · média 1.009 |
| Seções que exigiram expansão | 108 de 127 (**85%**) |
| Chamadas ao modelo | 235, onde 127 bastariam |
| Aulas que a expansão salvou | **0** |

O par de linhas mais informativo é o das duas últimas metas: **dobrar o teto de
2.250 para 4.500 moveu a entrega de 1.018 para 1.234**. O teto quase não governa
o volume. Nunca houve piso no pedido.

## Goals / Non-Goals

**Goals**

- Pedir ao modelo o mesmo que se cobra dele.
- Pôr o número dentro do que foi medido, com a medição ao lado do número.
- Não gastar chamada de expansão quando o problema é a meta.

**Non-Goals**

- Fazer a aula maior do que o modelo entrega por chamada.
- Trocar o modelo de redação.
- Mexer no fator de 80% da verificação.

## Decisões

### Decisão 1 — Faixa, não alvo único

Três formas foram consideradas para o prompt:

- **"cerca de N palavras"** (alvo): perde o teto, e com ele a garantia de que a
  resposta cabe no orçamento calculado. Rejeitada — é o problema que
  `e4342ce` resolveu.
- **"no mínimo N"**: sem teto, mesma objeção.
- **"entre P e T palavras"** (escolhida): o teto continua existindo e continua
  sendo o único a dimensionar o orçamento; o piso passa a ser pedido.

### Decisão 2 — O piso sai da mesma constante que reprova

`faixaDaMeta(meta)` devolve `{ piso, teto }` com
`piso = Math.round(meta * FATOR_MINIMO)`. O prompt e a verificação passam a
depender do mesmo número.

A alternativa — escrever o piso no prompt como literal ou como constante
própria — foi rejeitada porque é exatamente a classe de defeito que esta change
corrige: dois lugares que falam do mesmo limite sem obrigação de concordar. Com
a função única, mexer em `FATOR_MINIMO` move pedido e cobrança juntos, e há
teste que afirma isso.

### Decisão 3 — 1.500 como teto padrão por objetivo

Vem da medição, não de preferência:

- mediana da seção de objetivo: 1.234 palavras
- piso resultante de 1.500: `1500 × 0,8 = 1.200` — abaixo da mediana medida
- `metaPorObjetivo` aplica `min(maxPorObjetivo, ...)`, então o fator de nível só
  reduz: avançado (×1,15) empata com o teto em 1.500, e só o básico (×0,9) baixa,
  para 1.350 — piso 1.080, logo acima do p10 medido (1.053). É aceitável: é para
  essa minoria que a passada de expansão existe

Aula de 4 objetivos passa a pedir `4×1.500 + 2×750 = 7.500` palavras, contra as
6.169 que o modelo entrega hoje **sem piso nenhum**. Pedir o piso deve elevar a
entrega; quanto, só a medição seguinte dirá — e é por isso que a verificação em
curso real faz parte desta change.

O regime anterior a 08/12 — 6.000 por aula repartidos em ~5 seções, ou ~1.200
por seção — chegava ao mesmo número por outro caminho. É uma confirmação
independente da ordem de grandeza.

**O que fica registrado no código**, ao lado da constante: n, mediana, p10,
modelo e data da medição. Número de calibração sem a medição que o sustenta é
chute com aparência de decisão — foi assim que 6.000 virou teto de seção sem
ninguém notar.

### Decisão 4 — O aviso dispara por aula, mas fala uma vez

Limiar: metade ou mais das seções da aula reprovadas por tamanho. Abaixo disso,
a expansão é o mecanismo normal e não há o que denunciar.

Uma vez por geração, com `avisarUmaVez` (já em uso em `orcamento-etapa5.js`):
num curso de 20 aulas, um aviso por aula vira ruído e o usuário deixa de ler.

O aviso **não** interrompe nem altera a geração. Ele informa; a decisão de
mudar a meta é de quem monta o curso.

## Risks / Trade-offs

- **O piso pode não ser obedecido.** O modelo pode continuar entregando ~1.234
  mesmo com piso de 1.200 pedido — nesse caso a mudança acerta o diagnóstico mas
  não aumenta o texto. A medição em curso real é o que decide, e ela está nas
  tarefas.
- **A medição é de um curso só**, básico/intermediário, num modelo só. Como o
  fator de nível não ultrapassa o teto, nenhum nível pede mais que 1.500 — mas
  um modelo mais generoso por chamada mudaria o número certo. Fica registrado
  como limite conhecido da calibração, não escondido.
- **O teto menor reduz o texto máximo possível por seção.** É intencional: o
  teto que havia não produzia texto maior, produzia reprovação.

## Migration Plan

Nenhuma migração de dados. Projetos existentes mantêm o `estadoAulas` que já
têm — inclusive as aulas marcadas "curta" contra a meta antiga, que não
bloqueiam nenhuma etapa. O `.env` local precisa do valor novo; o `.env.example`
acompanha.

## Open Questions

Nenhuma. A única incerteza é quantitativa (quanto o piso eleva a entrega) e está
endereçada pela medição em curso real antes do arquivamento.
