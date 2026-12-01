## Context

Dois bugs independentes detectados em produção com curso de 60 h / 60 min.

**Bug 1:** `planoEnsinoSkill` gera módulos sem saber o número de aulas esperado. `planLessonsSkill` tenta dividir esses módulos em N aulas, mas quando a granularidade do plano não é compatível o LLM resiste e o retry aceita o resultado "mais próximo" (47 em vez de 60), emitindo apenas um `warn`.

**Bug 2:** `GET /api/conteudo` não tem pausa entre aulas. Cada aula faz 5-7 chamadas à API OpenAI; em cursos longos a densidade satura cotas de RPM/TPM e gera erros TCP/503 que o `comRateLimit` não absorve (só 2 retentativas).

## Goals / Non-Goals

**Goals:**
- Bug 1: fazer o plano de ensino ciente do número de aulas para que a granularidade dos módulos seja compatível com `planLessonsSkill`.
- Bug 2: adicionar pausa configurável entre aulas, replicando o padrão de `PESQUISA_MODULOS_PAUSA_MS`.

**Non-Goals:**
- Não adicionar terceira tentativa a `planLessonsSkill`.
- Não alterar o algoritmo de retry de `comRateLimit`.
- Não modificar o paralelismo em `/api/conteudo`.

## Decisions

**Bug 1 — passar `numAulas` ao `planoEnsinoSkill`** (alternativa rejeitada: adicionar 3ª tentativa no retry). O problema está na origem: o LLM gera módulos sem saber quantas aulas são necessárias. Corrigir na origem evita o problema para todos os cursos.

**Bug 2 — `CONTEUDO_PAUSA_MS` via env var, padrão 2000 ms** (alternativa rejeitada: hardcoded delay). Env var permite ajuste sem redeploy, igual ao padrão de `PESQUISA_MODULOS_PAUSA_MS` (linha 4097 de server.js). Usar `Number(env ?? default)` em vez de `parseInt(env) || default` para suportar valor `0` (testes).

**Pausa aplicada no `trabalhador()`** após `processar(i)` e antes de puxar a próxima aula — só ocorre quando há próxima aula (`proximo < aulas.length`), evitando pausa desnecessária ao final.

## Risks / Trade-offs

[Cursos curtos com CONTEUDO_PAUSA_MS=2000] → Geração levemente mais lenta (ex.: 10 aulas = +18 s). Aceitável; ajustável via env var.

[Bug 1 — LLM ainda pode não convergir] → Se o plano de ensino retornar módulos muito agregados, o LLM de divisão pode não atingir N exato. O retry de `planLessonsSkill` continua como segunda linha de defesa. Para casos extremos, o usuário regenera o plano de ensino.
