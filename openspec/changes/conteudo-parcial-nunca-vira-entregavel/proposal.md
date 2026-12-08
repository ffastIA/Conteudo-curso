## Why

Duas rotas aceitam como definitivo um conteúdo que o próprio sistema sabe estar
incompleto.

**1. O plano de aula cortado vira o plano oficial.** `GET /api/plano-aula` grava
o `.txt` de cada aula assim que ela termina — bom, é o ponto de retomada. Mas
grava **mesmo quando a resposta veio cortada** por limite de tokens: o resultado
traz `truncada: true` e ninguém lê esse campo.

Depois, a rota decide que terminou olhando apenas se o arquivo de cada aula
existe (`fs.existsSync`), consolida tudo e apaga os arquivos por aula. Rodar a
etapa de novo não conserta: o `.txt` em cache curto-circuita a regeração daquela
aula. E o estrago se propaga — `extractLessonBlock` injeta o bloco truncado no
prompt de conteúdo de **todas** as aulas e na fase de realinhamento da Etapa 6.
Só `?refazer=1`, que descarta os planos do curso inteiro, recupera.

A rota irmã `/api/conteudo` já trata a mesma condição do jeito certo: marca a
aula como `incompleta` e manda o texto para `.partial.txt`, nunca para o arquivo
oficial.

**2. A trava de aula incompleta não cobre o entregável final.** Existe um
middleware que impede as etapas seguintes de rodarem enquanto alguma aula
estiver `incompleta`. Ele protege quatro rotas — e deixa de fora justamente as
duas que produzem **o arquivo que o usuário leva embora**:
`POST /api/finalizar-conteudo`, que escreve `conteudo_final.txt`/`.docx`, e o
export da Etapa 5.

A spec `sectioned-lesson-generation` já afirma, em
*"Aula incompleta nunca é aceita"*, que o avanço SHALL ser bloqueado. O código
bloqueia em quatro lugares e esquece o quinto, que é o que importa.

## What Changes

- `GET /api/plano-aula` passa a ler `truncada` antes de gravar. Resposta cortada
  vai para `.partial`, com evento `warning` ao cliente, e **não** para o `.txt`
  oficial.
- A conclusão da etapa deixa de bastar-se com `fs.existsSync`: arquivo vazio não
  conta como aula pronta.
- O gate de aula incompleta passa a cobrir `POST /api/finalizar-conteudo` e o
  export da Etapa 5.

## Capabilities

### Modified Capabilities

- `plano-aula-loop-resiliente`: "pronta" passa a significar arquivo existente
  **e** não vazio, e a resposta truncada nunca vira o `.txt` oficial.
- `sectioned-lesson-generation`: o bloqueio por aula incompleta passa a cobrir
  explicitamente as rotas do entregável final.

## Non-goals

- **Mudar `gerarComContinuacao`.** A função já devolve `truncada` corretamente;
  o defeito é em quem a consome. Mexer nela afeta cinco chamadores.
- **Ligar `governar: true` na chamada do plano de aula.** Mudaria o
  comportamento de custo e disjuntor da etapa inteira — decisão de produto, não
  desta change.
- **Evitar que o truncamento aconteça.** Esta change trata a consequência; a
  frequência é escopo de `orcamento-de-saida-derivado-da-meta`. As duas são
  necessárias: nenhum orçamento obriga o modelo a parar.
- `/api/conteudo` — é a referência de como fazer, não o alvo.

## Impact

- `server.js` — corpo de `GET /api/plano-aula` e o array de rotas do gate
- `tests/integration/geracao-retomavel.test.js` e o teste do gate — casos novos
- Gap **G05** (Confiabilidade) do PROJECT.md §9
