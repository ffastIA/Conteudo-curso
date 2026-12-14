## Context

A Etapa 5 de um curso de 20 aulas mantém uma única resposta SSE aberta por
dezenas de minutos. O servidor já sabe retomar (`aulaJaCompleta` pula aulas
completas; `saveProject` grava `estadoAulas` após cada aula), mas nada no
caminho mantém a conexão viva nem reage à queda dela.

A change arquivada `2026-12-05-retomada-reconexao` entregou a retomada manual e
declarou a reconexão automática como non-goal. Esta change reverte essa
decisão: com 20 aulas, exigir que o usuário vigie a tela não é uma opção.

## Goals / Non-Goals

**Goals**

- A conexão não cai por inatividade numa geração longa.
- Caindo, o sistema retoma sozinho do ponto certo, com teto.
- Esgotado o teto, o usuário fica com a tela num estado utilizável e com o
  caminho de retomada visível.
- Nenhum caminho de código refaz trabalho já pago.

**Non-Goals**

- Retomada em granularidade de seção.
- Substituir `EventSource`.
- Reconectar rotas curtas (curadoria).

## Decisions

### 1. Heartbeat por rota, via helper — não em `sseHeaders`

A decisão D1 da change `2026-12-01-revisao-qualidade-estabilidade` foi não pôr
o heartbeat em `sseHeaders` para não acoplar rotas curtas ao ciclo. A decisão
continua válida; o erro foi aplicá-la a uma rota só. O padrão vira
`heartbeatSSE(res, ms = 15_000)`, devolvendo `parar()` para o `finally`, e é
aplicado às rotas longas de forma explícita — quem lê a rota vê que ela tem
heartbeat.

O payload é o comentário SSE `: ping\n\n`, ignorado pelo `EventSource` e
invisível para `es.onmessage`. Nenhuma mudança de contrato no cliente.

### 2. Reconexão controlada pelo cliente, não a nativa do `EventSource`

O `EventSource` reconecta sozinho por especificação, e hoje `es.close()` mata
isso. Poderíamos apenas remover o `close()` — mas a reconexão nativa reabre a
**mesma URL**, o que para `?refazer=1` significaria apagar `estadoAulas` e
recomeçar o curso do zero, sem teto e sem aviso.

Por isso a reconexão fica explícita no cliente: `close()` continua, e quem
decide o que pedir é `executarConteudo`, que conhece o estado das aulas.

### 3. O contador conta falhas **consecutivas**

Se o contador fosse acumulativo, uma geração de uma hora com três quedas
espaçadas esgotaria o teto sem motivo. Zerando ao primeiro evento da nova
conexão, o teto passa a significar "o servidor não está respondendo agora", que
é o caso em que parar é correto.

Backoff 2s → 4s → 8s → 16s → 30s (teto). Cinco tentativas cobrem ~60s de
indisponibilidade — o bastante para uma oscilação de rede ou um proxy que
derrubou a conexão ociosa.

**O que a reconexão NÃO resolve: restart do servidor.** A sessão vive só em
`sessions[id]`, em memória; reiniciar o processo a descarta, e a requisição
seguinte chega com `config` vazia, sem como saber de que curso se trata. A
reconexão então não tem o que retomar: `GET /api/conteudo` recusa com evento
`error` ("a sessão do curso não está mais ativa"), e a UI encerra a etapa com o
banner de retomada visível. Sem essa recusa a rota seguiria para `planLessons`
com `config` vazia e planejaria um curso novo — gasto real de API disparado
automaticamente, sem o usuário pedir. Persistir a sessão em disco para retomar
de verdade após restart é outra change.

### 4. Normalizar o que a reconexão pede

É o detalhe que decide se a retomada ajuda ou atrapalha:

| Chamada original | A reconexão pede | Por quê |
|---|---|---|
| `{}` | `{}` | o servidor pula as completas |
| `{ refazer: true }` | `{}` | `?refazer=1` faz `sess.estadoAulas = {}` e recomeçaria do zero |
| `{ aulas: [3,7,9] }` | `{ aulas: <ainda pendentes> }` | com `alvo` setado, `aulaJaCompleta` é ignorada e as já refeitas voltariam à fila |

A intenção do usuário ("refaça tudo") já foi cumprida na primeira conexão, que
limpou o estado; da segunda em diante o que resta é terminar.

### 5. `.partial` também na desconexão

Hoje só `ehErroDeGovernanca(err)` chama `guardarParcialAula`. Uma desconexão
descarta as seções já escritas da aula em curso. Gravar o parcial não acelera a
retomada (`aulaJaCompleta` exige estado `completa`/`curta`), mas evita perda
silenciosa e dá material de diagnóstico. O `.txt` oficial continua intocado —
aula incompleta nunca vira conteúdo oficial.

### 6. Guarda de stream ativo

`onError` reabilita `btnConteudo` antes de o modal de decisão abrir, então um
clique durante o modal abre um segundo stream no mesmo painel. Rastrear o
`EventSource` ativo e recusar um segundo é mais simples e mais seguro do que
reordenar os callbacks, e cobre também o caso de a reconexão automática
coincidir com um clique manual.

## Risks / Trade-offs

- **O heartbeat mascara, não cura.** Se a causa real for outra (proxy,
  antivírus, suspensão da máquina), o ping não resolve — por isso o log de
  desconexão com tempo decorrido entra junto, para a próxima ocorrência ser
  diagnosticável em vez de adivinhada.
- **Reconexão automática consome crédito de API** ao refazer a aula
  interrompida. Mitigado pelo teto e pelo fato de as aulas concluídas serem
  puladas.
- **A reconexão chama `executarConteudo`, que chama `confirmarEstimativa`.**
  Esse diálogo só abre quando a estimativa passa do saldo; nesse caso a
  retomada espera um clique, o que é o comportamento desejado.
- **Timeouts HTTP explícitos** mudam o comportamento de todas as rotas, não só
  das SSE. Os valores escolhidos são permissivos para streaming e não afetam
  requisições curtas.

## Migration Plan

Nenhuma. Não há mudança de formato em disco nem no contrato SSE — `: ping` é
comentário e os eventos existentes continuam iguais. Projetos no meio de uma
geração continuam retomáveis pelo banner manual, como hoje.

## Open Questions

Nenhuma.
