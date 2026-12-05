## Why

Quando o servidor é reiniciado durante a geração de conteúdo (por queda de conexão, `Ctrl+C` ou restart manual), o sistema regenera todas as aulas do zero — inclusive as já concluídas e salvas em disco. A causa é que `saveProject` só grava `estadoAulas` ao final de TODAS as aulas; após restart, `sess.estadoAulas` fica vazio e `aulaJaCompleta` retorna `false` para todas. Isso desperdiça recursos, tempo e pode retrigar o disjuntor de orçamento. Correção é crítica para o fluxo de trabalho do usuário. (Relacionado a G04 — sessão in-memory reconstruível do disco.)

## What Changes

- `GET /api/conteudo` restaura `sess.estadoAulas` do `projeto.json` antes do loop de geração quando a sessão foi recriada após restart do servidor
- `saveProject(sess)` é chamado incrementalmente após cada aula completa (não apenas ao final de todas), garantindo que `projeto.json` sempre reflita o progresso real
- Nova UI na Etapa 5: banner "↻ Retomar geração" aparece quando há aulas já persistidas em disco mas a geração foi interrompida, permitindo ao usuário retomar explicitamente sem risco de regenerar aulas completas

## Capabilities

### New Capabilities

- `retomar-geracao-ui`: Botão de retomada de geração na Etapa 5 quando há aulas parcialmente geradas salvas em disco e a sessão está sem geração ativa

### Modified Capabilities

- `resumable-generation`: Adicionar cenário de retomada após restart do servidor — `estadoAulas` é restaurado do disco e aulas já completas são puladas

## Non-goals

- Reconexão SSE automática sem intervenção do usuário
- Retomada automática sem confirmação explícita do usuário
- Retomada de geração de plano de aula (coberta pela spec `resumable-generation` existente)

## Impact

- `server.js`: dois pontos — lazy restore de `estadoAulas` antes do loop (~linha 4391) e `saveProject` incremental após cada aula completa (~linha 4545)
- `public/app.js`: lógica para detectar aulas parcialmente geradas e exibir banner "Retomar geração" na Etapa 5
- `projeto.json`: passa a conter `estadoAulas` atualizado progressivamente durante a geração, não apenas ao final
