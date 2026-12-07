/**
 * @module observabilidade
 * @description Observabilidade das chamadas ao LLM com Langfuse (autohospedado,
 * opcional). Sem dependência npm: envia spans OTLP/HTTP JSON por `fetch` nativo.
 * Desligada quando `LANGFUSE_ENABLED`, as chaves ou o host não existem. Uma falha do
 * Langfuse nunca interrompe nem atrasa uma geração: o envio é assíncrono, em lote,
 * com timeout curto, e o erro vira só um aviso no log. Também calcula o custo em US$
 * de cada chamada a partir de `config/precos-modelos.json`.
 */
'use strict';

// Observabilidade das chamadas ao LLM com Langfuse (change observabilidade-langfuse).
// Sem dependência npm: envia spans OTLP/HTTP JSON por `fetch` nativo ao endpoint
// /api/public/otel/v1/traces (a API de ingestão em lote do Langfuse está obsoleta).
// Desligada quando LANGFUSE_ENABLED/chaves/host não existem. Falha do Langfuse
// nunca interrompe nem atrasa uma geração: o envio é assíncrono, em lote, com
// timeout curto, e o erro vira só um aviso no log local.

const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const als = new AsyncLocalStorage();

/**
 * Tamanho máximo da fila de spans aguardando envio.
 * @type {number}
 */
const FILA_MAX = 1000;
const LOTE_MAX = 50;
const INTERVALO_FLUSH_MS = 5_000;
const TIMEOUT_ENVIO_MS = 3_000;
const AVISO_INTERVALO_MS = 30_000;

// ── Preços e custo ──────────────────────────────────────────────────────────
/**
 * Lê a tabela de preços em `config/precos-modelos.json`.
 * @returns {{porMilhaoDeTokens: Object<string, {entrada: number, saida: number, entradaEmCache: (number|undefined)}>, moeda: (string|undefined), vigencia: (string|undefined), buscaWebPorChamadaUsd: (number|undefined)}}
 *   Tabela de preços, ou uma tabela vazia se o arquivo não puder ser lido.
 */
function carregarPrecos() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'config', 'precos-modelos.json'), 'utf-8'));
  } catch {
    return { porMilhaoDeTokens: {} };
  }
}

/**
 * Tokens de entrada atendidos pelo cache de prompt da OpenAI. Aceita o usage
 * normalizado (`cached_tokens`), o de chat (`prompt_tokens_details`) e o da
 * Responses API (`input_tokens_details`).
 * @param {?Object} usage
 * @returns {number} Tokens em cache (0 se ausente; nunca maior que o total de entrada).
 */
function tokensEmCache(usage) {
  const n = Number(usage?.cached_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? usage?.input_tokens_details?.cached_tokens);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const total = Number(usage?.prompt_tokens ?? usage?.input_tokens);
  return Number.isFinite(total) ? Math.min(n, Math.max(0, total)) : n;
}

/**
 * Custo em US$ de uma resposta a partir do usage normalizado. Tokens de entrada em
 * cache saem pelo preço `entradaEmCache` do modelo (sem ele, pelo preço de entrada).
 * @param {?{prompt_tokens: number, completion_tokens: number, cached_tokens: (number|undefined)}} usage
 * @param {string} modelo - Nome do modelo (casado por prefixo na tabela de preços).
 * @param {Object} [precos=carregarPrecos()]
 * @returns {?number} Custo em US$, ou `null` se o modelo não tiver preço.
 */
function calcularCusto(usage, modelo, precos = carregarPrecos()) {
  if (!usage || !modelo) return null;
  const tabela = precos.porMilhaoDeTokens || {};
  const chave = Object.keys(tabela)
    .filter(k => String(modelo).toLowerCase().startsWith(k.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0];
  if (!chave) return null;
  const { entrada = 0, saida = 0, entradaEmCache = entrada } = tabela[chave];
  const total = usage.prompt_tokens || 0;
  const emCache = tokensEmCache(usage);
  return ((total - emCache) * entrada + emCache * entradaEmCache + (usage.completion_tokens || 0) * saida) / 1_000_000;
}

/**
 * Padrões de dados sensíveis (e-mails, tokens/chaves e caminhos de pastas do
 * usuário) que nunca saem da máquina.
 * @type {Array<Array<(RegExp|string)>>}
 */
const PADROES_MASCARA = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\b(?:pk|sk)-lf-[A-Za-z0-9-]+/g, '[token]'],
  [/\bsk-[A-Za-z0-9_-]{10,}/g, '[token]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [token]'],
  [/\b(api[_-]?key|token|secret|password|senha)\s*[:=]\s*[^\s"',;]+/gi, '$1=[oculto]'],
  [/[A-Za-z]:[\\/][^\s"'<>|]+/g, '[caminho]'],
  [/\/(?:home|Users|root)\/[^\s"'<>|]+/g, '[caminho]']
];

/**
 * Oculta dados sensíveis de um texto antes do envio ao Langfuse.
 * @param {*} texto
 * @returns {string}
 */
function mascarar(texto) {
  if (typeof texto !== 'string') return texto;
  return PADROES_MASCARA.reduce((t, [re, sub]) => t.replace(re, sub), texto);
}

// ── Utilidades OTLP ─────────────────────────────────────────────────────────
/**
 * Converte milissegundos em nanossegundos (string), formato de tempo do OTLP.
 * @param {number} ms
 * @returns {string}
 */
const nanos = (ms) => String(Math.round(ms * 1e6));
/**
 * Gera um ID de span OTLP (8 bytes em hexadecimal).
 * @returns {string}
 */
const novoSpanId = () => crypto.randomBytes(8).toString('hex');

/**
 * Converte um par chave/valor em atributo OTLP (`stringValue`, `intValue`, `doubleValue`, `boolValue` ou array).
 * @param {string} chave
 * @param {*} valor
 * @returns {?{key: string, value: Object}}
 */
function atributo(chave, valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor === 'boolean') return { key: chave, value: { boolValue: valor } };
  if (typeof valor === 'number') {
    return Number.isInteger(valor)
      ? { key: chave, value: { intValue: String(valor) } }
      : { key: chave, value: { doubleValue: valor } };
  }
  if (Array.isArray(valor)) {
    // OTLP: array de escalares (ex.: langfuse.trace.tags); array vazio é omitido.
    const values = valor.map(v => atributo('', v)?.value).filter(Boolean);
    return values.length ? { key: chave, value: { arrayValue: { values } } } : null;
  }
  if (typeof valor === 'object') return { key: chave, value: { stringValue: JSON.stringify(valor) } };
  return { key: chave, value: { stringValue: String(valor) } };
}

/**
 * Converte um objeto em lista de atributos OTLP, ignorando valores vazios.
 * @param {Object} obj
 * @returns {Object[]}
 */
function atributos(obj) {
  return Object.entries(obj).map(([k, v]) => atributo(k, v)).filter(Boolean);
}

/**
 * Formato aceito pelo Langfuse para `langfuse.environment`.
 * @type {RegExp}
 */
const AMBIENTE_RE = /^(?!langfuse)[a-z0-9_-]{1,40}$/;

/**
 * Versão do app lida do `package.json` (enviada como `release`).
 * @returns {?string}
 */
function versaoDoApp() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf-8')).version || null;
  } catch {
    return null;
  }
}

/**
 * Lê a configuração do Langfuse a partir do ambiente.
 * @param {Object<string, string>} env
 * @returns {{enabled: boolean, habilitada: boolean, environment: string, ambienteInvalido: boolean,
 *   release: ?string, host: string, publicKey: string, secretKey: string,
 *   capture: ('completo'|'metadados'), sampleRate: number}}
 *   `enabled` só é verdadeiro com `LANGFUSE_ENABLED`, host e as duas chaves;
 *   `capture = 'completo'` envia prompts e respostas, `metadados` envia só tamanhos.
 */
function lerConfig(env) {
  const habilitada = /^(1|true|yes|sim)$/i.test(String(env.LANGFUSE_ENABLED || ''));
  // LANGFUSE_BASE_URL é o nome que o próprio Langfuse sugere ao criar as chaves de API.
  const host = String(env.LANGFUSE_HOST || env.LANGFUSE_BASE_URL || '').trim().replace(/\/+$/, '');
  const publicKey = String(env.LANGFUSE_PUBLIC_KEY || '').trim();
  const secretKey = String(env.LANGFUSE_SECRET_KEY || '').trim();
  const taxa = Number(env.LANGFUSE_SAMPLE_RATE);
  const ambienteBruto = String(env.LANGFUSE_ENVIRONMENT || '').trim();
  const ambienteInvalido = !!ambienteBruto && !AMBIENTE_RE.test(ambienteBruto);
  return {
    enabled: habilitada && !!host && !!publicKey && !!secretKey,
    habilitada,
    environment: ambienteBruto && !ambienteInvalido ? ambienteBruto : 'default',
    ambienteInvalido,
    release: versaoDoApp(),
    host,
    publicKey,
    secretKey,
    capture: String(env.LANGFUSE_CAPTURE || '').toLowerCase() === 'completo' ? 'completo' : 'metadados',
    sampleRate: Number.isFinite(taxa) ? Math.min(1, Math.max(0, taxa)) : 1
  };
}

/**
 * Amostragem determinística por trace: o mesmo trace sempre recebe a mesma decisão.
 * @param {string} traceId - ID hexadecimal do trace.
 * @param {number} taxa - Taxa de amostragem de 0 a 1 (`LANGFUSE_SAMPLE_RATE`).
 * @returns {boolean}
 */
function amostrado(traceId, taxa) {
  if (taxa >= 1) return true;
  if (taxa <= 0) return false;
  return (parseInt(traceId.slice(0, 8), 16) / 0xffffffff) < taxa;
}

/**
 * Cria a instância de observabilidade. O contexto de cada operação (trace) é
 * propagado por `AsyncLocalStorage`, então as funções de registro não precisam
 * recebê-lo explicitamente.
 * @param {Object} [opcoes]
 * @param {Object<string, string>} [opcoes.env=process.env] - Configuração do Langfuse.
 * @param {Function} [opcoes.fetchImpl=fetch] - Implementação de fetch (injetável nos testes).
 * @param {{warn: Function}} [opcoes.logger=console]
 * @param {Object} [opcoes.precos] - Tabela de preços (padrão: {@link carregarPrecos}).
 * @returns {{config: Object, enabled: boolean, contexto: Function, criarContexto: Function,
 *   executar: Function, definirContexto: Function, definirMetadadoTrace: Function,
 *   finalizarContexto: Function, registrarGeneration: Function, registrarSpan: Function,
 *   registrarScore: Function, envolverStream: Function, flush: Function, shutdown: Function,
 *   urlTrace: function(string): ?string}}
 * @example
 * const ctx = obs.criarContexto({ etapa: 'conteudo', sessionId });
 * await obs.executar(ctx, async () => {
 *   // chamadas ao LLM aqui dentro são registradas no mesmo trace
 * });
 * obs.finalizarContexto(ctx);
 */
function criarObservabilidade({ env = process.env, fetchImpl = (...a) => fetch(...a), logger = console, precos } = {}) {
  const cfg = lerConfig(env);
  if (cfg.habilitada && !cfg.enabled) {
    const faltam = [!cfg.host && 'LANGFUSE_HOST', !cfg.publicKey && 'LANGFUSE_PUBLIC_KEY', !cfg.secretKey && 'LANGFUSE_SECRET_KEY'].filter(Boolean);
    logger.warn(`[observabilidade] LANGFUSE_ENABLED=true, mas faltam ${faltam.join(', ')} — Langfuse desligado`);
  }
  if (cfg.enabled && cfg.ambienteInvalido) {
    logger.warn('[observabilidade] LANGFUSE_ENVIRONMENT inválido (use minúsculas, dígitos, "-" ou "_", até 40 caracteres, sem começar por "langfuse") — usando "default"');
  }
  const tabelaPrecos = precos || carregarPrecos();
  const fila = [];
  const pendentes = new Set();
  let timer = null;
  let enviando = Promise.resolve();
  let ultimoAviso = 0;

  /**
   * Registra um aviso no log, no máximo uma vez a cada 30 s.
   * @param {string} msg
   */
  function avisar(msg) {
    const agora = Date.now();
    if (agora - ultimoAviso < AVISO_INTERVALO_MS) return;
    ultimoAviso = agora;
    logger.warn(`[observabilidade] ${msg}`);
  }

  const cabecalhos = () => ({
    'Content-Type': 'application/json',
    'Authorization': 'Basic ' + Buffer.from(`${cfg.publicKey}:${cfg.secretKey}`).toString('base64'),
    'x-langfuse-ingestion-version': '4'
  });

  function iniciarTimer() {
    if (timer || !cfg.enabled) return;
    timer = setInterval(() => { flush(); }, INTERVALO_FLUSH_MS);
    if (timer.unref) timer.unref();
  }

  /**
   * Coloca um span na fila de envio (descarta o mais antigo se a fila estiver cheia).
   * @param {Object} span
   */
  function enfileirar(span) {
    if (!cfg.enabled) return;
    if (fila.length >= FILA_MAX) {
      fila.shift();
      avisar(`fila cheia (${FILA_MAX}) — descartando eventos mais antigos`);
    }
    fila.push(span);
    iniciarTimer();
    descobrirProjeto();
    if (fila.length >= LOTE_MAX) setImmediate(() => { flush(); });
  }

  /**
   * Envia um lote de spans ao endpoint OTLP do Langfuse, com timeout curto. Nunca rejeita.
   * @param {Object[]} lote
   * @returns {Promise<void>}
   */
  async function enviarLote(lote) {
    const corpo = {
      resourceSpans: [{
        resource: { attributes: atributos({ 'service.name': 'gerador-conteudo' }) },
        scopeSpans: [{ scope: { name: 'gerador-conteudo' }, spans: lote }]
      }]
    };
    try {
      const resp = await fetchImpl(`${cfg.host}/api/public/otel/v1/traces`, {
        method: 'POST',
        headers: cabecalhos(),
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(TIMEOUT_ENVIO_MS)
      });
      if (!resp.ok) avisar(`Langfuse respondeu ${resp.status} ao receber ${lote.length} span(s) — descartados`);
    } catch (err) {
      avisar(`falha ao enviar ${lote.length} span(s) ao Langfuse: ${err.message}`);
    }
  }

  /**
   * Envia tudo o que está na fila, em lotes. Nunca rejeita.
   * @returns {Promise<void>}
   */
  function flush() {
    if (!cfg.enabled) return Promise.resolve();
    enviando = enviando.then(async () => {
      while (fila.length) await enviarLote(fila.splice(0, 100));
      await Promise.allSettled([...pendentes]);
    }).catch(() => {});
    return enviando;
  }

  /**
   * Esvazia a fila no encerramento do processo, com limite de tempo, sem travar a saída.
   * @param {number} [limiteMs=4000]
   * @returns {Promise<void>}
   */
  async function shutdown(limiteMs = 4_000) {
    if (timer) { clearInterval(timer); timer = null; }
    if (!cfg.enabled) return;
    await Promise.race([flush(), new Promise(r => { const t = setTimeout(r, limiteMs); if (t.unref) t.unref(); })]);
  }

  // ── Contexto por operação (trace) ─────────────────────────────────────────
  /**
   * Cria o contexto (trace) de uma operação: uma requisição, uma etapa ou uma aula.
   * Acumula tokens e custo das chamadas, mesmo com o Langfuse desligado.
   * @param {Object} opcoes
   * @param {string} opcoes.etapa - Nome da etapa (vira o nome do trace).
   * @param {?(string|function(): string)} [opcoes.sessionId=null] - Sessão do usuário; pode
   *   ser uma função, porque a sessão só é conhecida depois que o handler roda.
   * @param {string} [opcoes.traceId] - ID do trace (padrão: UUID sem hífens).
   * @param {Object} [opcoes.props={}] - Campos extras do contexto.
   * @returns {Object} Contexto com `traceId`, `etapa`, `tokens`, `custoUsd`, `meta` e `traceMeta`.
   */
  function criarContexto({ etapa, sessionId = null, traceId = crypto.randomUUID().replace(/-/g, ''), props = {} }) {
    descobrirProjeto();
    const ctx = {
      traceId,
      rootSpanId: novoSpanId(),
      etapa,
      inicio: Date.now(),
      amostrado: amostrado(traceId, cfg.sampleRate),
      forcado: false,
      geracoes: 0,
      filhos: 0,
      custoUsd: 0,
      custoDesconhecido: false,
      tokens: { entrada: 0, saida: 0, total: 0, entradaEmCache: 0 },
      meta: {},
      traceMeta: {},
      ...props
    };
    // sessionId pode ser calculado de forma preguiçosa (a sessão só é conhecida
    // depois que o handler roda).
    Object.defineProperty(ctx, 'sessionId', {
      enumerable: true,
      get: typeof sessionId === 'function' ? sessionId : () => sessionId
    });
    return ctx;
  }

  /**
   * Contexto (trace) da operação em andamento, ou `null` fora de uma.
   * @returns {?Object}
   */
  const contexto = () => als.getStore() || null;
  /**
   * Executa `fn` dentro do contexto `ctx` (propagado por `AsyncLocalStorage`).
   * @param {Object} ctx - Criado por `criarContexto`.
   * @param {function(): *} fn
   * @returns {*} O retorno de `fn`.
   */
  const executar = (ctx, fn) => als.run(ctx, fn);
  /**
   * Acrescenta campos ao `meta` do contexto atual (ex.: `{ aula: 3 }`), usados nos logs e spans.
   * @param {Object} patch
   */
  function definirContexto(patch) {
    const ctx = contexto();
    if (ctx) Object.assign(ctx.meta, patch);
  }

  /**
   * Define um metadado do trace (não de cada span), exibido em `langfuse.trace.metadata.<chave>`
   * no span raiz. Aceita só números, booleanos e textos curtos.
   * @param {string} chave
   * @param {(number|boolean|string)} valor
   */
  function definirMetadadoTrace(chave, valor) {
    const ctx = contexto();
    if (ctx && valor !== undefined && valor !== null) ctx.traceMeta[chave] = valor;
  }

  /**
   * Atributos presentes em todos os spans: etapa, sessão e metadados do contexto.
   * @param {Object} ctx
   * @param {Object} [extra={}]
   * @returns {Object}
   */
  function atributosComuns(ctx, extra = {}) {
    const meta = { etapa: ctx.etapa, ...ctx.meta, ...extra };
    const out = {};
    for (const [k, v] of Object.entries(meta)) {
      if (v !== undefined && v !== null && v !== '') out[`langfuse.observation.metadata.${k}`] = v;
    }
    return out;
  }

  /**
   * Atributos de trace copiados para cada span (o Langfuse v4 consulta por observação e
   * não herda do span raiz). Valores finais, como tokens e custo totais, ficam só no
   * span raiz; nunca inclui `user.id` nem entrada/saída do trace.
   * @param {Object} ctx
   * @returns {Object}
   */
  function atributosDeTrace(ctx) {
    try {
      const sessao = ctx.sessionId ? mascarar(String(ctx.sessionId)) : undefined;
      return {
        'langfuse.trace.name': ctx.etapa,
        'langfuse.session.id': sessao || undefined,
        'langfuse.trace.tags': [`etapa:${ctx.etapa}`, `captura:${cfg.capture}`],
        'langfuse.trace.metadata.etapa': ctx.etapa,
        'langfuse.environment': cfg.environment,
        'langfuse.release': cfg.release || undefined
      };
    } catch (err) {
      avisar(`falha ao montar atributos de trace: ${err.message}`);
      return {};
    }
  }

  /**
   * Monta um span OTLP.
   * @param {Object} dados
   * @param {Object} dados.ctx - Contexto do trace.
   * @param {string} dados.nome - Nome do span.
   * @param {number} dados.inicio - Início em epoch ms.
   * @param {number} dados.fim - Fim em epoch ms.
   * @param {Object} dados.attrs - Atributos.
   * @param {?Error} [dados.erro=null] - Marca o span com status de erro.
   * @param {boolean} [dados.root=false] - Span raiz do trace.
   * @returns {Object}
   */
  function span({ ctx, nome, inicio, fim, attrs, erro = null, root = false }) {
    return {
      traceId: ctx.traceId,
      spanId: root ? ctx.rootSpanId : novoSpanId(),
      ...(root ? {} : { parentSpanId: ctx.rootSpanId }),
      name: nome,
      kind: 1,
      startTimeUnixNano: nanos(inicio),
      endTimeUnixNano: nanos(fim),
      attributes: atributos(attrs),
      status: erro ? { code: 2, message: String(erro).slice(0, 500) } : { code: 1 }
    };
  }

  /**
   * Decide se o evento deve ser enviado: trace amostrado, ou falha/resposta incompleta
   * (que força o envio do trace inteiro).
   * @param {Object} ctx
   * @param {boolean} forcar
   * @returns {boolean}
   */
  function deveEnviar(ctx, forcar) {
    if (forcar) ctx.forcado = true;
    return cfg.enabled && (ctx.amostrado || ctx.forcado);
  }

  /**
   * Converte entrada/saída em texto mascarado para o Langfuse.
   * @param {*} valor
   * @returns {string}
   */
  function texto(valor) {
    const s = typeof valor === 'string' ? valor : JSON.stringify(valor ?? '');
    return mascarar(s);
  }

  /**
   * Registra uma chamada ao LLM como generation do trace atual. Sempre acumula tokens e
   * custo no contexto (exibidos na UI e gravados em `geracao_log.json`), mesmo sem Langfuse.
   * @param {Object} dados
   * @param {string} dados.nome - Nome no formato `etapa.acao` (ex.: `conteudo.secao`).
   * @param {string} dados.modelo
   * @param {Object} [dados.parametros={}] - Parâmetros da chamada (temperatura, max_tokens…).
   * @param {*} [dados.input] - Prompt (enviado só com `LANGFUSE_CAPTURE=completo`).
   * @param {*} [dados.output] - Resposta (idem).
   * @param {?{prompt_tokens: number, completion_tokens: number, total_tokens: number}} dados.usage - Usage normalizado.
   * @param {string} [dados.finishReason] - `length` marca a resposta como incompleta.
   * @param {number} dados.inicio - Início em epoch ms.
   * @param {number} [dados.fim=Date.now()]
   * @param {?Error} [dados.erro=null]
   * @param {Object} [dados.extra={}] - Campos extras do resumo e dos atributos.
   * @param {number} [dados.tarifaUsd=0] - Cobrança fixa por chamada (ex.: busca web), somada ao custo dos tokens.
   * @returns {?{traceId: string, nome: string, modelo: string, usage: Object, finishReason: string,
   *   custoUsd: ?number, tarifaUsd: number, latenciaMs: number, erro: ?string}}
   *   Resumo da chamada, ou `null` fora de um contexto.
   */
  function registrarGeneration({ nome, modelo, parametros = {}, input, output, usage, finishReason, inicio, fim = Date.now(), erro = null, extra = {}, tarifaUsd = 0 }) {
    const ctx = contexto();
    if (!ctx) return null;
    let custo = calcularCusto(usage, modelo, tabelaPrecos);
    // Cobrança fixa por chamada (ex.: ferramenta de busca web), somada ao custo dos tokens.
    if (custo !== null && tarifaUsd > 0) custo += tarifaUsd;
    ctx.geracoes += 1;
    ctx.tokens.entrada += usage?.prompt_tokens || 0;
    ctx.tokens.saida += usage?.completion_tokens || 0;
    ctx.tokens.total += usage?.total_tokens || 0;
    ctx.tokens.entradaEmCache = (ctx.tokens.entradaEmCache || 0) + tokensEmCache(usage);
    if (custo === null) { if (usage) ctx.custoDesconhecido = true; } else ctx.custoUsd += custo;

    const resumo = { traceId: ctx.traceId, nome, modelo, usage, finishReason, custoUsd: custo, tarifaUsd: tarifaUsd > 0 ? tarifaUsd : 0, latenciaMs: fim - inicio, erro: erro ? String(erro) : null, ...extra };
    const incompleta = finishReason === 'length';
    if (!deveEnviar(ctx, !!erro || incompleta)) return resumo;
    ctx.filhos += 1;

    const attrs = {
      'langfuse.observation.type': 'generation',
      'langfuse.observation.model.name': modelo,
      'langfuse.observation.model.parameters': parametros,
      'langfuse.observation.usage_details': usage
        ? { input: usage.prompt_tokens || 0, output: usage.completion_tokens || 0, total: usage.total_tokens || 0, ...(tokensEmCache(usage) ? { input_cached_tokens: tokensEmCache(usage) } : {}) }
        : undefined,
      'langfuse.observation.cost_details': custo === null ? undefined : { total: custo },
      'langfuse.observation.level': erro ? 'ERROR' : (incompleta ? 'WARNING' : 'DEFAULT'),
      ...atributosDeTrace(ctx),
      ...atributosComuns(ctx, { finish_reason: finishReason, latencia_ms: fim - inicio, custo_usd: custo ?? undefined, ...extra })
    };
    const tamEntrada = typeof input === 'string' ? input.length : JSON.stringify(input ?? '').length;
    const tamSaida = typeof output === 'string' ? output.length : JSON.stringify(output ?? '').length;
    if (cfg.capture === 'completo') {
      if (input !== undefined) attrs['langfuse.observation.input'] = texto(input);
      if (output !== undefined) attrs['langfuse.observation.output'] = texto(output);
    } else {
      attrs['langfuse.observation.metadata.entrada_chars'] = tamEntrada;
      attrs['langfuse.observation.metadata.saida_chars'] = tamSaida;
    }
    enfileirar(span({ ctx, nome, inicio, fim, attrs, erro }));
    return resumo;
  }

  /**
   * Registra uma chamada externa que não é LLM (hoje, downloads de arquivo).
   * @param {Object} dados
   * @param {string} dados.nome
   * @param {number} dados.inicio - Início em epoch ms.
   * @param {number} [dados.fim=Date.now()]
   * @param {?(number|string)} [dados.status=null] - Status HTTP ou resultado.
   * @param {?Error} [dados.erro=null]
   * @param {Object} [dados.extra={}]
   */
  function registrarSpan({ nome, inicio, fim = Date.now(), status = null, erro = null, extra = {} }) {
    const ctx = contexto();
    if (!ctx || !deveEnviar(ctx, !!erro)) return;
    ctx.filhos += 1;
    const attrs = {
      'langfuse.observation.type': 'span',
      'langfuse.observation.level': erro ? 'ERROR' : 'DEFAULT',
      ...atributosDeTrace(ctx),
      ...atributosComuns(ctx, { http_status: status ?? undefined, duracao_ms: fim - inicio, ...extra })
    };
    enfileirar(span({ ctx, nome, inicio, fim, attrs, erro }));
  }

  /**
   * Fecha o trace enviando o span raiz (nome da etapa, sessão, tokens, custo e metadados).
   * Não faz nada se o Langfuse estiver desligado ou se o trace não teve spans.
   * @param {Object} ctx
   * @param {Object} [opcoes]
   * @param {?Error} [opcoes.erro=null] - Marca o trace com erro.
   */
  function finalizarContexto(ctx, { erro = null } = {}) {
    if (!ctx || !cfg.enabled || !ctx.filhos || !(ctx.amostrado || ctx.forcado)) return;
    const attrs = {
      ...atributosDeTrace(ctx),
      'langfuse.observation.type': 'span',
      'langfuse.observation.metadata.etapa': ctx.etapa,
      'langfuse.trace.metadata.tokens_total': ctx.tokens.total,
      'langfuse.trace.metadata.custo_usd': ctx.custoUsd
    };
    for (const [k, v] of Object.entries(ctx.traceMeta || {})) attrs[`langfuse.trace.metadata.${k}`] = v;
    enfileirar(span({ ctx, nome: ctx.etapa, inicio: ctx.inicio, fim: Date.now(), attrs, erro, root: true }));
  }

  /**
   * Anexa uma nota de qualidade ao trace (`POST /api/public/scores` do Langfuse).
   * Envio assíncrono; falhas viram aviso no log.
   * @param {string} nome - Nome do score (ex.: `score_aula`).
   * @param {number} valor
   * @param {Object} [opcoes]
   * @param {?string} [opcoes.comentario=null]
   * @param {Object} [opcoes.ctx=contexto()] - Trace alvo.
   */
  function registrarScore(nome, valor, { comentario = null, ctx = contexto() } = {}) {
    if (!cfg.enabled || !ctx || typeof valor !== 'number' || !Number.isFinite(valor)) return;
    if (!(ctx.amostrado || ctx.forcado)) return;
    const p = Promise.resolve().then(async () => {
      try {
        const enviar = (comObservacao) => fetchImpl(`${cfg.host}/api/public/scores`, {
          method: 'POST',
          headers: cabecalhos(),
          body: JSON.stringify({
            traceId: ctx.traceId, name: nome, value: valor, dataType: 'NUMERIC',
            ...(comObservacao ? { observationId: ctx.rootSpanId } : {}),
            ...(comentario ? { comment: mascarar(String(comentario)) } : {})
          }),
          signal: AbortSignal.timeout(TIMEOUT_ENVIO_MS)
        });
        // Ancora o score no span raiz; se o Langfuse recusar (4xx), reenvia só com traceId.
        let resp = await enviar(true);
        if (resp.status >= 400 && resp.status < 500) {
          avisar(`Langfuse recusou o score "${nome}" com observationId (${resp.status}) — reenviando só com traceId`);
          resp = await enviar(false);
        }
        if (!resp.ok) avisar(`Langfuse respondeu ${resp.status} ao registrar o score "${nome}"`);
      } catch (err) {
        avisar(`falha ao registrar o score "${nome}": ${err.message}`);
      }
    }).finally(() => pendentes.delete(p));
    pendentes.add(p);
  }

  /**
   * Envolve um stream de `chat.completions`: repassa os chunks sem alterá-los e, ao
   * terminar ou falhar, chama `aoTerminar` com o resumo.
   * @param {AsyncIterable<Object>} stream - Stream da OpenAI.
   * @param {function({texto: string, usage: ?Object, finishReason: ?string, erro: ?Error}): void} aoTerminar
   * @returns {AsyncGenerator<Object>}
   */
  function envolverStream(stream, aoTerminar) {
    return (async function* () {
      let texto = '';
      let usage; let finishReason; let erro = null;
      try {
        for await (const chunk of stream) {
          const delta = chunk?.choices?.[0]?.delta?.content;
          if (delta) texto += delta;
          if (chunk?.choices?.[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason;
          if (chunk?.usage) usage = chunk.usage;
          yield chunk;
        }
      } catch (err) {
        erro = err;
        throw err;
      } finally {
        try { aoTerminar({ texto, usage, finishReason, erro }); } catch { /* observabilidade nunca quebra a geração */ }
      }
    })();
  }

  // No Langfuse v4 o link `{host}/trace/{id}` não resolve ("Rastreamento não encontrado");
  // o que abre o trace é `{host}/project/{projectId}/traces/{id}`. O projectId vem de
  // GET /api/public/projects (a chave pertence a um único projeto) e é guardado em memória.
  let projetoId = null;
  let descobrindoProjeto = false;
  /**
   * Descobre (uma vez) o ID do projeto no Langfuse via `GET /api/public/projects`,
   * necessário para montar o link de um trace no Langfuse v4.
   */
  function descobrirProjeto() {
    if (projetoId || descobrindoProjeto || !cfg.enabled) return;
    descobrindoProjeto = true;
    const p = Promise.resolve().then(async () => {
      try {
        const resp = await fetchImpl(`${cfg.host}/api/public/projects`, {
          headers: cabecalhos(),
          signal: AbortSignal.timeout(TIMEOUT_ENVIO_MS)
        });
        if (!resp.ok) return;
        const id = (await resp.json())?.data?.[0]?.id;
        if (typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id)) projetoId = id;
      } catch { /* sem o id do projeto o link usa o formato antigo */ }
    }).finally(() => { descobrindoProjeto = false; pendentes.delete(p); });
    pendentes.add(p);
  }

  /**
   * Link para abrir um trace no Langfuse.
   * @param {string} traceId
   * @returns {?string} URL do trace, ou `null` se o Langfuse estiver desligado.
   */
  const urlTrace = (traceId) => {
    if (!cfg.enabled) return null;
    return projetoId ? `${cfg.host}/project/${projetoId}/traces/${traceId}` : `${cfg.host}/trace/${traceId}`;
  };

  return {
    config: cfg,
    enabled: cfg.enabled,
    contexto, criarContexto, executar, definirContexto, definirMetadadoTrace, finalizarContexto,
    registrarGeneration, registrarSpan, registrarScore, envolverStream,
    flush, shutdown, urlTrace,
    _fila: fila
  };
}

/**
 * Instância única usada pelo servidor, configurada pelo `process.env`
 * (retorno de `criarObservabilidade()`).
 * @type {Object}
 */
const obs = criarObservabilidade();

// Esvazia a fila ao encerrar o processo (sem segurar o evento de saída).
// Só registra os handlers quando a integração está ligada (evita alterar o
// comportamento de sinais e acumular listeners nos testes).
if (obs.enabled) {
  let encerrando = false;
  for (const sinal of ['SIGINT', 'SIGTERM']) {
    process.once(sinal, () => {
      if (encerrando) return;
      encerrando = true;
      obs.shutdown().finally(() => process.exit(0));
    });
  }
  process.once('beforeExit', () => { obs.shutdown(); });
}

module.exports = { criarObservabilidade, obs, mascarar, calcularCusto, tokensEmCache, carregarPrecos, amostrado, lerConfig };
