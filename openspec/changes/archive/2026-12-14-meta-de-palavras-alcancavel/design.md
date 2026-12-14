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

### Decisão 5 — O artefato de exemplo sai da mesma chamada que a prosa

A primeira calibração ancorou no número errado. Medi **palavras totais** (mediana
1.234) e pus o piso em 1.200, mas a verificação mede `contarPalavrasSemExemplos`
— só a prosa. Gerando o curso sob essa calibração, em 11/12/2026:

| Medida (n=52 seções de objetivo, 2 artefatos cada) | Valor |
|---|---|
| Total da chamada | min 929 · p10 1.039 · **mediana 1.192** · p90 1.419 |
| Prosa (o que a verificação mede) | min 601 · p10 730 · **mediana 892** · p90 1.091 |
| Artefatos | mediana 296, ou ~148 por artefato |
| Seções reprovadas pela prosa | **88%** |

A conclusão é mais forte que a da primeira medição: **o total por chamada é
~1.200 palavras, qualquer que seja o teto** — 1.018 com teto de 2.250, 1.234 com
4.500, 1.192 com 1.350 — e **o artefato não é texto extra**: sai de dentro desse
total. Pedir 2 exemplos custa ~300 palavras de prosa.

`prosaEntreguePorChamada(exemplos)` torna esse desconto explícito, e entra em
`metaMaxPorObjetivo` como **terceiro limite**, ao lado do teto editorial (`.env`)
e do que cabe no orçamento de tokens. O lugar não é novo: aquela função já era o
`Math.min` onde os limites se encontram. Caber no orçamento nunca foi suficiente
— o teto de 6.000 cabia, e reprovava tudo.

Simulação do piso contra a prosa medida, que fixou o número:

| Meta de prosa | Piso (80%) | Seções curtas |
|---|---|---|
| 800 | 640 | 2% |
| **900** | **720** | **10%** |
| 1.000 | 800 | 25% |
| 1.200 | 960 | 65% |

900 é a meta com 2 artefatos (`1200 − 2×150`), e deixa a expansão como exceção.

### Decisão 6 — O peso da consolidação parte da capacidade, não da meta descontada

Síntese e quadro sinótico não carregam artefato. Com o peso aplicado sobre a meta
do objetivo, o desconto dos artefatos alcançava as duas seções que não têm
artefato nenhum — pediam 675 e entregavam 676, presas ao teto, quando sem teto
entregavam ~1.018. O peso cortava texto que o modelo escreveria.

`metasPorSecao` passa a aceitar `baseConsolidacao`: a capacidade de prosa de uma
chamada sem reserva de artefato, que o `server.js` obtém chamando a mesma
`metaDeProsa({ nivel, exemplos: 0 })` — reusando toda a cadeia de limites em vez
de recalculá-la. O peso sobe de 0,5 para **0,75**: a consolidação continua
pedindo menos que a seção de objetivo em total (900 contra 1.200), mas deixa de
ser cortada abaixo do que o modelo entrega.

Omitido o parâmetro, o comportamento é o anterior — o peso cai sobre
`metaObjetivo`. É o que mantém os testes que não conhecem a base.

## Risks / Trade-offs

- **O piso não é obedecido, e isso está medido.** Com a faixa declarada, a
  entrega ficou em 1.192 por chamada contra 1.234 antes: estatisticamente a
  mesma. Pedir o piso não aumentou o texto. A mudança acerta o diagnóstico e o
  custo, não o volume.
- **O volume por aula só se move pelo número de seções.** Como o total por
  chamada é constante, a única alavanca real sobre o tamanho da aula é quantos
  objetivos ela tem — não a meta. Quem quiser aula maior aumenta
  `MAX_OBJETIVOS_POR_AULA`, não `PALAVRAS_MAX_POR_OBJETIVO`.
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
