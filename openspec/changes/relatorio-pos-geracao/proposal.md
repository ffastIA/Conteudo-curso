## Why

Após a geração de conteúdo, o usuário não recebe um resumo consolidado do resultado (quantas aulas completas, curtas ou incompletas), dificultando a identificação de problemas. Além disso, o disjuntor de orçamento (`uso.disjuntor`) nunca é limpo automaticamente ao término da geração, bloqueando rodadas futuras desnecessariamente.

## What Changes

- Exibe relatório resumido no log da UI (totais de completas / curtas / incompletas) ao receber o evento `done` da geração de conteúdo
- Limpa `uso.disjuntor` automaticamente no servidor quando a geração de todas as aulas conclui (com ou sem aulas incompletas), uma vez que o objetivo da rodada foi atingido

## Capabilities

### New Capabilities

- `generation-completion-report`: Relatório ao usuário sobre o resultado da geração exibido no log da Etapa 5 ao receber o evento `done`

### Modified Capabilities

- `cost-circuit-breaker`: Adicionar cenário de limpeza automática do disjuntor ao concluir a geração (complementa o comportamento de "reset só manual" — o reset manual continua necessário para interromper uma rodada em curso; a limpeza automática se aplica apenas ao final de uma rodada concluída)

## Non-goals

- Relatório detalhado por motivo de truncamento (já coberto pelos badges individuais de `renderEstadosAulas`)
- Exportação ou envio do relatório
- Limpeza do disjuntor em outros pontos além do final da geração completa de todas as aulas

## Impact

- `server.js`: linha ~4598, após `saveProject(sess)`, adicionar limpeza de `sess.uso.disjuntor`
- `public/app.js`: função `onDone` em `executarConteudo` (~linha 1168), adicionar cálculo de totais e `addLog`
