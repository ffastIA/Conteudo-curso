## Context

`planLessons()` (`server.js`) pede à IA a divisão do curso em `numAulas` aulas,
faz **uma** retentativa quando o número vem errado e, se ela também erra, fica
com o resultado mais próximo e retorna como se tivesse dado certo. O chamador
não distingue acerto de aproximação: `aulas.length` segue para o `total` do
prompt de cada aula, para o manifesto `plano_aula_progresso.json` e para a
Etapa 5.

Três regras do projeto discordam sobre o que o número significa — o requisito
da quantidade manda usar o mais próximo e seguir; o requisito de
reaproveitamento da Etapa 5 chama a fórmula de "mínimo estimado"; e a retomada
da Etapa 4 compara por igualdade exata. A terceira é a que produz o prejuízo
silencioso: um manifesto com quantidade divergente nunca bate com `numAulas`,
então **toda** execução seguinte replaneja do zero e regera todos os planos.

A decisão do usuário (09/12/2026) encerra a ambiguidade: `numAulas` é alvo
exato, a prioridade é fazer todo o conteúdo caber nesse total, e a divergência
que resistir às tentativas devolve o curso à curadoria (Etapa 2.5) para a
retirada de um tema.

Restrições do projeto que valem aqui: toda operação assíncrona fala SSE; nenhuma
dependência npm nova; o contrato de `sse-error-contract` reserva `error` para
recusa de pré-condição; e o repositório é público — nada de dado de curso real
nos artefatos ou nos testes.

## Goals / Non-Goals

**Goals:**

- A quantidade de aulas aceita é exatamente `numAulas`, sempre.
- Esgotadas as tentativas, nada é gasto no laço de aulas e a decisão é do usuário.
- A decisão oferecida é acionável: diz quantas aulas sobraram, quantos temas a
  curadoria aprovou e para onde ir.
- As três regras que hoje discordam passam a dizer a mesma coisa.
- O caminho feliz (a IA acerta de primeira) não fica mais lento nem mais caro.

**Non-Goals:**

- Cortar tema automaticamente para fazer caber.
- Regerar o plano de ensino sozinho depois da curadoria.
- Mudar a fórmula `carga × 60 ÷ duração`.
- Dar reconexão automática à Etapa 4.
- Qualquer coisa sobre execuções simultâneas (change `uma-geracao-por-vez`).

## Decisions

### D1 — Evento SSE próprio (`aulas_nao_cabem`), não `error` nem `done`

A situação não é falha nem conclusão: é uma decisão do usuário. O projeto já
tem exatamente esse terceiro estado — o evento `divergencia` da Etapa 2, que o
servidor emite antes de gastar qualquer busca e que o cliente trata fechando o
stream e abrindo um painel com botões (`server.js`, rota `/api/search`;
`public/app.js`, `onDivergencia`). Reusar a forma, não o nome: `divergencia` já
significa "nome e público não batem com os objetivos", e sobrecarregá-lo faria
dois painéis diferentes dependerem do mesmo tipo.

*Alternativas descartadas:* `error` — violaria `sse-error-contract`, que reserva
`error` para recusa de pré-condição, e acenderia a faixa de erro da UI;
`warning` + prosseguir — é o defeito atual com outra cor.

### D2 — Parar antes do laço, não no meio

A verificação acontece ao fim de `planLessons()`, antes de gravar o manifesto e
antes da primeira chamada `plano-aula.aula`. Assim a execução malsucedida custa
apenas as tentativas de divisão (`modeloEconomia`, o modelo barato), e não os
20+ planos individuais. É o mesmo princípio que a Etapa 2 aplica ao checar a
divergência **antes** das buscas.

### D3 — Mais tentativas, e o prompt pede consolidação

O teto passa de 2 para um valor configurável por env (padrão 3 no total). O
custo marginal é baixo: `planLessonsSkill` roda no modelo econômico e devolve
JSON curto. O que muda de verdade é o texto da correção: hoje ele só repete o
número exigido; passa a mandar **fundir tópicos** para caber, dizendo
explicitamente que nenhum tema aprovado pode sair. Sem isso, o caminho natural
do modelo para reduzir o número é descartar conteúdo — exatamente o que o
usuário não quer.

*Alternativa descartada:* cortar ou juntar o array no servidor (`slice`, fusão
mecânica de duas aulas). Produz títulos e objetivos incoerentes, e a quantidade
ficaria certa com o conteúdo errado — pior que o defeito atual, porque invisível.

### D4 — A causa provável está a montante, e o painel diz isso

`planoEnsinoSkill` já recebe `numAulas` e instrui o modelo a distribuir os
módulos nesse total; e cada tema aprovado na curadoria **deve** aparecer em ao
menos um módulo (bloco `## Temas aprovados para o plano`, `skills.js`). Quando o
plano de ensino carrega mais temas do que `numAulas` aulas comportam, nenhuma
retentativa na Etapa 4 resolve — o excesso já está no insumo. Daí a devolução à
curadoria ser o caminho certo, e daí o painel mostrar a contagem de temas
aprovados ao lado da contagem de aulas: é o número que o usuário vai mexer.

### D5 — A Etapa 5 avisa, mas não replaneja

Com alvo exato, a frase "a fórmula é um mínimo estimado" sai do requisito de
reaproveitamento. Mas a reação a uma lista maior que o esperado **não** passa a
ser replanejar: nesse ponto a Etapa 4 já gravou o manifesto e os
`plano_aula{NN}.txt`, e replanejar dentro da Etapa 5 os invalidaria em silêncio
— trocaria um defeito silencioso por outro. A Etapa 5 reaproveita a lista e
emite `warning` apontando a Etapa 4. A regra de replanejar quando a lista é
**mais curta** que o esperado fica como está.

### D6 — Manifesto legado é descartado com explicação

Projetos gerados antes desta change podem ter manifesto com 21 ou 22 aulas.
Hoje eles são descartados em silêncio e replanejados a cada execução. Passam a
ser descartados com uma mensagem de progresso que nomeia o motivo. Nenhuma
migração de arquivo é necessária: o manifesto é descartável por natureza.

## Risks / Trade-offs

- **O usuário fica travado se o modelo insistir no erro** → o painel nunca é um
  beco sem saída: leva à Etapa 2.5 com o número de temas à vista. E como a
  divergência quase sempre vem do plano de ensino carregar temas demais, o
  caminho oferecido é o que de fato resolve.
- **Mais tentativas custam mais no caminho infeliz** → o teto é configurável, e
  as tentativas usam `modeloEconomia` com saída JSON curta; o caminho feliz
  (acerto na primeira) não ganha nenhuma chamada.
- **Um curso legítimo cuja divisão natural não é exatamente `numAulas`** → é a
  decisão explícita do usuário tratar o número como alvo exato; o painel dá a
  saída, e a sobra fica visível em vez de virar carga horária estourada.
- **Evento SSE novo em cliente antigo** → não há cliente antigo: a UI é servida
  pelo mesmo processo. Ainda assim, um `type` desconhecido é ignorado pelo
  `streamSSE` atual, então o pior caso é o stream fechar sem painel, não um erro.
- **Testar sem gastar API** → o mock de `tests/__mocks__/openai.js` já permite
  encadear respostas por chamada; os cenários de divergência se montam com ele.

## Migration Plan

Não há migração de dados. Manifesto divergente existente é descartado na
primeira execução seguinte, com aviso (D6). Rollback é reverter o commit: os
arquivos em disco continuam legíveis pelo código antigo.

## Open Questions

- O teto de tentativas (padrão 3) é suficiente na prática? Só a execução com
  curso real responde; o valor fica em env justamente para ajustar sem deploy.
- Vale, numa change futura, a Etapa 3 recusar um plano de ensino cujos módulos
  declarados já não cabem em `numAulas` — isto é, mover a verificação para
  antes da Etapa 4? Fora de escopo aqui, mas é onde o problema nasce (D4).
