# Spec Delta

## REMOVED Requirements

### Requirement: Teto uniforme de tokens de saída por aula

## ADDED Requirements

### Requirement: Orçamento de saída derivado da meta declarada
Toda chamada de geração de conteúdo SHALL derivar seu `max_tokens` do tamanho declarado no próprio pedido, por um fator de conversão palavra→token e uma margem de segurança documentados, e SHALL NOT ser emitida com orçamento acima do teto de saída do modelo configurado. Quando a resposta terminar com `finish_reason: length`, o sistema SHALL emitir aviso SSE (`warning`) e registrar o corte via `logger`.

#### Scenario: Orçamento proporcional ao pedido
- **WHEN** uma seção com meta de 600 palavras e outra com meta de 2.160 palavras são geradas
- **THEN** cada chamada recebe `max_tokens` derivado da sua própria meta, e ambas ficam com a mesma margem relativa de folga

#### Scenario: Teto do modelo nunca é ultrapassado
- **WHEN** o orçamento derivado de uma meta excederia o teto de saída do modelo
- **THEN** o valor é limitado ao teto antes da chamada, e o sistema avisa em vez de emitir um pedido que não cabe

#### Scenario: Corte continua sendo sinalizado
- **WHEN** uma geração termina com `finish_reason: length` apesar da margem
- **THEN** o cliente recebe evento `warning` informando possível conteúdo incompleto e o corte é registrado no log

#### Scenario: Nenhum pedido é emitido sem tamanho declarado
- **WHEN** uma chamada de geração de conteúdo é construída
- **THEN** existe um tamanho declarado no pedido do qual o orçamento deriva; não há chamada cujo teto seja escolhido independentemente do que foi pedido
