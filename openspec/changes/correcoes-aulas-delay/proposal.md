## Why

Dois bugs independentes detectados em um curso de 60 h / 60 min por aula:
1. O sistema gerou 47 aulas em vez de 60 — `planoEnsinoSkill` não recebia o número esperado de aulas, gerando módulos com granularidade incompatível com `planLessonsSkill`.
2. Erro de conexão na aula 15 — `/api/conteudo` não tem pausa entre aulas; em cursos longos, a densidade de chamadas à API satura a cota e provoca falhas de TCP/503 que o retry atual não absorve.

## What Changes

- `planoEnsinoSkill` passa a receber `numAulas` e inclui no prompt a instrução de estruturar módulos coerentemente com esse total.
- O endpoint `/api/plano-ensino` calcula `numAulas = carga×60 / duracao` e passa ao skill.
- `/api/conteudo` ganha `CONTEUDO_PAUSA_MS` (padrão 2000 ms) aplicado entre cada aula no loop de workers — replicando o padrão de `PESQUISA_MODULOS_PAUSA_MS`.
- `.env.example` documenta a nova variável.

## Capabilities

### New Capabilities

- `conteudo-pausa-entre-aulas`: pausa configurável entre gerações de aulas em `/api/conteudo`.

### Modified Capabilities

- `plano-ensino`: `planoEnsinoSkill` recebe e usa `numAulas` para orientar a criação de módulos.

## Non-goals

- Não adiciona terceira tentativa a `planLessonsSkill` (a correção na origem é suficiente).
- Não altera o algoritmo de retry de `comRateLimit`.
- Não modifica o comportamento do paralelismo em `/api/conteudo`.

## Impact

- `skills.js`: assinatura e prompt de `planoEnsinoSkill`.
- `server.js`: endpoint `/api/plano-ensino` (calcular + passar `numAulas`); endpoint `/api/conteudo` (constante + delay no `trabalhador()`).
- `.env.example`: nova variável `CONTEUDO_PAUSA_MS`.
