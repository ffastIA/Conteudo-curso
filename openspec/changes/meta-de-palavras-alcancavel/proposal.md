## Why

Em 10/12/2026 um curso de 20 aulas terminou com **as 20 marcadas "curta"**. Não
houve truncamento: em 20 de 20 o registro traz `finishReason: "stop"` — o modelo
terminou por conta própria, sem bater em limite algum, e os arquivos estão
íntegros em disco. A entrega ficou em ~30% da meta que o próprio sistema pediu.

Dois defeitos somados produziram isso.

**1. A meta é comunicada como teto e cobrada como piso.** O prompt da seção diz
`Extensão: NO MÁXIMO ${metaPalavras} palavras — este é um limite, não uma
sugestão`, e a verificação reprova a seção abaixo de **80% dessa mesma meta**. O
sistema manda escrever no máximo 4.500 e reprova por não ter escrito ao menos
3.600. O modelo obedeceu ao que foi pedido.

A medição prova que o teto quase não governa o volume: a seção com limite 2.250
entregou praticamente o mesmo que a de 4.500 — mediana de 1.018 contra 1.234
palavras. O pedido nunca teve piso.

**2. O número ficou muito acima do que o modelo entrega.** Até 08/12 o código
tinha `META_PALAVRAS_MAX = 6000; // teto pedagógico da aula`, repartido entre as
seções — cerca de 1.200 por seção, que é exatamente a entrega medida. A mudança
para dimensionamento por objetivo transformou 6.000 no teto de **cada** seção.
Com o parâmetro em 5.000 e quatro objetivos por aula, a aula passou a pedir
22.500 palavras. O motivo da mudança era legítimo (aula com mais objetivos saía
mais rasa em cada ponto); o número não foi medido contra a entrega real.

O preço, medido no log: **108 das 127 seções (85%) exigiram uma segunda chamada**
de expansão — 235 chamadas onde 127 bastariam — e **nenhuma aula** saiu do estado
"curta". Perto de 40% do custo da Etapa 5 foi gasto perseguindo um número
inalcançável, sem que nada na tela dissesse isso.

## What Changes

- A meta de palavras passa a ser declarada ao modelo como **faixa** — piso e
  teto na mesma frase — em vez de só teto. O piso vem da mesma constante que a
  verificação cobra, de modo que pedido e cobrança não possam divergir.
- O teto continua sendo o que dimensiona o orçamento de saída da chamada, como
  hoje: o ganho de derivar o orçamento da meta não se perde.
- `PALAVRAS_MAX_POR_OBJETIVO` cai de 6.000 para **1.500**, com a medição que
  justifica o número registrada ao lado dele.
- Uma aula cuja maioria das seções volte curta passa a **denunciar** que a meta
  está acima do que o modelo entrega, em vez de gastar chamadas de expansão em
  silêncio.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `sectioned-lesson-generation`: a meta de palavras da seção passa a ser faixa
  (piso e teto) tanto no roteiro quanto na redação, com o piso derivado do mesmo
  fator da verificação de completude; e a meta sistematicamente inalcançável
  passa a ser denunciada.

## Impact

- `conteudo-secoes.js`: `faixaDaMeta` nova e `PALAVRAS_MAX_POR_OBJETIVO`
  recalibrada.
- `skills.js`: `secaoConteudoSkill` e `roteiroAulaSkill`.
- `server.js`: aviso de meta desalinhada ao fechar a aula.
- `.env.example` e o `.env` local (não versionado).
- Sem dependência nova, sem rota nova. O custo da Etapa 5 **cai**: as expansões
  que hoje rodam em 85% das seções deixam de ser disparadas por uma meta
  impossível.

## Non-goals

- **Aula maior de verdade.** Escrever cada seção em vários pedidos encadeados até
  somar 4.500 palavras triplicaria custo e tempo da Etapa 5. Se o tamanho atual
  não bastar, é decisão de produto e change própria.
- **Trocar o modelo de redação.** Ele é o fator limitante por chamada, mas
  avaliar substituto exige medir entrega e custo lado a lado.
- **Reavaliar aulas já geradas** contra a meta nova: elas seguem marcadas com o
  estado que receberam. "curta" não bloqueia nenhuma etapa — só `incompleta`
  bloqueia — e os arquivos estão íntegros.
- Mexer na verificação de completude em si: o fator de 80% continua valendo; o
  que muda é que ele passa a ser **pedido** ao modelo, não só cobrado dele.
