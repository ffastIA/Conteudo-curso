## Why

A geração do plano de aula em cursos longos (≥ 40 aulas) para abruptamente quando a API OpenAI fica silenciosa por mais de 45 s durante o streaming de uma aula — sem retentativa por aula, o erro termina todo o endpoint e as aulas seguintes nunca são geradas. O usuário perde o progresso da sessão atual e precisa reiniciar manualmente.

## What Changes

- **Try/catch por aula** no loop de `/api/plano-aula`: uma falha isolada (stall esgotado, erro transitório) emite um aviso SSE e continua para a aula seguinte em vez de terminar todo o handler.
- **Verificação de completude antes de gravar o consolidado**: `persistStage` só é chamado se todos os arquivos `plano_aula{NN}.txt` existirem; caso contrário envia `done` com `incompleto: true` para sinalizar ao frontend que uma nova execução é necessária.
- **Sem mudança no mecanismo de retomada**: o comportamento já existente (manifesto + arquivos individuais) é preservado integralmente.

## Capabilities

### New Capabilities

- `plano-aula-loop-resiliente`: Loop de geração do plano de aula tolerante a falhas por aula — continua para a aula seguinte quando uma aula falha, persiste o consolidado apenas quando todas as aulas estão prontas.

### Modified Capabilities

- `resumable-generation`: O sinal `done` passa a incluir o campo opcional `incompleto: true` quando nem todas as aulas foram geradas com sucesso na execução atual.

## Non-goals

- Não implementar retry por aula dentro do loop (o retry já existe em `streamSkillToClient` via `STALL_MAX_RETRIES`).
- Não alterar a lógica de retomada (manifesto + `plano_aula{NN}.txt`) — ela permanece inalterada.
- Não modificar outros endpoints (`/api/conteudo`, `/api/roteiro`, etc.) — a mudança é cirúrgica em `/api/plano-aula`.
- Não exibir quais aulas faltam no frontend (escopo futuro).

## Impact

- `server.js`: loop de aulas em `/api/plano-aula` (~linha 3965) e bloco de consolidação (~linha 3973)
- Nenhuma dependência nova
- Comportamento do frontend: evento `done` com `incompleto: true` pode ser ignorado por versões antigas sem quebrar nada
