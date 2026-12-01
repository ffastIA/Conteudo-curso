## ADDED Requirements

### Requirement: Estabilidade do stream SSE para cursos longos
O stream SSE de `GET /api/revisao-qualidade` SHALL manter a conexão ativa durante toda a geração, independentemente do número de aulas ou da duração de cada chamada LLM. O sistema SHALL enviar um heartbeat periódico (`): ping`) a cada 15 segundos para evitar que proxies encerrem a conexão por timeout. `sseHeaders` SHALL configurar o socket com TCP keepalive e Nagle desativado, e SHALL incluir o header `X-Accel-Buffering: no` para prevenir buffering de proxy. `send()` SHALL chamar `res.flush()` imediatamente após `res.write()` para garantir que cada evento chegue ao browser sem aguardar buffer cheio. Para aulas grandes processadas via map-reduce, o sistema SHALL emitir um evento `progress` antes de cada chamada de seção, mantendo atividade na wire durante o processamento silencioso.

#### Scenario: Heartbeat mantém conexão em curso longo
- **WHEN** `GET /api/revisao-qualidade` é iniciado para um curso com 15 aulas
- **THEN** o servidor envia `: ping` a cada 15 segundos enquanto o stream estiver ativo
- **THEN** o heartbeat é cancelado (`clearInterval`) quando o stream encerra, com sucesso ou com erro

#### Scenario: Eventos chegam imediatamente ao browser
- **WHEN** `send(res, { type: 'progress', ... })` é chamado
- **THEN** `res.flush()` é invocado logo após, forçando o envio antes de qualquer buffer de compressão ou de proxy

#### Scenario: Progress durante map-reduce de aula grande
- **WHEN** uma aula é grande demais para uma única chamada e é processada em N seções sequenciais
- **THEN** o cliente recebe um evento `progress` antes de cada chamada de seção, ex: "Aula 12: avaliando seção 2 de 3…"
- **THEN** nenhuma seção é processada em silêncio total na wire

#### Scenario: Headers de conexão persistente enviados
- **WHEN** qualquer rota SSE chama `sseHeaders(res)`
- **THEN** o header `X-Accel-Buffering: no` está presente na resposta
- **THEN** `res.socket.setKeepAlive(true)` e `res.socket.setNoDelay(true)` são configurados quando o socket está disponível
