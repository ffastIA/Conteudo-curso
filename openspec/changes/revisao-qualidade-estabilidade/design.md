## Context

A rota `GET /api/revisao-qualidade` processa 1 chamada LLM por aula de forma sequencial. Em cursos com 15 aulas, o stream SSE permanece ativo por 5–30 minutos. Nesse intervalo, a ausência de heartbeat e de flush faz com que proxies (nginx, AWS ALB, Cloudflare) silenciosamente encerrem a conexão TCP — o browser reconecta mas o servidor reinicia do zero.

Paralelamente, `GET /api/aplicar-melhorias/confirmar` chama `scoreAulaSkill` (gpt-4o-mini) para cada aula no modo estruturado, mesmo quando o revisor curou a lista de melhorias. O judge descarta a maioria das melhorias por delta de score < 0.02, desperdiçando 1 chamada LLM por aula sem ganho real.

## Goals / Non-Goals

**Goals:**
- Eliminar quedas de conexão SSE em cursos com 12–15+ aulas via heartbeat, flush e headers corretos
- Reduzir ~50% das chamadas LLM no fluxo de aplicar melhorias eliminando o judge no modo estruturado
- Manter o gate de score ativo no modo legado (salvaguarda legítima para texto livre)

**Non-Goals:**
- Reconexão/resume de stream SSE (infraestrutura fora do escopo)
- Redesenho do `scoreAulaSkill` ou da rubrica de julgamento
- Substituição da revisão por-aula por uma "revisão global" holística (decisão de design futura)
- Alteração do comportamento de continuação de resposta truncada

## Decisions

### D1 — Heartbeat via `setInterval` na rota, não em `sseHeaders`

**Decisão:** `setInterval` a cada 15 s enviando `: ping\n\n` (comentário SSE) criado no início da rota e limpo no `finally`. Não modificar `sseHeaders` para não acoplar o ciclo à rota — outras rotas SSE mais curtas não precisam de heartbeat.

**Alternativa descartada:** middleware de keepalive global — afetaria todas as rotas SSE, incluindo as de pouca duração.

### D2 — `res.flush()` em `send()` globalmente

**Decisão:** adicionar `if (typeof res.flush === 'function') res.flush()` após o `res.write()` em `send()`. A função `flush` só existe quando compression middleware (`compression`) está ativo — a chamada é no-op quando não está, tornando a mudança segura para todas as rotas.

**Por que global:** qualquer rota SSE se beneficia de flush imediato; não há risco de regressão pois `res.write()` + `flush()` é idempotente.

### D3 — TCP keepalive e `X-Accel-Buffering` em `sseHeaders`

**Decisão:** adicionar `X-Accel-Buffering: no` e `socket.setKeepAlive(true, 10000)` + `socket.setNoDelay(true)` em `sseHeaders` — aplicável a todas as rotas SSE, que se beneficiam universalmente.

### D4 — Estender bypass do gate para todo o modo estruturado

**Decisão:** alterar `const forcadaPorUser = !sess.modoLegadoMelhorias && !!observacoes[i]?.forcado` para `const forcadaPorUser = !sess.modoLegadoMelhorias`.

**Raciocínio:** o revisor curou a lista de melhorias ao editar a seção estruturada; confiar nessa curadoria humana é mais correto do que submeter cada item a um judge de gpt-4o-mini com threshold de 0.02. O gate permanece ativo no modoLegado (texto livre não curado).

**Alternativa descartada:** remover o gate completamente — o modoLegado precisa de salvaguarda pois as instruções vêm de "Observações do Revisor" livres que podem introduzir regressões.

### D5 — `progress` antes de cada chamada map-reduce de seção

**Decisão:** enviar evento `{ type: 'progress', message: '...' }` antes de cada `chamarOpenAI` na fase de map de `revisarAula`. Isso quebra o silêncio na wire e mantém o heartbeat com atividade real.

**Por que não apenas heartbeat:** o heartbeat resolve o idle timeout do proxy; o progress event adicional informa o usuário da atividade real e reduz a aparência de travamento.

## Risks / Trade-offs

| Risco | Mitigação |
|---|---|
| Flush frequente aumenta overhead de I/O | Negligível — cada evento já era um `res.write()` separado; flush é syscall leve |
| Eliminar gate no modo estruturado pode persistir regressões | A rede de segurança de duplicação e a guarda de truncamento continuam ativas; o revisor humano valida antes do próximo ciclo |
| `socket.setNoDelay` desativa Nagle em todas as rotas SSE | Esperado — SSE é protocolo de streaming; Nagle prejudica latência de eventos |
