## Why

Quando a IA devolve uma divisão com mais aulas do que a carga horária comporta,
o sistema aceita o número errado e segue em frente anunciando sucesso: a tela
diz "22 aula(s) identificada(s). Gerando plano de cada uma..." e o único aviso
fica no log do servidor. A partir daí `aulas.length` vira a verdade do curso —
entra como `total` no prompt de cada aula, no manifesto e na base da Etapa 5 —
e o curso entregue estoura a carga horária contratada sem que ninguém decida
por isso.

Hoje isso é **especificado**, não acidental (`content-generation`, requisito
"Validação e correção automática da quantidade de aulas planejadas"), e as
regras do projeto se contradizem sobre o que o número significa: o mesmo spec
diz adiante que a fórmula é "um mínimo estimado" e que mais aulas é válido,
enquanto a retomada da Etapa 4 exige igualdade exata — razão pela qual um plano
com o número errado nunca retoma e cada nova execução regera todos os planos,
pagando de novo.

## What Changes

- **BREAKING (contrato de comportamento):** a quantidade de aulas passa a ser um
  **alvo exato**, não um resultado aproximado. Divergência persistente deixa de
  ser tolerada silenciosamente.
- Mais de uma retentativa de divisão (teto configurável), em vez de uma única.
- O prompt de correção passa a pedir **consolidação** — fundir tópicos para caber
  no total exigido —, nunca descarte de tema aprovado. Encaixar todo o conteúdo
  no total contratado é a prioridade.
- Persistindo a divergência, a etapa **para antes de gerar qualquer plano
  individual** (nenhuma chamada do laço é paga) e devolve a decisão ao usuário
  por um evento SSE próprio, no mesmo molde do evento `divergencia` já existente
  na Etapa 2: não é `error` nem `done`, fecha o stream e abre um painel.
- O painel é acionável: informa quantos temas a curadoria aprovou contra quantas
  aulas cabem e leva à Etapa 2.5 para retirar um tema, avisando que o plano de
  ensino precisa ser regerado antes de voltar à Etapa 4.
- As três regras que hoje discordam sobre o número passam a dizer a mesma coisa.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `content-generation`: o requisito "Validação e correção automática da
  quantidade de aulas planejadas" deixa de mandar usar o resultado mais próximo
  e seguir sem interromper; o requisito "Reaproveitamento do plano de aulas já
  existente" deixa de tratar a fórmula como mínimo estimado; e entra um
  requisito novo para a devolução à curadoria.

## Impact

- `server.js`: `planLessons()` e a rota SSE `GET /api/plano-aula` (inclusive a
  condição de retomada do manifesto `plano_aula_progresso.json`).
- `skills.js`: `planLessonsSkill` — texto do bloco de correção.
- `public/app.js` e `public/index.html`: tratamento do novo evento SSE e painel
  de decisão da Etapa 4.
- Nenhuma dependência npm nova. Nenhuma rota nova. O contrato SSE existente
  (`sse-error-contract`) é preservado: o evento novo não substitui `error`.
- Fluxo do usuário: um curso cuja divisão não fecha passa a exigir uma decisão
  antes de gastar com os planos individuais, em vez de gastar e entregar errado.
- Não resolve nenhum gap da §9 do PROJECT.md (os gaps de confiabilidade G05 e de
  qualidade G11 tratam de outros pontos).

## Non-goals

- Mudar a fórmula `carga × 60 ÷ duração` ou torná-la configurável.
- Retirar temas automaticamente para fazer o curso caber: a decisão de cortar
  conteúdo é do usuário, na curadoria, e nunca do modelo.
- Reescrever o plano de ensino automaticamente ao voltar da curadoria.
- Validar se cada aula é do tamanho certo — esta change conta aulas, não mede
  conteúdo (isso é `sectioned-lesson-generation`).
- Dar reconexão automática à Etapa 4 (hoje só a Etapa 5 a tem).
- Impedir duas gerações simultâneas — isso é a change `uma-geracao-por-vez`.
