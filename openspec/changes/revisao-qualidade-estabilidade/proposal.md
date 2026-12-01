## Why

A etapa de Revisão de Qualidade apresenta dois problemas críticos: a conexão SSE cai em cursos com 12–15 aulas por ausência de heartbeat e falta de flush nos eventos, e o gate de score (`scoreAulaSkill`) descarta a maioria das melhorias do modo estruturado gastando 2 chamadas LLM por aula sem ganho real, pois o revisor já fez curadoria ao editar a seção "Melhorias a serem Aplicadas".

## What Changes

- **Estabilidade SSE:** adicionar heartbeat periódico (`setInterval` a cada 15 s enviando `: ping\n\n`), `res.flush()` após todo `res.write()`, TCP keepalive/nodelay no socket e header `X-Accel-Buffering: no` em `sseHeaders()`
- **Progress no map-reduce:** enviar evento `progress` antes de cada chamada `chamarOpenAI` de seção (map-reduce de aulas grandes), eliminando silêncio prolongado na wire
- **Eliminar gate de score no modo estruturado:** quando o revisor fez upload do `.docx` curado (`!modoLegado`), aceitar as melhorias sempre, sem chamar `scoreAulaSkill` — o gate permanece ativo apenas no `modoLegado`

## Capabilities

### New Capabilities

Nenhuma — são correções em capabilities existentes.

### Modified Capabilities

- `revisao-qualidade`: o comportamento de aceitar/rejeitar melhorias muda — no modo estruturado o gate de score é desativado; adicionar requisito de estabilidade SSE para streams longos

## Impact

- `server.js`: funções `sseHeaders` (~2039), `send` (~2046), rota `GET /api/revisao-qualidade` (~5718), `revisarAula` (~4491), rota `GET /api/aplicar-melhorias/confirmar` (~6274)
- Nenhuma dependência nova
- Todas as rotas SSE existentes ganham `flush()` e keepalive automaticamente via mudança em `sseHeaders`/`send`
- Economia estimada: ~50 % das chamadas LLM no fluxo de aplicar melhorias (elimina `scoreAulaSkill` por aula no modo estruturado)

## Non-goals

- Não redesenhar a revisão de qualidade como "revisão global" (mudança de design maior, avaliada separadamente)
- Não alterar o `scoreAulaSkill` em si — apenas remover sua chamada no modo estruturado
- Não adicionar reconexão/resume ao stream SSE (problema de infraestrutura fora do escopo)
