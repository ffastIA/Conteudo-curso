## Why

A Etapa 5 pula a aula que já está pronta comparando uma assinatura: o hash de
título, módulo, objetivos, nível, público, duração, pré-requisitos e do
fingerprint da pesquisa. Mudou algum deles, a aula é refeita; não mudou, é
mantida.

**O dimensionamento não está nessa lista.** Recalibrar a meta de palavras, mudar
a quantidade de exemplos por seção ou o escopo deles não altera a assinatura, e
as aulas da execução anterior continuam passando por prontas — com metas que já
não existem.

Em 11/12/2026 isso aconteceu na prática. Depois de recalibrar a meta por
medição, as 20 aulas do curso estavam marcadas `curta` sob a meta antiga.
`aulaJaCompleta` aceita `curta` como pronta (por desenho: uma aula curta é
utilizável, só não alcançou a ambição declarada), então mandar a Etapa 5 de novo
pulava as 20 e a recalibração não chegava ao material. A única saída era
"refazer tudo", que descarta também o que estava correto.

Pior que o trabalho perdido é o silêncio: nada na tela dizia que aquelas aulas
tinham sido geradas com outro dimensionamento.

Há precedente para a correção no próprio sistema: a capability
`research-grounded-content` já põe o fingerprint da pesquisa na assinatura
exatamente para que regenerar a pesquisa invalide as aulas que dependiam dela.
O dimensionamento merece o mesmo tratamento.

## What Changes

- A assinatura de completude passa a cobrir o dimensionamento aplicado: a meta
  de prosa por objetivo, a base da consolidação, e a quantidade e o escopo dos
  exemplos.
- O dimensionamento aplicado passa a ser **gravado** em `estadoAulas`, para que
  a diferença possa ser dita em números em vez de deduzida.
- Quando uma aula existente é refeita porque o dimensionamento mudou, a tela
  **diz isso**, com o valor antigo e o novo. Refazer vinte aulas é caro: a razão
  não pode ficar implícita.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `resumable-generation`: a assinatura que decide se uma aula já está pronta
  passa a incluir o dimensionamento aplicado, e a refação por mudança de
  dimensionamento é anunciada com os números.

## Impact

- `server.js`: `assinaturaAula`, o registro de `estadoAulas` e o laço de aulas.
- Sem rota nova, sem dependência nova, sem migração de dados: aula gravada sem o
  campo novo simplesmente não casa com a assinatura atual e é refeita — que é o
  comportamento desejado, porque ela foi gerada com dimensionamento
  desconhecido.
- **Efeito de uma vez só, na primeira execução após esta mudança**: todo projeto
  com aulas geradas antes dela as verá como desatualizadas. É correto — elas
  foram geradas com outro dimensionamento — mas custa uma regeração, e é por
  isso que o aviso faz parte da mudança.

## Non-goals

- **Decidir pelo usuário.** A aula desatualizada é refeita quando a Etapa 5
  roda, como hoje acontece quando a definição muda; a mudança não acrescenta
  confirmação nem regeneração automática em outro momento.
- **Reavaliar aula antiga sem regerar.** Recontar as palavras de um `.txt` em
  disco contra a meta nova e reescrever só o estado seria outra mudança, com
  outro risco: o texto continuaria dimensionado pela meta velha.
- **Pôr o modelo de redação na assinatura.** Trocar de modelo também muda o que
  cabe numa chamada, mas o efeito é de qualidade, não de dimensionamento
  declarado; merece discussão própria.
