'use strict';

// O modo de geração do conteúdo NÃO é imposto aqui: a suíte roda no padrão de
// produção (`secoes`), que é o caminho que precisa ser provado. Um teste que
// dependa da passada única declara CONTEUDO_MODO=unico no próprio arquivo, com
// o motivo ao lado — ver a capability test-verification-baseline, requisito
// "A suíte exercita o modo de geração de produção".

// Pesquisa por módulo: os testes herdados chamam /api/conteudo direto,
// sem a etapa de pesquisa por módulo, e sem pausa entre módulos.
// tests/integration/pesquisa-modulos.test.js liga a exigência explicitamente.
process.env.PESQUISA_MODULOS_OBRIGATORIA = 'false';
process.env.PESQUISA_MODULOS_PAUSA_MS = '0';

// Pausa entre aulas desligada nos testes (em produção é 2000 ms via CONTEUDO_PAUSA_MS).
process.env.CONTEUDO_PAUSA_MS = '0';

// Espera de rate limit curta nos testes.
process.env.RATE_LIMIT_BACKOFF_BASE_MS = '10';

// Stall timeout curto nos testes (em produção é 120000 ms via STALL_TIMEOUT_MS).
process.env.STALL_TIMEOUT_MS = '5000';
// Sem retry de stall nos testes: a suíte não simula inatividade do stream.
process.env.STALL_MAX_RETRIES = '0';

// Retentativas transitórias reduzidas nos testes para não atrasar a suíte.
process.env.RATE_LIMIT_MAX_TRANSITORIAS = '2';
process.env.RATE_LIMIT_BASE_TRANSITORIA_MS = '10';

// O cache de pesquisa fica desligado na suíte (nunca grava na pasta do projeto); tests/unit/pesquisa-cache.test.js
// e tests/integration/pesquisa-cache.test.js criam o próprio cache em pasta temporária.
process.env.PESQUISA_CACHE = 'false';

// Logs estruturados silenciados na suíte (tests/unit/logger.test.js cria o próprio logger).
process.env.LOG_LEVEL = 'silent';

// A suíte nunca envia spans ao Langfuse real do desenvolvedor (o .env pode ter LANGFUSE_ENABLED=true).
// Os testes de observabilidade ligam a flag no próprio arquivo, sempre com fetch simulado.
process.env.LANGFUSE_ENABLED = 'false';

// Ambiente do Langfuse separado do uso real: a suíte nunca mistura dados com o ambiente de desenvolvimento.
process.env.LANGFUSE_ENVIRONMENT = 'teste';
