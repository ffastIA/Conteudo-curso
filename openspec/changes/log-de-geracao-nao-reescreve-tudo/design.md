# Design

## Por que o formato é a causa, e não a implementação

Um array JSON só é válido fechado: `[ {...}, {...} ]`. Para acrescentar um
elemento é preciso reabrir o colchete final, ou seja, reescrever o arquivo.
Nenhuma esperteza na implementação contorna isso — enquanto o formato for um
array, o custo de uma linha é o tamanho do todo.

O teto de 2000 entradas não resolve, apenas estabiliza o custo no pior caso:
passado o teto, toda chamada paga 665 KB. Projeto novo é rápido; projeto
maduro é lento para sempre. Pior, é invisível — a geração continua funcionando,
só gasta mais.

**JSON Lines** (uma entrada por linha, sem vírgula nem colchete) troca isso por
`fs.appendFileSync` de algumas centenas de bytes. O custo passa a ser constante.

Como efeito colateral, cada entrada deixa de ser indentada com `null, 2`: o
arquivo encolhe cerca de três vezes para o mesmo conteúdo.

## Arquivo novo, não conversão

Há três leitores do formato atual, e um deles é versionado:

- `scripts/gerar-baseline.js` e `scripts/calibrar-fator-tokens.js`;
- `docs/baseline/capcut/geracao_log.json`, no repositório, 41 entradas.

Converter na subida seria mexer, sem pedir, em arquivo de curso que o usuário
tem em disco — e uma conversão interrompida no meio (a pasta sincroniza, a
máquina dorme) deixaria o histórico truncado. O arquivo novo tem nome novo,
`geracao_log.jsonl`, e os leitores aceitam os dois: `.jsonl` quando existe,
`.json` como alternativa.

Assim o histórico antigo continua legível, a linha de base versionada não
precisa de conversão, e nada se perde.

## A poda deixa de ser cobrada a cada escrita

O teto continua: um log de geração é diagnóstico, não arquivo permanente. Mas
podar significa reler e reescrever — exatamente o que se quer evitar. Por isso
a poda passa a ser ocasional, disparada quando o arquivo passa de um tamanho,
não a cada entrada. O custo por chamada fica constante; o custo da poda é
pago de longe em longe e amortizado.

A conta disso é que o arquivo passa do teto entre uma poda e outra: medido em
10/12/2026, 2200 entradas ocupam 336 KB, então o limiar de 1 MB é alcançado por
volta de 6500 entradas, e só aí o log volta a 2000. O que fica garantido não é
a contagem exata a cada instante, e sim que o arquivo não passa do limiar — que
é o que de fato interessa a um log de diagnóstico.

Medição do ganho, no mesmo dia e com o log saturado: **0,73 ms por chamada**,
contra 16 ms de parse mais 7 ms de serialização mais a escrita de 665 KB. Por
entrada, o arquivo também encolheu cerca de duas vezes e meia, por deixar de ser
indentado.

## O que isto NÃO muda

O conteúdo das entradas, os campos, o `traceId` e o que a UI mostra ficam
iguais. É uma mudança de como se grava, não do que se grava.
