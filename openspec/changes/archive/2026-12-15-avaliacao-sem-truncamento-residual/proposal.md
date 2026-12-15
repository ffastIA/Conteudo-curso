## Why

Duas capabilities dão ordens opostas sobre cortar o conteúdo na avaliação:

- `quality-certification`: "o sistema SHALL **truncar** o conteúdo de cada aula
  para os primeiros 1.500 caracteres ao montar o prompt da `qualidadeSkill`".
- `full-content-evaluation`: "Nenhum truncamento em avaliação" — a avaliação usa
  chamada única, sem cortes.

O código segue a segunda: nenhuma rota de avaliação corta, e há teste estático
varrendo o `server.js` para garantir que ninguém reintroduza o corte. Mas o
`skills.js` ainda carrega `truncateAula(texto, max = 1500)` — função viva no
arquivo, chamada por ninguém. É o requisito revogado esperando quem o cumpra: o
teste estático lê **só** o `server.js`, então uma chamada a ela a partir de
qualquer skill passaria sem ser notada.

Avaliar 1.500 caracteres de uma aula de 6.000 palavras é avaliar o começo e
deduzir o resto. Foi por isso que a regra do não-truncamento virou capability
própria.

Junto vai a última recusa de rota SSE descrita como HTTP 400 nesta capability:
`quality-certification` diz que o pipeline incompleto "retorna erro 400 com
mensagem indicando quais etapas ainda precisam ser concluídas". A rota é
consumida por `EventSource`, que não lê corpo de resposta não-200 — e o código
responde 200 com evento `error` e a mensagem "Conclua ao menos a Etapa 5 antes de
gerar o relatório de qualidade.", que não nomeia etapa nenhuma além da 5.

## What Changes

- `truncateAula` é apagada de `skills.js`.
- O teste estático de "sem truncamento" passa a varrer **também** o `skills.js`,
  para que a função não volte por outra porta.
- `quality-certification` perde o requisito do corte em 1.500 caracteres e remete
  à análise por módulo com síntese final de `full-content-evaluation`.
- O cenário "Pipeline incompleto" passa a descrever o evento `error` com a
  mensagem real, em vez de HTTP 400.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `quality-certification`: sem o requisito de corte por caracteres; a recusa por
  pipeline incompleto é evento `error`, não status 400.

## Impact

- `skills.js`: `truncateAula` removida (não exportada, sem nenhuma chamada).
- `tests/integration/avaliacao-integral.test.js`: a varredura estática cobre os
  dois arquivos.
- Nada muda em execução: a função já não era chamada. O que muda é que não há
  mais como chamá-la sem o teste acusar.

## Non-goals

- **Mexer na forma de avaliar.** A análise por módulo com síntese final
  continua sendo a de `full-content-evaluation`.
- **Fazer a mensagem nomear as etapas que faltam**, como a spec prometia. A
  mensagem atual cita a Etapa 5, que é a única pré-condição real da rota; a spec
  passa a dizer o que o código faz. Melhorar a mensagem é outra decisão.
- **As demais recusas descritas como 400** em outras capabilities, que saem na
  change `alinhar-specs-ao-codigo`.
