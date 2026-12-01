## 1. Estabilidade SSE — headers e socket

- [x] 1.1 Em `sseHeaders()` (`server.js` ~linha 2039): adicionar `res.setHeader('X-Accel-Buffering', 'no')` e, quando `res.socket` existir, chamar `res.socket.setKeepAlive(true, 10_000)` e `res.socket.setNoDelay(true)`
- [x] 1.2 Em `send()` (`server.js` ~linha 2046): adicionar `if (typeof res.flush === 'function') res.flush()` imediatamente após o `res.write()`

## 2. Estabilidade SSE — heartbeat e progress no map-reduce

- [x] 2.1 Em `GET /api/revisao-qualidade` (`server.js` ~linha 5718): criar `const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15_000)` antes do loop de aulas e adicionar `clearInterval(heartbeat)` no bloco `finally` existente
- [x] 2.2 Em `revisarAula()` (`server.js` ~linha 4510): dentro do loop de seções do map-reduce (chamadas `chamarOpenAI` sequenciais por seção), emitir `send(res, { type: 'progress', message: \`Aula ${i+1}: avaliando seção ${n+1} de ${partes.length}…\` })` antes de cada chamada

## 3. Eliminar gate de score no modo estruturado

- [x] 3.1 Em `GET /api/aplicar-melhorias/confirmar` (`server.js` ~linha 6274): alterar `const forcadaPorUser = !sess.modoLegadoMelhorias && !!observacoes[i]?.forcado` para `const forcadaPorUser = !sess.modoLegadoMelhorias`
- [x] 3.2 No relatório de melhorias (`melhorias_aplicadas_<timestamp>.docx`): garantir que aulas aceitas no modo estruturado sejam registradas como "aceita (modo estruturado — gate de score desativado)" em vez de exibir scores numéricos nulos

## 4. Verificação

- [x] 4.1 Executar `npm test` e confirmar que todos os testes continuam verdes
- [x] 4.2 Verificar que o flag `forcadaPorUser` em modo legado (`modoLegadoMelhorias: true`) ainda chama `scoreAulaSkill` normalmente (gate preservado no modo legado)
