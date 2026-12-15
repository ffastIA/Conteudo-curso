/**
 * @module server
 * @description Servidor Express do Gerador de Conteúdo Educacional: rotas REST/SSE
 * das Etapas 0–7 (BNCC, configuração, pesquisa, curadoria, planos, conteúdo, revisão,
 * melhorias, qualidade e PPC), sessões em memória, persistência em disco
 * (`.txt`/`.json` em `scr/` + entregáveis `.docx`), geração de .docx, integração com a
 * OpenAI (espera de rate limit, governança de custo e observabilidade) e importação
 * de .docx editados.
 *
 * Toda operação assíncrona usa Server-Sent Events (eventos `progress`, `site`,
 * `token`, `warning`, `done` e `error`). A lista completa de rotas está no README
 * (seção mantida em sincronia com o código pelo teste `docs-sincronizadas`).
 *
 * Execução: `node server.js` (http://localhost:3000, requer `.env`).
 * Nos testes, o módulo exporta o `app` do Express e funções internas.
 */
// Auto-descriptografia: se .env não existe mas .env.encrypted + .env.key existem,
// descriptografa em memória e injeta em process.env antes de qualquer outro código.
(function autoDecryptEnv() {
  const path = require('node:path');
  const fs   = require('node:fs');
  const ROOT = __dirname;
  const envPath = path.join(ROOT, '.env');
  const encPath = path.join(ROOT, '.env.encrypted');
  const keyPath = path.join(ROOT, '.env.key');
  if (!fs.existsSync(envPath) && fs.existsSync(encPath) && fs.existsSync(keyPath)) {
    try {
      const { decryptEnv } = require('./scripts/env-crypto');
      const plaintext = decryptEnv(encPath, keyPath);
      const dotenv = require('dotenv');
      const parsed = dotenv.parse(plaintext);
      dotenv.populate(process.env, parsed, { override: false });
      logger.info('[env] Variáveis carregadas de .env.encrypted');
    } catch (err) {
      process.stderr.write(`[env] Falha ao descriptografar .env.encrypted — verifique .env.key\n`);
      process.stderr.write(`[env] Detalhe: ${err.message}\n`);
      process.exit(1);
    }
  }
})();

require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const OpenAI = require('openai');
const path = require('path');
const fs = require('fs');
const https = require('https');
const { execFile } = require('child_process');
const multer = require('multer');
const mammoth = require('mammoth');
const skills = require('./skills');
const { obs: observabilidade } = require('./observabilidade');
const { tokensEmCache } = require('./observabilidade');
const { criarLogger } = require('./logger');
const custo = require('./custo');
const orcamento = require('./orcamento');
const modelosConfig = require('./config/modelos');
const docxMarkdown = require('./docx-markdown');
const logger = criarLogger({ contexto: () => observabilidade.contexto() });
const pesquisaCache = require('./pesquisa-cache').criarCachePesquisa({ logger });
const conteudoSecoes = require('./conteudo-secoes');
const fundamentacao = require('./fundamentacao');
const avaliacao = require('./avaliacao');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const bnccData = require('./bncc-data');
logger.info(`[BNCC] Carregado: ${bnccData.competenciasGerais.length} competências, ` +
  `${bnccData.habilidades.ef1.length} EF1, ${bnccData.habilidades.ef2.length} EF2, ` +
  `${bnccData.habilidades.em.length} EM`);
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  AlignmentType, PageNumber, Header, Footer, Table,
  TableRow, TableCell, WidthType, BorderStyle, NumberFormat
} = require('docx');

const app = express();
// maxRetries: 0 — o retry de 429/5xx é feito por comRateLimit (visível e abortável).
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });

// ── Espera adaptativa de rate limit (change geracao-retomavel) ───────────────
// Em 429 a chamada é repetida esperando o tempo que a própria API pede
// (`retry-after-ms` / `retry-after`); sem cabeçalho, backoff exponencial a partir
// de 2 s, com teto de 60 s. Só repete ANTES do primeiro token do stream (o erro
// vem na abertura da chamada): um erro no meio do stream nunca é repetido, para
// não duplicar texto já enviado ao cliente. O cliente OpenAI usa maxRetries: 0 —
// este helper é o único responsável, e a espera é VISÍVEL (progress SSE) e
// abortável. Erros transitórios (5xx e falhas de conexão) ganham até 2 novas
// tentativas curtas, já que o SDK deixou de repetir sozinho; os demais (400, 401…)
// nunca são repetidos.
/**
 * Configuração da espera de rate limit (429), lida do ambiente a cada uso.
 * @returns {{maxRetentativas: number, baseMs: number, tetoMs: number}} Novas tentativas em 429
 *   (`RATE_LIMIT_MAX_RETENTATIVAS`, padrão 4), base do backoff (`RATE_LIMIT_BACKOFF_BASE_MS`,
 *   padrão 2 s) e espera máxima (`RATE_LIMIT_ESPERA_MAX_MS`, padrão 60 s).
 */
const rateLimitConfig = () => {
  const n = parseInt(process.env.RATE_LIMIT_MAX_RETENTATIVAS, 10);
  return {
    maxRetentativas: Number.isInteger(n) && n >= 0 ? n : 4,
    baseMs: Number(process.env.RATE_LIMIT_BACKOFF_BASE_MS ?? 2000),
    tetoMs: Number(process.env.RATE_LIMIT_ESPERA_MAX_MS ?? 60_000)
  };
};

/**
 * Espera `ms` milissegundos, interrompendo se o sinal for abortado.
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>} Rejeita com o motivo do abort.
 */
function esperarAbortavel(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new OpenAI.APIUserAbortError());
    const t = setTimeout(() => { signal?.removeEventListener?.('abort', aoAbortar); resolve(); }, ms);
    const aoAbortar = () => { clearTimeout(t); reject(new OpenAI.APIUserAbortError()); };
    signal?.addEventListener?.('abort', aoAbortar, { once: true });
  });
}

/**
 * Lê um cabeçalho HTTP da resposta anexada a um erro da OpenAI.
 * @param {Error} err
 * @param {string} nome - Nome do cabeçalho.
 * @returns {?string}
 */
function cabecalhoDoErro(err, nome) {
  const h = err?.headers;
  if (!h) return undefined;
  return typeof h.get === 'function' ? h.get(nome) : h[nome];
}

/**
 * Tempo de espera pedido pela API (ms) ou undefined quando não informado.
 * @param {Error} err - Erro 429 da OpenAI (`retry-after-ms` / `retry-after`).
 * @returns {number|undefined}
 */
function esperaPedidaPelaApi(err) {
  const brutoMs = cabecalhoDoErro(err, 'retry-after-ms');
  if (brutoMs !== undefined && brutoMs !== null && brutoMs !== '') {
    const ms = Number(brutoMs);
    if (Number.isFinite(ms) && ms >= 0) return ms;
  }
  const bruto = cabecalhoDoErro(err, 'retry-after');
  if (bruto === undefined || bruto === null || bruto === '') return undefined;
  const seg = Number(bruto);
  if (Number.isFinite(seg) && seg >= 0) return seg * 1000;
  const data = Date.parse(bruto); // retry-after também pode ser uma data HTTP
  return Number.isNaN(data) ? undefined : Math.max(0, data - Date.now());
}

/**
 * Indica se o erro é um 429 (rate limit) da OpenAI.
 * @param {Error} err
 * @returns {boolean}
 */
function ehRateLimit(err) {
  return err?.status === 429 || (typeof OpenAI.RateLimitError === 'function' && err instanceof OpenAI.RateLimitError);
}

/**
 * Indica se o erro é transitório (5xx ou falha de conexão) e pode ser repetido.
 * @param {Error} err
 * @returns {boolean}
 */
function ehErroTransitorio(err) {
  if (typeof err?.status === 'number') return err.status >= 500;
  return typeof OpenAI.APIConnectionError === 'function' && err instanceof OpenAI.APIConnectionError;
}

/**
 * Executa uma chamada à OpenAI com espera adaptativa de rate limit (ver o comentário
 * da seção acima): em 429 espera o tempo pedido pela API ou faz backoff exponencial;
 * erros transitórios ganham até 2 novas tentativas curtas; os demais nunca são repetidos.
 * @param {function(): Promise<*>} fn - Abre a chamada (o stream só é repetido antes do primeiro token).
 * @param {Object} [opcoes]
 * @param {AbortSignal} [opcoes.signal] - Cancela a espera e a chamada.
 * @param {function({ms: number, tentativa: number}): void} [opcoes.aoEsperar] - Avisa a espera
 *   (o servidor a mostra no log da etapa via SSE).
 * @returns {Promise<*>} O resultado de `fn`.
 * @throws {Error} O último erro, se não puder ou não dever ser repetido.
 */
async function comRateLimit(fn, { signal, aoEsperar } = {}) {
  const cfg = rateLimitConfig();
  let tentativas429 = 0;
  let transitorias = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (signal?.aborted || err instanceof OpenAI.APIUserAbortError) throw err;
      let esperaMs;
      if (ehRateLimit(err)) {
        if (tentativas429 >= cfg.maxRetentativas) throw err;
        esperaMs = Math.min(esperaPedidaPelaApi(err) ?? cfg.baseMs * 2 ** tentativas429, cfg.tetoMs);
        tentativas429++;
      } else if (ehErroTransitorio(err) && transitorias < Number(process.env.RATE_LIMIT_MAX_TRANSITORIAS ?? 4)) {
        esperaMs = Math.min(Number(process.env.RATE_LIMIT_BASE_TRANSITORIA_MS ?? 2000) * 2 ** transitorias, cfg.tetoMs);
        transitorias++;
      } else {
        throw err;
      }
      aoEsperar?.(Math.max(1, Math.ceil(esperaMs / 1000)), tentativas429 + transitorias, ehRateLimit(err) ? 'rate-limit' : 'transitorio');
      await esperarAbortavel(esperaMs, signal);
    }
  }
}

// Ponto único de chamada à OpenAI (change observabilidade-langfuse): toda
// chamada passa por aqui para virar uma `generation` (modelo, parâmetros,
// usage, finish_reason, latência, custo) no trace da requisição atual. Um teste
// estático (tests/unit/observabilidade-wrapper.test.js) proíbe chamadas diretas
// ao SDK fora desta função. A observabilidade nunca altera nem atrasa o
// resultado: o retorno é exatamente o do SDK (streams são repassados chunk a
// chunk, sem modificação).
const disjuntorApi = custo.criarDisjuntor({
  limite: Number(process.env.DISJUNTOR_FALHAS) > 0 ? Number(process.env.DISJUNTOR_FALHAS) : 5,
  esperaMs: Number(process.env.DISJUNTOR_ESPERA_MS) > 0 ? Number(process.env.DISJUNTOR_ESPERA_MS) : 60_000
});

// Governança de custo (change governanca-de-custo): tetos por escopo com reserva
// antes e acerto depois, perfis, papéis de modelo e gatilhos do disjuntor. Os eventos
// SSE (alerta, pausa, perfil, disjuntor) só saem quando a resposta atual é um stream SSE.
const governanca = orcamento.criarGovernanca({
  // `scrPath`, não `courseScrDir`: a governança consulta este caminho em toda
  // operação de orçamento, inclusive leitura, e criar a pasta aí deixava um
  // `scr/` órfão em pasta que o usuário só abriu. Quem grava (`gravarUso`) já
  // faz o `mkdirSync` por conta própria.
  courseScrDir: (sess) => (sess?.config?.nome || sess?.config?.pastaProjeto ? scrPath(sess) : null),
  emitir: (evento) => {
    const res = observabilidade.contexto()?.res;
    if (res && !res.writableEnded && String(res.getHeader('Content-Type') || '').includes('text/event-stream')) send(res, evento);
  },
  logger
});

/**
 * Ponto único das chamadas à OpenAI: escolhe o modelo do papel (perfil de custo ou
 * escolha do usuário), passa pela governança de custo (reserva antes, acerto depois),
 * aplica a espera de rate limit e registra a generation na observabilidade
 * (tokens, custo e `geracao_log.json`).
 * @param {('chat'|'responses')} tipo - `chat.completions` ou Responses API (pesquisa web).
 * @param {Object} params - Parâmetros da chamada (modelo, mensagens, `stream`…).
 * @param {Object} [options] - Opções do SDK (ex.: `signal`).
 * @param {Object} [meta={}] - `nome` da generation (`etapa.acao`), `aula`, `tarifaUsd`,
 *   `semCalibracao` (a chamada entra no gasto mas não calibra a etapa) etc.
 * @returns {Promise<Object|AsyncIterable<Object>>} A resposta ou o stream (envolvido para medir o uso).
 * @throws {Error} Erros da API ou da governança (pausa por orçamento, disjuntor).
 */
async function chamarOpenAI(tipo, params, options, meta = {}) {
  const inicio = Date.now();
  const ctx = observabilidade.contexto();
  const sess = ctx?.sess;
  const nome = meta.nome || `openai.${tipo}`;
  // Papel da chamada: a variável do papel, ou o perfil de custo, escolhe o modelo.
  if (sess && params?.model) {
    const modelo = governanca.modeloPara(sess, nome, params.model);
    if (modelo && modelo !== params.model) params = { ...params, model: modelo };
  }
  // Disjuntor da API (só com algum teto configurado) e reserva de orçamento: barram a
  // chamada ANTES de gastar; a mensagem clara vira o erro SSE da etapa.
  let reserva = null;
  if (sess) {
    if (governanca.ativo(sess)) {
      const bloqueio = disjuntorApi.verificar();
      if (bloqueio) throw bloqueio;
    }
    reserva = governanca.antes(sess, ctx.etapa, params);
  }
  const parametros = {
    max_tokens: params?.max_tokens ?? params?.max_output_tokens,
    temperature: params?.temperature,
    stream: !!params?.stream,
    ferramenta: tipo === 'responses' ? 'web_search' : undefined
  };
  const entrada = tipo === 'responses'
    ? { instructions: params?.instructions, input: params?.input }
    : params?.messages;

  const registrar = (r) => {
    const resumo = observabilidade.registrarGeneration({
      nome, modelo: params?.model, parametros, input: entrada, inicio, ...r,
      extra: { tentativa: meta.tentativa, papel: governanca.papelDe(nome) || undefined }
    });
    if (resumo) registrarGeracaoLog(ctx, resumo);
    if (sess) {
      governanca.depois(sess, ctx.etapa, reserva, {
        modelo: params?.model, custoUsd: resumo?.custoUsd, usage: r.usage, tarifaUsd: resumo?.tarifaUsd, buscasWeb: r.buscasWeb, erro: !!r.erro,
        semCalibracao: !!meta.semCalibracao
      });
      try {
        observabilidade.definirMetadadoTrace('perfil', governanca.perfil(sess).id);
        const saldo = governanca.saldoRestante(sess, ctx.etapa);
        if (saldo.restanteUsd !== null) observabilidade.definirMetadadoTrace('orcamento_restante_usd', saldo.restanteUsd);
      } catch { /* metadado é opcional */ }
    }
  };

  let resultado;
  try {
    resultado = await comRateLimit(
      () => (tipo === 'responses'
        ? openai.responses.create(params, options)
        : openai.chat.completions.create(params, options)),
      {
        signal: options?.signal,
        aoEsperar: (seg, n, motivo) => {
          meta.aoEsperar?.(seg); // ex.: reinicia o timer de inatividade do stream
          const res = observabilidade.contexto()?.res;
          if (res && !res.writableEnded) {
            send(res, { type: 'progress', message: motivo === 'rate-limit'
              ? `Limite da API atingido — aguardando ${seg}s antes de tentar de novo (tentativa ${n + 1})...`
              : `Falha temporária da API — nova tentativa em ${seg}s...` });
          }
        }
      });
  } catch (err) {
    registrar({ erro: err.message || String(err) });
    if (!options?.signal?.aborted && err?.name !== 'APIUserAbortError') disjuntorApi.falha();
    // Tentativas internas de uma chamada lógica (ex.: retentativas da pesquisa) não contam como erro
    // repetido; quem controla o laço registra o erro uma vez, ao esgotá-lo.
    const disparo = sess && !meta.semContagemErro ? governanca.registrarErro(sess, ctx.etapa, err) : null;
    throw disparo || err;
  }
  disjuntorApi.sucesso();

  if (tipo === 'chat' && params?.stream) {
    return observabilidade.envolverStream(resultado, ({ texto, usage, finishReason, erro }) =>
      registrar({ output: texto, usage, finishReason, erro: erro ? (erro.message || String(erro)) : null }));
  }
  if (tipo === 'responses') {
    let texto = '';
    for (const item of resultado?.output || []) {
      if (item.type !== 'message') continue;
      for (const c of item.content || []) if (typeof c.text === 'string') texto += c.text;
    }
    const buscas = (resultado?.output || []).filter(item => item.type === 'web_search_call').length;
    registrar({
      output: texto || resultado?.output_text || '',
      tarifaUsd: buscas * custo.tarifaBuscaWeb() + custo.custoBlocoBuscaMini(params?.model, buscas),
      buscasWeb: buscas,
      usage: resultado?.usage ? {
        prompt_tokens: resultado.usage.input_tokens || 0,
        completion_tokens: resultado.usage.output_tokens || 0,
        total_tokens: resultado.usage.total_tokens || 0,
        cached_tokens: resultado.usage.input_tokens_details?.cached_tokens || 0
      } : undefined,
      finishReason: resultado?.status === 'incomplete' ? 'length' : 'stop'
    });
    return resultado;
  }
  registrar({
    output: resultado?.choices?.[0]?.message?.content,
    usage: resultado?.usage,
    finishReason: resultado?.choices?.[0]?.finish_reason
  });
  return resultado;
}

/**
 * Tamanho máximo de upload de `.docx` (`UPLOAD_MAX_BYTES`, padrão 20 MB).
 * @returns {number}
 */
const UPLOAD_MAX_BYTES = () => {
  const n = Number(process.env.UPLOAD_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? n : 20 * 1024 * 1024;
};
const uploadBase = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_MAX_BYTES(), files: 1, fields: 20 },
  fileFilter: (req, file, cb) => {
    if (!/\.docx$/i.test(file.originalname || '')) {
      return cb(Object.assign(new Error('Envie um arquivo .docx.'), { code: 'TIPO_INVALIDO' }));
    }
    cb(null, true);
  }
});
// Erros do multer viram 4xx em JSON, sem processar o arquivo.
const upload = {
  single: (campo) => (req, res, next) => uploadBase.single(campo)(req, res, (err) => {
    if (!err) return next();
    const tamanho = err.code === 'LIMIT_FILE_SIZE';
    res.status(tamanho ? 413 : 400).json({
      error: tamanho
        ? `Arquivo grande demais (máximo ${Math.round(UPLOAD_MAX_BYTES() / 1024 / 1024)} MB).`
        : (err.message || 'Upload inválido.')
    });
  })
};

const SEARCH_TIMEOUT_MS = 90_000;
const SEARCH_RETRY_TIMEOUT_MS = 60_000;
// Novas tentativas da mesma consulta de pesquisa após falha transitória.
const PESQUISA_MAX_RETENTATIVAS = 2;
const SEARCH_FALLBACK_TIMEOUT_MS = 30_000;
const STALL_TIMEOUT_MS = Number(process.env.STALL_TIMEOUT_MS ?? 120_000);
const CONTEUDO_SEARCH_TIMEOUT_MS = 90_000;
// O orçamento da Etapa 5 (teto por aula, fatores de nível, teto de objetivos,
// palavras por objetivo e a escolha de exemplos) vive em `orcamento-etapa5.js`.
// Saiu daqui para poder ser importado por teste sem levantar o Express — era a
// ausência disso que fazia o teste da invariante reimplementar a função.
const orcamentoEtapa5 = require('./orcamento-etapa5');
orcamentoEtapa5.definirAviso(m => logger.warn(m));
// Só o que este arquivo usa: `fatoresNivelDoAmbiente`, `palavrasParaProsa`,
// `metaMaxPorObjetivo` e `palavrasPorExemplo` ficavam desestruturados sem uso, e
// ter o `palavrasPorExemplo` bruto à mão convidava justamente ao desvio que
// `orcamentoDaSecao` fecha.
const {
  MAX_TOKENS_AULA, ORCAMENTO, maxObjetivosPorAula, metaDeProsa,
  orcamentoDaSecao, exemplosDaConfig
} = orcamentoEtapa5;
// Máximo de tentativas de continuação quando a aplicação de melhorias corta
// por limite de tokens antes de desistir e preservar o conteúdo anterior.
const MAX_CONTINUACOES_MELHORIA = 2;

// Uma reescrita de aula tende a crescer: a melhoria quase sempre acrescenta
// explicação, exemplo ou caso. Usado para decidir se a aula INTEIRA caberia
// numa resposta antes de o prompt autorizar essa reescrita — subir este valor
// torna a autorização mais rara e o patch por seção mais frequente.
const FATOR_EXPANSAO_REESCRITA = Number(process.env.FATOR_EXPANSAO_REESCRITA) || 1.3;

/**
 * Erros da governança de custo (pausa por orçamento, disjuntor): nunca são retentados nem
 * engolidos por laços que toleram falhas — interrompem a etapa para o usuário decidir.
 * @param {Error} err
 * @returns {boolean}
 */
function ehErroDeGovernanca(err) {
  return err?.code === 'ORCAMENTO_EXCEDIDO' || err?.code === 'DISJUNTOR_DISPARADO';
}

/**
 * Indica se uma falha pode ser repetida (rede, timeout, 429, 5xx). Erros da governança
 * de custo nunca são repetidos.
 * @param {Error} err
 * @returns {boolean}
 */
function isRetriable(err) {
  if (ehErroDeGovernanca(err)) return false;
  if (err instanceof OpenAI.AuthenticationError) return false;
  if (err instanceof OpenAI.BadRequestError) return false;
  if (err?.configInvalida) return false;
  return true;
}

/**
 * Cria um `AbortSignal` que dispara após `ms` milissegundos.
 * @param {number} ms
 * @returns {AbortSignal}
 */
function makeAbortSignal(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const ac = new AbortController();
  setTimeout(() => ac.abort(), ms);
  return ac.signal;
}

/**
 * Rastreia desconexão prematura do cliente numa rota SSE e expõe um signal
 * combinável com timeouts. 'close' com writableEnded=false = cliente sumiu.
 * @param {express.Response} res - Resposta SSE.
 * @returns {{signal: AbortSignal, disconnected: boolean}} Contexto do cliente; `disconnected`
 *   vira `true` quando a conexão cai antes do fim.
 */
function clientAbort(res) {
  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });
  return {
    signal: ac.signal,
    get disconnected() { return ac.signal.aborted; }
  };
}

/**
 * Combina o signal de desconexão com um timeout (AbortSignal.any existe no
 * Node 20+; fallback manual para Node 18).
 * @param {?AbortSignal} a
 * @param {?AbortSignal} b
 * @returns {?AbortSignal} Sinal que aborta quando qualquer um abortar.
 */
function combineSignals(a, b) {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([a, b]);
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  a.addEventListener('abort', onAbort, { once: true });
  b.addEventListener('abort', onAbort, { once: true });
  return ac.signal;
}

/**
 * Remove parâmetros de rastreamento (utm_*) que a busca web anexa às URLs das
 * fontes (ex.: ?utm_source=openai), mantendo o restante da URL intacto.
 * @param {string} url
 * @returns {string} URL sem `utm_*` (ou a original, se inválida).
 */
function limparUrlFonte(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) {
      if (k.toLowerCase().startsWith('utm_')) u.searchParams.delete(k);
    }
    return u.toString();
  } catch {
    return url;
  }
}

// Mínimo de fontes e de domínios distintos para considerar a pesquisa como
// realmente feita na web (resposta de memória não traz citações).
const PESQUISA_MIN_FONTES = 3;
const PESQUISA_MIN_DOMINIOS = 2;

/**
 * Mede as fontes citadas numa pesquisa (quantidade e domínios distintos), para avisar
 * quando a pesquisa ficou fraca.
 * @param {Array<{url: string}>} sites - Citações capturadas.
 * @returns {Object} Contagem de fontes e domínios distintos.
 */
function avaliarFontesPesquisa(sites) {
  const dominios = new Set();
  for (const s of sites) {
    try { dominios.add(new URL(s.url).hostname.replace(/^www\./, '')); } catch { /* URL inválida não conta */ }
  }
  return {
    fontes: sites.length,
    dominios: dominios.size,
    ok: sites.length >= PESQUISA_MIN_FONTES && dominios.size >= PESQUISA_MIN_DOMINIOS
  };
}

// Selo gravado no topo de uma pesquisa gerada sem busca web (decisão explícita
// do usuário) — visível em .txt/.docx e lido pelas etapas seguintes.
const SELO_SEM_PESQUISA_WEB =
  '> ⚠️ SEM PESQUISA WEB: este texto foi gerado a partir do conhecimento do modelo, sem consulta a fontes. ' +
  'Não cite este conteúdo como fonte nem como referência verificada.\n\n';

/**
 * Busca web via Responses API (ferramenta `web_search`). O caminho antigo
 * (chat.completions + web_search_options com gpt-4o) é rejeitado pela API com
 * 400 "Web search options not supported with this model", e gpt-4o-search-preview
 * foi descontinuado (404) — ver docs/decisoes/pesquisa-api.md. O retorno é
 * normalizado para o formato de chat.completions (choices[0].message com
 * content e annotations url_citation, mais usage) que a rota /api/search já consome.
 * @param {Object} skill - Skill de pesquisa (`pesquisaWebSkill` ou `pesquisaModuloSkill`).
 * @param {number} timeoutMs - Tempo máximo da chamada.
 * @param {?Object} [clientCtx=null] - Contexto de desconexão do cliente ({@link clientAbort}).
 * @param {number} [maxOutputTokens=3000]
 * @returns {Promise<Object>} Resposta no formato de `chat.completions` (`choices[0].message`
 *   com `content` e `annotations` do tipo `url_citation`, mais `usage`).
 */
async function tentarPesquisaWeb(skill, timeoutMs, clientCtx = null, maxOutputTokens = 3000) {
  const timeoutSignal = makeAbortSignal(timeoutMs);
  const resp = await chamarOpenAI('responses', 
    {
      model: skill.model,
      tools: [{ type: 'web_search', search_context_size: skill.searchContextSize || 'medium' }],
      instructions: skill.system,
      input: skill.user,
      max_output_tokens: maxOutputTokens
    },
    { signal: clientCtx ? combineSignals(clientCtx.signal, timeoutSignal) : timeoutSignal },
    { nome: 'pesquisa.web', semContagemErro: true }
  );

  let texto = '';
  const annotations = [];
  for (const item of resp.output || []) {
    if (item.type !== 'message') continue;
    for (const c of item.content || []) {
      if (typeof c.text === 'string') texto += c.text;
      for (const a of c.annotations || []) {
        if (a.type === 'url_citation' && a.url) {
          annotations.push({ type: 'url_citation', url_citation: { url: a.url, title: a.title || a.url } });
        }
      }
    }
  }
  return {
    choices: [{ message: { content: texto || resp.output_text || '', annotations }, finish_reason: resp.status === 'incomplete' ? 'length' : 'stop' }],
    usage: resp.usage ? {
      prompt_tokens: resp.usage.input_tokens || 0,
      completion_tokens: resp.usage.output_tokens || 0,
      total_tokens: resp.usage.total_tokens || 0
    } : undefined
  };
}

/**
 * Execução de uma consulta de pesquisa web com timeout e até PESQUISA_MAX_RETENTATIVAS
 * novas tentativas em falhas transitórias. Erro 400 (modelo/parâmetro de busca
 * rejeitado) é configuração inválida: mensagem clara, sem retentativa e sem
 * fallback automático.
 * Cache local (pesquisa-cache.js): com a mesma entrada, o resultado anterior volta sem chamar a
 * OpenAI (sem reserva de orçamento, sem custo, sem calibrar a estimativa) e o retorno traz
 * `deCache: { geradoEm, idadeDias }`. `semCache` ignora a leitura e regrava a entrada.
 * @param {Object} skill - Skill de pesquisa.
 * @param {Object} [opcoes]
 * @param {?Object} [opcoes.clientCtx=null] - Contexto de desconexão do cliente.
 * @param {?function(Object): void} [opcoes.onRetry=null] - Avisa cada nova tentativa.
 * @param {number} [opcoes.maxOutputTokens=3000]
 * @param {boolean} [opcoes.semCache=false] - Ignora a leitura do cache e regrava a entrada.
 * @returns {Promise<Object>} Resposta normalizada (ver {@link tentarPesquisaWeb}), com `deCache` quando veio do cache.
 * @throws {Error} Configuração inválida (400), falha definitiva ou erro da governança.
 */
async function executarPesquisaWeb(skill, { clientCtx = null, onRetry = null, maxOutputTokens = 3000, semCache = false } = {}) {
  let ultimoErro = null;
  const chaveCache = pesquisaCache.chave(skill, maxOutputTokens);
  if (!semCache) {
    const inicioCache = Date.now();
    const acerto = pesquisaCache.ler(chaveCache);
    if (acerto) {
      observabilidade.registrarSpan({
        nome: 'pesquisa.cache', inicio: inicioCache,
        extra: { chave: chaveCache.slice(0, 12), idade_dias: acerto.idadeDias, modelo: acerto.modelo }
      });
      return {
        choices: [{ message: { content: acerto.texto, annotations: acerto.annotations }, finish_reason: 'stop' }],
        usage: undefined,
        deCache: { geradoEm: acerto.geradoEm, idadeDias: acerto.idadeDias }
      };
    }
  }
  for (let tentativa = 0; tentativa <= PESQUISA_MAX_RETENTATIVAS; tentativa++) {
    try {
      const resultado = await tentarPesquisaWeb(skill, tentativa === 0 ? SEARCH_TIMEOUT_MS : SEARCH_RETRY_TIMEOUT_MS, clientCtx, maxOutputTokens);
      const msg = resultado?.choices?.[0]?.message;
      pesquisaCache.gravar(chaveCache, { texto: msg?.content, annotations: msg?.annotations, modelo: skill.model });
      return resultado;
    } catch (err) {
      if (err instanceof OpenAI.BadRequestError) {
        const invalida = new Error(
          `Configuração de pesquisa inválida: o modelo "${skill.model}" ou o parâmetro de busca web foi rejeitado ` +
          `pela API (${err.message}). Verifique OPENAI_RESEARCH_MODEL.`
        );
        invalida.configInvalida = true;
        throw invalida;
      }
      if (clientCtx?.disconnected || !isRetriable(err)) throw err;
      ultimoErro = err;
      if (tentativa < PESQUISA_MAX_RETENTATIVAS && onRetry) onRetry(tentativa + 1);
    }
  }
  const c = observabilidade.contexto();
  const disparo = c?.sess ? governanca.registrarErro(c.sess, c.etapa, ultimoErro) : null;
  throw disparo || ultimoErro;
}

/**
 * Aviso de inicialização: modelo de pesquisa que provavelmente não aceita a
 * ferramenta web_search (descontinuado ou fora das famílias que a suportam).
 * @param {string} [modelo=skills.modeloPesquisa()]
 * @returns {?string} Aviso para o log, ou `null` se o modelo parecer compatível.
 */
function validarModeloPesquisa(modelo = skills.modeloPesquisa()) {
  if (/search-preview/i.test(modelo)) {
    return `OPENAI_RESEARCH_MODEL="${modelo}" foi descontinuado pela OpenAI — use um modelo como gpt-4o (Responses API + web_search).`;
  }
  if (!/^(gpt-4|gpt-5|o3|o4)/i.test(modelo)) {
    return `OPENAI_RESEARCH_MODEL="${modelo}" pode não suportar a ferramenta web_search — a Etapa 2 pode falhar.`;
  }
  return null;
}

// ── Resultado estruturado da pesquisa (scr/pesquisa.json) ───────────────────
// Além do .txt/.docx, guarda consultas, fontes (com id, url, título, domínio)
// e achados por consulta, para as etapas seguintes citarem fontes por id.
// Projetos antigos (só pesquisa.txt) são lidos como { status: 'legado' }.
/**
 * Domínio de uma URL, sem "www.".
 * @param {string} url
 * @returns {string}
 */
function dominioDe(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/**
 * Grava `scr/pesquisa.json`: consultas, fontes (id, url, título, domínio), achados por
 * consulta e status (`web` | `legado` | `sem_web`). Ver o comentário da seção acima.
 * @param {Object} sess - Sessão do usuário.
 * @param {Object} meta - Metadados da pesquisa.
 */
function escreverPesquisaMeta(sess, meta) {
  const scrDir = courseScrDir(sess);
  const destino = path.join(scrDir, 'pesquisa.json');
  const tmp = `${destino}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf-8');
    fs.renameSync(tmp, destino);
  } catch (err) {
    logger.error('[pesquisa] Erro ao gravar pesquisa.json:', err.message);
    try { fs.unlinkSync(tmp); } catch { /* temporário ausente */ }
    return;
  }
  sess.pesquisaMeta = meta;
}

/**
 * Lê `scr/pesquisa.json`. Projetos antigos, só com `pesquisa.txt`, são lidos como `{ status: 'legado' }`.
 * @param {Object} sess
 * @returns {?Object} Metadados da pesquisa, ou `null` sem pesquisa.
 */
function lerPesquisaMeta(sess) {
  try {
    return JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'pesquisa.json'), 'utf-8'));
  } catch { /* ausente ou inválido — cai no legado */ }
  if (readMemory(sess, 'pesquisa')) {
    return { status: 'legado', fonte: 'legado', modelo: null, geradoEm: null, consultas: [], fontes: [], achados: [] };
  }
  return null;
}

app.use(express.json());
app.use(cookieParser());

// ── Fronteira local ─────────────────────────────────────────────────────────
// O app não tem autenticação (non-goal): por padrão só escuta em loopback e
// recusa requisições /api vindas de outra origem (CSRF, DNS rebinding).
/**
 * Endereço em que o servidor escuta (`HOST`, padrão `127.0.0.1`: só loopback).
 * @returns {string}
 */
const hostDeBind = () => (process.env.HOST || '127.0.0.1').trim() || '127.0.0.1';
const ehLoopbackHost = (h) => /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i.test(String(h || ''));
const semPorta = (hostPort) => String(hostPort || '').replace(/:\d+$/, '');
const ehLoopbackIp = (ip) => /^(::1|(::ffff:)?127(\.\d{1,3}){3})$/.test(String(ip || ''));

/**
 * Middleware da fronteira local: recusa requisições `/api` vindas de outra origem ou
 * de outro `Host` (proteção contra CSRF e DNS rebinding), já que o app não tem
 * autenticação (non-goal).
 * @param {express.Request} req
 * @param {express.Response} res
 * @param {express.NextFunction} next
 * @returns {void} Responde 403 quando recusa; senão chama `next()`.
 */
function verificarOrigem(req, res, next) {
  const host = req.headers.host || '';
  const rebind = ehLoopbackHost(hostDeBind()) && !ehLoopbackHost(semPorta(host));
  let estranha = rebind;
  const origin = req.headers.origin;
  if (!estranha && origin && origin !== 'null') {
    try { estranha = new URL(origin).host !== host; } catch { estranha = true; }
  } else if (!estranha && origin === 'null') {
    estranha = true;
  }
  if (!estranha && req.headers['sec-fetch-site'] === 'cross-site') estranha = true;
  if (!estranha) return next();
  logger.warn(`[fronteira] Requisição recusada: ${req.method} ${req.path} (Origin: ${origin || '-'}, Host: ${host || '-'})`);
  return res.status(403).json({ error: 'Origem não permitida.' });
}
app.use('/api', verificarOrigem);

// Etapa 5 bloqueada: enquanto houver aula de conteúdo incompleto (resposta
// cortada), as etapas que dependem do conteúdo não rodam — a aula precisa ser
// regenerada antes (GET /api/conteudo?aulas=N). Rotas SSE respondem com o evento
// `error`; as demais, com 409.
// `/api/finalizar-conteudo` e `/api/export/conteudo` entram aqui porque são as
// rotas que produzem o entregável que o usuário leva embora — proteger só as
// etapas intermediárias deixava passar justamente o arquivo final. Os demais
// exports (ementa, pesquisa, planos) NÃO entram: precisam funcionar com aula
// incompleta, senão não há como diagnosticar nem retomar.
app.use([
  '/api/qualidade', '/api/ppc', '/api/revisao-qualidade', '/api/aplicar-melhorias',
  '/api/finalizar-conteudo', '/api/export/conteudo'
], (req, res, next) => {
  const sess = getSession(req, res);
  const incompletas = aulasIncompletas(sess);
  if (!incompletas.length) return next();
  const lista = incompletas.map(n => String(n).padStart(2, '0')).join(', ');
  const mensagem = `Conteúdo incompleto: a(s) aula(s) ${lista} foi(ram) cortada(s) por limite de tokens e não foi(ram) gravada(s) como pronta(s). ` +
    `Regenere-a(s) na Etapa 5 antes de continuar.`;
  if (req.method === 'GET') return sseError(res, mensagem);
  return res.status(409).json({ error: mensagem });
});

// Um trace de observabilidade por requisição /api (operação do usuário): o id da
// requisição é o traceId (32 hex), usado também nos eventos SSE `done`. A sessão
// do projeto vira o sessionId do trace (slug do curso, ou o cookie antes da
// configuração). O contexto trafega por AsyncLocalStorage até chamarOpenAI.
app.use('/api', (req, res, next) => {
  const etapa = req.path.replace(/^\/+/, '').replace(/\//g, '_') || 'raiz';
  const ctx = observabilidade.criarContexto({
    etapa,
    sessionId: () => {
      const s = sessions[req.cookies?.sessionId];
      // Antes do curso ter nome, usa um identificador derivado: o cookie nunca sai da máquina.
      const cookie = req.cookies?.sessionId;
      return s?.config?.nome ? slugify(s.config.nome)
        : (cookie ? 'sessao-' + require('node:crypto').createHash('sha256').update(String(cookie)).digest('hex').slice(0, 12) : null);
    }
  });
  Object.defineProperty(ctx, 'sess', { enumerable: false, get: () => sessions[req.cookies?.sessionId] });
  Object.defineProperty(ctx, 'res', { enumerable: false, value: res });
  req.id = ctx.traceId;
  res.on('close', () => observabilidade.finalizarContexto(ctx));
  observabilidade.executar(ctx, next);
});
/**
 * Política de segurança de conteúdo e demais headers defensivos.
 *
 * Segunda linha de defesa para os ~32 sinks `innerHTML` do frontend, que
 * renderizam texto vindo do modelo e da web: quem executar script nesta origem
 * herda a sessão e todas as rotas `/api/*`. O ganho real é `script-src 'self'`,
 * que impede qualquer script inline — inclusive os criados por `innerHTML`.
 *
 * Uma concessão consciente: `style-src 'unsafe-inline'`, porque
 * `public/index.html` tem 125 atributos `style=`. Convertê-los não se paga, e
 * exfiltração por CSS é risco muito mais estreito que execução de script. Não há
 * elemento `<style>` no HTML.
 *
 * `img-src` é `'self' data:`, sem exceção de terceiro: a versão inicial abria
 * `https://www.google.com` por causa do favicon das fontes de pesquisa, e com
 * esse favicon removido a exceção caiu, como estava previsto.
 *
 * Vai como header, e não em `<meta>`, porque `frame-ancestors` só funciona assim.
 * @param {express.Request} _req
 * @param {express.Response} res - Onde os headers são gravados.
 * @param {express.NextFunction} next
 * @returns {void}
 */
function headersDeSeguranca(_req, res, next) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}
app.use(headersDeSeguranca);
app.use(express.static(path.join(__dirname, 'public')));

/**
 * Envolve um handler de rota para que a rejeição da promessa vire `next(err)`.
 *
 * O Express 4 captura `throw` síncrono, mas NÃO a rejeição de um handler
 * `async`: ela sobe como `unhandledRejection` e o Node 22 derruba o processo —
 * levando consigo todas as sessões em memória, isto é, o progresso de quem
 * estiver no meio de uma geração. Um defeito de uma linha numa rota virava
 * perda total do estado do servidor (foi o caso do `log.push` da curadoria).
 *
 * Handler de erro (4 parâmetros) passa intacto: envolvê-lo o tiraria da posição
 * de tratador que o Express identifica pela aridade.
 * @param {Function} handler - Handler registrado numa rota.
 * @returns {Function} O mesmo handler, com a rejeição encaminhada ao `next`.
 */
function envolverAsync(handler) {
  if (typeof handler !== 'function' || handler.length >= 4) return handler;
  return function handlerProtegido(req, res, next) {
    let resultado;
    try {
      resultado = handler(req, res, next);
    } catch (err) {
      next(err);
      return;
    }
    if (resultado && typeof resultado.catch === 'function') resultado.catch(next);
  };
}

// Instalado AQUI, antes do primeiro `app.get`/`app.post`: só as rotas
// registradas depois deste ponto ficam protegidas.
for (const metodo of ['get', 'post', 'put', 'patch', 'delete']) {
  const registrar = app[metodo].bind(app);
  app[metodo] = (...args) => {
    // `app.get('nome')` com um argumento é o LEITOR de configuração do Express,
    // não registro de rota.
    if (args.length < 2) return registrar(...args);
    const [rota, ...handlers] = args;
    return registrar(rota, ...handlers.map(envolverAsync));
  };
}

// ── Sessões em memória ──────────────────────────────────────────────────────
const sessions = {};

/**
 * Sessões inativas são descartadas (padrão 12 h; SESSAO_TTL_HORAS ajusta).
 * @returns {number} Tempo de inatividade, em ms, após o qual a sessão é descartada.
 */
const sessaoTtlMs = () => {
  const h = Number(process.env.SESSAO_TTL_HORAS);
  return (Number.isFinite(h) && h > 0 ? h : 12) * 3600 * 1000;
};
/**
 * Descarta as sessões em memória sem uso há mais que o TTL.
 * @param {number} [agora=Date.now()]
 * @returns {number} Quantidade de sessões removidas.
 */
function limparSessoesInativas(agora = Date.now()) {
  let removidas = 0;
  for (const id of Object.keys(sessions)) {
    if (agora - (sessions[id].ultimoAcesso || 0) > sessaoTtlMs()) { delete sessions[id]; removidas++; }
  }
  return removidas;
}

/**
 * Obtém (ou cria) a sessão do usuário a partir do cookie HttpOnly `sessionId`
 * (`SameSite=Lax`). Sessões vivem só em memória e são reconstruíveis do disco.
 * @param {express.Request} req
 * @param {express.Response} res - Usada para gravar o cookie de uma sessão nova.
 * @returns {Object} Objeto de sessão (ver PROJECT.md §4, "Session").
 */
function getSession(req, res) {
  let id = req.cookies?.sessionId;
  if (id && sessions[id]) sessions[id].ultimoAcesso = Date.now();
  if (!id || !sessions[id]) {
    id = uuidv4();
    sessions[id] = {
      // Base pedagógica (Etapa 0)
      bncc: { ativo: false, publico: null, nivel: null, itens: [] },
      metodologia: '',
      // Configuração do curso (Etapa 1)
      config: {},
      // Pipeline principal (Etapas 2–5)
      ementa: '',
      pesquisa: '',
      planoEnsino: '',
      planoAula: '',
      aulas: null,
      conteudoPorAula: [],
      conteudo: '',
      // Ciclo de revisão e melhoria (Etapas 5★ e 6)
      revisaoQualidade: '',
      observacoesMelhorias: null,
      modoLegadoMelhorias: false,
      conteudoFinal: '',
      // Agente de qualidade e PPC
      relatorioQualidade: '',
      // Inputs do usuário por etapa (Etapas 2–4)
      inputs: {},
      // Trava de exclusividade: `{ etapa, conexao }` enquanto uma etapa geradora
      // roda, `null` fora disso. Ver `barrarEtapaEmCurso`.
      etapaEmCurso: null,
      ultimoAcesso: Date.now()
    };
    res.cookie('sessionId', id, { httpOnly: true, sameSite: 'lax' });
  }
  return sessions[id];
}

/**
 * Metodologia com fallback de leitura em disco — a sessão in-memory pode ter
 * sido perdida (restart do servidor) sem o usuário recarregar o projeto.
 * @param {Object} sess
 * @returns {string} Metodologia do curso (ou `''`).
 */
function getMetodologia(sess) {
  return sess.metodologia || readMemory(sess, 'metodologia');
}

/**
 * Monta bloco de contexto pedagógico para injetar nos prompts das skills:
 * modalidade (`## Modalidade do Curso`), metodologia e alinhamento BNCC.
 * Retorna string vazia se nem modalidade, nem BNCC, nem metodologia estiverem definidos.
 * @param {Object} sess
 * @returns {string} Blocos em Markdown separados por linha em branco (usado como `bnccContext` das skills).
 */
function buildPedagogicalContext(sess) {
  const parts = [];
  const modBlock = skills.modalidadeBlock(sess.config?.modalidade, {
    distribuicaoHibrida: sess.config?.distribuicaoHibrida,
    cargaSincronaPorAula: sess.config?.cargaSincronaPorAula
  });
  if (modBlock) parts.push(modBlock);
  const metodologia = getMetodologia(sess);
  if (metodologia) {
    parts.push(`## Metodologia Pedagógica\n${metodologia}`);
  }
  const bncc = skills.bnccBlock(sess.bncc);
  if (bncc) parts.push(bncc);
  return parts.join('\n\n');
}

/**
 * Extrai o bloco de texto de UMA aula específica dentro do texto integral do
 * plano de aula (que é organizado em seções "# Aula N: Título"). Evita o
 * problema de devolver sempre o início do texto (≈ Aula 1).
 * @param {string} fullText - Plano de aula integral.
 * @param {number} index - Índice 0-based da aula.
 * @returns {string} Trecho da aula (ou `''` se não encontrado).
 */
function extractLessonBlock(fullText, index) {
  if (!fullText) return '';
  const matches = [...fullText.matchAll(/^# Aula (\d+):.*$/gm)];
  if (!matches.length) {
    throw new Error(`O plano de aula não tem cabeçalhos "# Aula N:" — não foi possível localizar o trecho da Aula ${index + 1}. Gere o plano de aula novamente.`);
  }
  // Localiza pelo NÚMERO capturado no cabeçalho, não pela posição na lista.
  const posicao = matches.findIndex(m => Number(m[1]) === index + 1);
  if (posicao < 0) {
    throw new Error(`O plano de aula não contém o cabeçalho "# Aula ${index + 1}:" — não foi possível localizar o trecho dessa aula. Gere o plano de aula novamente.`);
  }
  const start = matches[posicao].index;
  const end = (posicao + 1 < matches.length) ? matches[posicao + 1].index : fullText.length;
  return fullText.slice(start, end).trim();
}

/**
 * Substitui o bloco de UMA aula no texto integral do plano de aula, mantendo
 * a linha de título "# Aula N: ..." original e as demais seções intactas.
 * Contraparte de extractLessonBlock — usada pela fase de realinhamento da
 * Etapa 6. Índice sem heading correspondente devolve o texto inalterado.
 * @param {string} fullText - Plano de aula integral.
 * @param {number} index - Índice 0-based da aula.
 * @param {string} novoCorpo - Novo corpo da seção da aula.
 * @returns {string} Plano de aula atualizado.
 */
function replaceLessonBlock(fullText, index, novoCorpo) {
  if (!fullText) return fullText;
  const regex = /^# Aula (\d+):.*$/gm;
  const matches = [...fullText.matchAll(regex)];
  const posicao = matches.findIndex(m => Number(m[1]) === index + 1);
  const target = posicao >= 0 ? matches[posicao] : undefined;
  if (!target) return fullText;
  const headingLine = target[0];
  const start = target.index;
  const end = (posicao + 1 < matches.length) ? matches[posicao + 1].index : fullText.length;
  const antes = fullText.slice(0, start);
  const depois = fullText.slice(end);
  return antes + headingLine + '\n\n' + (novoCorpo || '').trim() + (depois ? '\n\n' + depois : '\n');
}

/**
 * Extrai (e remove) as linhas "> ⚠️ ALERTA DE ESCOPO:" de uma seção realinhada —
 * os alertas vão apenas para o relatório de melhorias, nunca para o plano persistido.
 * @param {string} texto - Seção realinhada do plano de aula.
 * @returns {{secao: string, alertas: string[]}} Seção sem os alertas e a lista de alertas.
 */
function extractScopeAlerts(texto) {
  const alertas = [];
  const secao = (texto || '')
    .replace(/^>\s*⚠️?\s*ALERTA DE ESCOPO:\s*(.*)$/gim, (_, msg) => { alertas.push(msg.trim()); return ''; })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { secao, alertas };
}

/**
 * Extrai os bullets de "### Resumo de Melhorias Propostas" da revisão de UMA
 * aula — alimenta a seção consolidada "Melhorias a serem Aplicadas" do relatório.
 * @param {string} textoAula - Revisão de uma aula.
 * @returns {string[]} Melhorias propostas.
 */
function extractResumoMelhorias(textoAula) {
  const m = (textoAula || '').match(/###\s*Resumo de Melhorias Propostas\s*\n([\s\S]*?)(?=\n###\s|\n#\s|$)/i);
  if (!m) return [];
  return m[1].split('\n')
    .map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(l => l && !/^nenhuma\.?$/i.test(l));
}

/**
 * Parser da seção "Melhorias a serem Aplicadas" do documento de revisão
 * anotado pelo revisor humano. Única zona lida pelo sistema; o resto do
 * documento é livre. Retorna null se a seção não existir (aciona o fallback
 * legado de "Observações do Revisor"). Regras (ver change melhorias-secao-
 * estruturada): âncora = ÚLTIMA linha que inicia com o título (tolerante a
 * acentos/caixa/#); blocos por linha "Aula NN" mapeados PELO NÚMERO; cada
 * linha não vazia = 1 melhoria (mammoth descarta marcadores de lista do Word
 * — prefixos são removidos, nunca exigidos); "Nenhuma" pula a aula. O
 * marcador `[user]` sinaliza itens forçados (ver change marcador-user-forca-
 * aplicacao-e-filtro-aulas-listadas), aceito em duas formas — sozinho numa
 * linha (força todos os itens do bloco a partir dali) ou como prefixo de um
 * item (`[user] texto`, mesmo padrão já usado pela tag `[Critério]` deste
 * projeto — força só aquele item, com o prefixo removido do texto antes de
 * seguir para o modelo). Essas melhorias entram na mesma lista de itens, mas
 * a aula é sinalizada em `forcadoPorAula` para que o gate de score seja
 * ignorado por completo.
 * @param {string} texto - Texto extraído do .docx anotado.
 * @param {number} totalAulas
 * @returns {?{porAula: Object<number, string[]>, avisos: string[], forcadoPorAula: Object<number, boolean>}}
 *   Melhorias por número de aula, avisos de leitura e aulas com itens `[user]`.
 */
function parseMelhoriasEstruturadas(texto, totalAulas) {
  if (!texto) return null;
  const normLine = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const lines = texto.split(/\r?\n/);

  let anchor = -1;
  for (let i = 0; i < lines.length; i++) {
    if (normLine(lines[i]).replace(/^#+\s*/, '').startsWith('melhorias a serem aplicadas')) anchor = i;
  }
  if (anchor === -1) return null;

  const porAula = Array.from({ length: totalAulas }, () => []);
  const forcadoPorAula = Array.from({ length: totalAulas }, () => false);
  const avisos = [];
  let atual = -1;
  let apósMarcador = false;

  for (let i = anchor + 1; i < lines.length; i++) {
    const bruta = lines[i].trim();
    if (!bruta) continue;
    const mAula = bruta.match(/^aula\s*(\d{1,3})\b/i);
    if (mAula) {
      const num = parseInt(mAula[1], 10);
      if (num >= 1 && num <= totalAulas) {
        atual = num - 1;
      } else {
        atual = -1;
        avisos.push(`Bloco "Aula ${num}" ignorado — o curso tem ${totalAulas} aula(s).`);
      }
      apósMarcador = false;
      continue;
    }
    if (atual === -1) continue;
    if (normLine(bruta).replace(/\.$/, '') === '[user]') {
      apósMarcador = true;
      continue;
    }
    const item = bruta.replace(/^(?:[-*•]|\d+[.)])\s*/, '').trim();
    if (!item) continue;
    if (/^nenhuma\.?$/i.test(item)) {
      porAula[atual] = [];
      forcadoPorAula[atual] = false;
      atual = -1; // trava o bloco: linhas seguintes até a próxima "Aula NN" são ignoradas
      continue;
    }
    const mInline = item.match(/^\[user\]\.?\s*(.*)$/i);
    if (mInline) {
      const textoForcado = mInline[1].trim();
      if (textoForcado) {
        porAula[atual].push(textoForcado);
        forcadoPorAula[atual] = true;
      }
      continue;
    }
    porAula[atual].push(item);
    if (apósMarcador) forcadoPorAula[atual] = true;
  }
  return { porAula, avisos, forcadoPorAula };
}

/**
 * Uma resposta de melhorias é completa quando não foi cortada por limite de
 * tokens, não tem bloco <<<SECAO:>>> aberto sem fechamento, e contém a seção
 * final obrigatória "### Melhorias Aplicadas".
 * @param {string} texto
 * @param {string} finishReason
 * @returns {boolean}
 */
function isRespostaMelhoriasCompleta(texto, finishReason) {
  if (finishReason === 'length') return false;
  const t = texto || '';
  const abertos = (t.match(/<<<SECAO:/g) || []).length;
  const fechados = (t.match(/<<<FIM_SECAO>>>/g) || []).length;
  if (abertos !== fechados) return false;
  return /###\s*Melhorias Aplicadas/i.test(t);
}

/**
 * Normaliza um título de seção para comparação (sem acentos, numeração, `#` e caixa).
 * @param {string} s
 * @returns {string}
 */
function normalizeTitulo(s) {
  return (s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Limiar de similaridade acima do qual uma seção "substituída" é sinalizada
// como possivelmente sem mudança real — calibrado empiricamente (ver design.md
// do change verificacao-mecanica-melhorias): seção idêntica devolvida pelo
// modelo mediu 1.000; seção alongada mas declarada "resumida" mediu 0.931;
// uma reescrita genuína e substancial mediu 0.431. Investigação nasceu de um
// caso real em que o modelo declarava melhorias aplicadas que nunca
// aconteceram no texto — esta checagem não corrige isso, só torna visível.
//
// ATENÇÃO (change deteccao-de-mudanca-no-ciclo, 2026-12-07): esses três números
// foram medidos quando `textSimilarity` comparava só as primeiras 120 palavras.
// Os chamadores que detectam mudança passaram a comparar o texto inteiro, então
// a calibração precisa ser relida com os dados novos antes de alguém ajustar
// este limiar. Mexer no limiar junto com a medida tornaria impossível saber
// qual efeito veio de qual.
const LIMIAR_SECAO_SUSPEITA = 0.85;

/**
 * Extrai a lista FIXA de seções do texto original — calculada uma única vez,
 * nunca reexaminada depois de alguma alteração. Cabeçalho válido é uma linha
 * não vazia, isolada por linha em branco antes E depois, curta e sem terminar
 * em pontuação de frase. Essa dupla exigência (isolamento + sem pontuação)
 * evita dois falsos positivos reais: uma frase de corpo que MENCIONA o título
 * de outra seção como substring (ex.: "...os erros comuns e pontos de
 * atenção devem ser evitados...") nunca é isolada por linha em branco nos
 * dois lados, e quase sempre termina em ponto — não vira candidata a
 * cabeçalho. Ver design.md do change corrigir-duplicacao-patch-secional para
 * o histórico do bug que isso corrige (duplicação de seções após múltiplos
 * ciclos de melhorias).
 * @param {string} texto - Texto original da aula.
 * @returns {Object[]} Seções com título, título normalizado e posição no texto.
 */
function parseSecoesFixas(texto) {
  const linhas = (texto || '').split('\n');
  const candidatos = [];
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i].trim();
    if (!l) continue;
    const antesVazia = i === 0 || linhas[i - 1].trim() === '';
    const depoisVazia = i === linhas.length - 1 || linhas[i + 1].trim() === '';
    const pareceTitulo = l.length < 90 && !/[.,:;!?]$/.test(l) && /^[A-ZÁÉÍÓÚÀÂÊÔÃÕÇ0-9#*]/.test(l);
    if (antesVazia && depoisVazia && pareceTitulo) candidatos.push({ linha: i, titulo: l });
  }
  return candidatos.map((c, idx) => ({
    titulo: c.titulo,
    tituloNorm: normalizeTitulo(c.titulo),
    inicioHeading: c.linha,
    inicioCorpo: c.linha + 1,
    fimCorpo: idx + 1 < candidatos.length ? candidatos[idx + 1].linha : linhas.length
  }));
}

/**
 * Remove, do corpo de uma seção substituída, uma eventual primeira linha
 * (após linhas em branco iniciais) que apenas ecoa o título normalizado da
 * seção-alvo. O modelo às vezes reafirma o título como abertura do próprio
 * corpo, mesmo instruído a não reproduzi-lo — sem esta limpeza, a reconstrução
 * insere esse eco logo após o cabeçalho real, criando uma segunda ocorrência
 * do mesmo título que a rede de segurança de duplicação (corretamente) rejeita
 * como se fosse uma duplicação real. Só remove eco EXATO da linha inteira —
 * nunca uma menção parcial ou diferente.
 * @param {string} corpo - Corpo novo da seção.
 * @param {string} tituloNorm - Título normalizado da seção-alvo.
 * @returns {string}
 */
function removerEcoTitulo(corpo, tituloNorm) {
  const linhas = corpo.split('\n');
  let i = 0;
  while (i < linhas.length && linhas[i].trim() === '') i++;
  if (i < linhas.length && normalizeTitulo(linhas[i]) === tituloNorm) {
    linhas.splice(0, i + 1);
    while (linhas.length && linhas[0].trim() === '') linhas.shift();
    return linhas.join('\n');
  }
  return corpo;
}

/**
 * Funde um patch por seção ("<<<SECAO: título>>>...<<<FIM_SECAO>>>", um ou mais
 * blocos) no texto original de uma aula. Localiza cada título por igualdade
 * EXATA (normalizada) contra a lista fixa de `parseSecoesFixas(textoOriginal)`
 * — nunca por substring contra uma linha qualquer, e nunca reexaminando um
 * texto que já foi parcialmente reconstruído (as duas causas raiz da
 * duplicação de seções corrigida por este change). A reconstrução do
 * resultado é feita em um único passe sobre essa lista fixa. Título não
 * encontrado na lista vira seção nova, acrescentada ao final. Sem nenhum
 * "<<<SECAO:" no patch, devolve o patch como reescrita integral (fallback —
 * mesmo comportamento anterior a esta mudança).
 * Retorna { texto, substituidas: [], novas: [], suspeitas: [...] } — suspeitas
 * cobre: seção substituída cujo corpo novo mal difere do antigo
 * ({titulo, similaridade}); bloco duplicado no mesmo patch, deduplicado
 * ({titulo, motivo: 'duplicado_no_patch'}); título ambíguo no original
 * ({titulo, motivo: 'titulo_ambiguo', ocorrencias}); ou merge inteiro
 * rejeitado pela rede de segurança pós-merge ({titulo, motivo:
 * 'merge_rejeitado_duplicacao'}), caso em que `texto` volta a ser o original.
 * @param {string} textoOriginal - Conteúdo atual da aula.
 * @param {string} patchTexto - Resposta de `aplicarMelhoriasSkill`.
 * @returns {{texto: string, substituidas: string[], novas: string[], suspeitas: Object[]}}
 * @example
 * mergeSecoesConteudo(aula, '<<<SECAO: Exemplos>>>\nNovo texto\n<<<FIM_SECAO>>>');
 */
function mergeSecoesConteudo(textoOriginal, patchTexto) {
  const blocoRegex = /<<<SECAO:\s*([^\n>]+?)\s*>>>\n?([\s\S]*?)<<<FIM_SECAO>>>/g;
  const blocosBrutos = [...(patchTexto || '').matchAll(blocoRegex)];
  if (!blocosBrutos.length) {
    return { texto: patchTexto, substituidas: [], novas: [], suspeitas: [] };
  }

  const suspeitas = [];

  // Deduplica blocos do mesmo título dentro do MESMO patch — cenário real:
  // uma continuação por truncamento reescreve do zero uma seção que já
  // tinha sido fechada na tentativa anterior. Mantém o último (versão mais
  // completa) e sinaliza o(s) descartado(s).
  const blocosPorTitulo = new Map();
  for (const [, tituloBruto, corpoBruto] of blocosBrutos) {
    const titulo = tituloBruto.trim();
    const corpo = corpoBruto.trim();
    const tituloNorm = normalizeTitulo(titulo);
    if (blocosPorTitulo.has(tituloNorm)) suspeitas.push({ titulo, motivo: 'duplicado_no_patch' });
    blocosPorTitulo.set(tituloNorm, { titulo, corpo });
  }
  const blocos = [...blocosPorTitulo.values()];

  const linhasOriginais = (textoOriginal || '').split('\n');
  const secoesFixas = parseSecoesFixas(textoOriginal);

  const substituidas = [];
  const novas = [];
  const corpoPorSecao = new Map(); // índice em secoesFixas -> corpo novo

  for (const { titulo, corpo } of blocos) {
    const alvo = normalizeTitulo(titulo);
    const ocorrencias = secoesFixas.filter(s => s.tituloNorm === alvo);

    if (!ocorrencias.length) {
      novas.push(titulo);
      continue;
    }
    if (ocorrencias.length > 1) {
      suspeitas.push({ titulo, motivo: 'titulo_ambiguo', ocorrencias: ocorrencias.length });
    }

    // Nunca adivinha qual ocorrência era a pretendida — aplica sempre à
    // primeira, a opção menos destrutiva possível.
    const idx = secoesFixas.indexOf(ocorrencias[0]);
    const corpoSanitizado = removerEcoTitulo(corpo, alvo);
    corpoPorSecao.set(idx, corpoSanitizado);
    substituidas.push(titulo);

    const corpoAntigo = linhasOriginais.slice(ocorrencias[0].inicioCorpo, ocorrencias[0].fimCorpo).join('\n').trim();
    // Detector de mudança: compara a seção inteira. Com a amostra padrão, uma
    // seção com a abertura preservada e o corpo reescrito mediria ≈ 1,00 e
    // seria apontada como suspeita de não ter mudado.
    const similaridade = textSimilarity(corpoAntigo, corpoSanitizado, { limitePalavras: Infinity });
    if (similaridade >= LIMIAR_SECAO_SUSPEITA) suspeitas.push({ titulo, similaridade });
  }

  // Reconstrução em um único passe: preâmbulo (texto antes do primeiro
  // cabeçalho, preservado sempre, mesmo se nenhum cabeçalho for reconhecido)
  // + cada seção original (corpo novo se substituída, corpo original
  // byte a byte caso contrário) + seções novas ao final, na ordem do patch.
  const fimPreambulo = secoesFixas.length ? secoesFixas[0].inicioHeading : linhasOriginais.length;
  const linhasResultado = linhasOriginais.slice(0, fimPreambulo);
  secoesFixas.forEach((secao, idx) => {
    linhasResultado.push(linhasOriginais[secao.inicioHeading]);
    if (corpoPorSecao.has(idx)) linhasResultado.push('', corpoPorSecao.get(idx), '');
    else linhasResultado.push(...linhasOriginais.slice(secao.inicioCorpo, secao.fimCorpo));
  });
  for (const { titulo, corpo } of blocos) {
    if (novas.includes(titulo)) linhasResultado.push('', titulo, '', corpo, '');
  }

  const textoReconstruido = linhasResultado.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const texto = textoReconstruido ? textoReconstruido + '\n' : (textoOriginal || '');

  // Rede de segurança: nenhum título pode aparecer, no resultado, mais vezes
  // do que o esperado (ocorrências originais + seções genuinamente novas).
  // Se acontecer, é sinal de que o próprio corpo novo introduziu, por
  // acidente, algo que parece um cabeçalho duplicado — rejeita o merge
  // inteiro em vez de arriscar persistir a duplicação.
  const contagemEsperada = new Map();
  secoesFixas.forEach(s => contagemEsperada.set(s.tituloNorm, (contagemEsperada.get(s.tituloNorm) || 0) + 1));
  novas.forEach(t => {
    const n = normalizeTitulo(t);
    contagemEsperada.set(n, (contagemEsperada.get(n) || 0) + 1);
  });
  const contagemResultado = new Map();
  parseSecoesFixas(texto).forEach(s => contagemResultado.set(s.tituloNorm, (contagemResultado.get(s.tituloNorm) || 0) + 1));

  for (const [tituloNorm, count] of contagemResultado) {
    if (count > (contagemEsperada.get(tituloNorm) || 0)) {
      return {
        texto: textoOriginal || '',
        substituidas: [],
        novas: [],
        suspeitas: [{ titulo: tituloNorm, motivo: 'merge_rejeitado_duplicacao' }]
      };
    }
  }

  return { texto, substituidas, novas, suspeitas };
}

/**
 * Extrai termos que uma melhoria espera ver refletidos no resultado final:
 * trechos entre aspas (ex.: "Círculo de Histórias") e siglas em maiúsculas
 * (ex.: BNCC). Usado pela checagem de termo-chave — segunda frente da
 * verificação mecânica, complementar à similaridade de seção (pega o caso em
 * que a seção mudou bastante mas nunca tocou no termo pedido).
 * @param {string} melhoria - Texto de um item de melhoria.
 * @returns {string[]}
 */
function extrairTermosEsperados(melhoria) {
  const termos = [];
  for (const m of (melhoria || '').matchAll(/"([^"]{3,60})"/g)) termos.push(m[1].trim());
  for (const m of (melhoria || '').matchAll(/\b[A-ZÇÃÕÁÉÍÓÚÊÂÀ]{2,8}\b/g)) termos.push(m[0]);
  return termos;
}

/**
 * Verdadeiro se `termo` não aparece (tolerante a acento/caixa) em nenhum dos
 * dois textos finais — conteúdo da aula e plano de aula. Presente em qualquer
 * um dos dois já basta para não sinalizar (a correção pode legitimamente ter
 * acontecido em qualquer um dos dois documentos).
 * @param {string} termo
 * @param {string} conteudoFinal
 * @param {string} planoFinal
 * @returns {boolean}
 */
function termoAusente(termo, conteudoFinal, planoFinal) {
  const alvo = normalizeTitulo(termo);
  if (!alvo) return false;
  return !normalizeTitulo(conteudoFinal).includes(alvo) && !normalizeTitulo(planoFinal).includes(alvo);
}

/** Palavras comparadas por padrão: amostra da abertura, suficiente para detectar duplicação entre aulas. */
const SIMILARIDADE_PALAVRAS_PADRAO = 120;

/**
 * Similaridade simples por sobreposição de palavras (Jaccard), sobre as
 * primeiras `limitePalavras` palavras de cada texto.
 *
 * A amostra padrão existe para o uso original — detectar duplicação **entre
 * aulas**, onde a abertura já denuncia a cópia. **Não use o padrão como detector
 * de "este documento mudou"**: uma aula de 3.000 palavras com a introdução
 * preservada e o corpo inteiro reescrito mede ≈ 1,00 e é relatada como
 * inalterada. Para essa pergunta passe `limitePalavras: Infinity`.
 * @param {string} a
 * @param {string} b
 * @param {Object} [opcoes]
 * @param {number} [opcoes.limitePalavras=120] - Palavras consideradas de cada texto; `Infinity` compara tudo.
 * @returns {number} Similaridade de 0 a 1.
 * @example
 * textSimilarity(antigo, novo);                            // duplicação entre aulas
 * textSimilarity(antigo, novo, { limitePalavras: Infinity }); // "mudou de verdade?"
 */
function textSimilarity(a, b, { limitePalavras = SIMILARIDADE_PALAVRAS_PADRAO } = {}) {
  const words = s => (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .slice(0, limitePalavras);
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  if (!wa.size || !wb.size) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size);
}

// ── Sistema de score de qualidade (ver capability quality-scoring) ─────────
// Score = 0.7 × RubricaLLM + 0.3 × Determinístico. A rubrica (5 critérios,
// avaliada por LLM) captura nuance pedagógica; o determinístico (3 funções
// puras, sem chamada de API) ancora o score contra o ruído de calibração do
// LLM entre chamadas — é o que torna "score do ciclo N" comparável com
// "score do ciclo N+1", ao contrário da nota holística anterior.
const PESOS_RUBRICA = {
  planoAula: 0.30,
  planoEnsinoEmenta: 0.25,
  nivelPublicoModalidade: 0.20,
  qualidadeDidatica: 0.15,
  clarezaEstrutura: 0.10
};
// Limiar de ganho mínimo para aceitar um candidato revisado (gate do ciclo
// de melhorias) e para considerar um ciclo "convergido" (early stopping).
// Mesma ordem de grandeza nos dois contextos — "ganho insignificante" tem
// o mesmo significado em ambos.
const EPSILON_ACEITE = 0.02;
const EPSILON_CONVERGENCIA = 0.02;

// Seções esperadas no conteúdo de uma aula (conteudoSkill) — usadas para
// medir completude estrutural. Busca tolerante por título (mesmo padrão de
// normalizeTitulo/mergeSecoesConteudo), não por nível de heading Markdown.
const SECOES_ESPERADAS_CONTEUDO = [
  'fundamentacao tecnica',
  'exemplos praticos',
  'erros comuns',
  'sintese'
];

/**
 * Com pesquisa web, inclui também o componente de fundamentação em fontes.
 * Componentes determinísticos do score (0-1 cada, sem chamada de API):
 * (1) cobertura de objetivos — fração dos termos significativos de
 * aula.objetivos presentes no texto; (2) penalidade de sobreposição —
 * 1 - max(0, maiorSimilaridadeComOutraAula - 0.55), mesmo limiar já usado
 * no sistema; (3) completude estrutural — fração das seções esperadas
 * detectáveis por título tolerante no texto.
 * @param {string} texto - Conteúdo da aula.
 * @param {{objetivos: string}} aula - `LessonMeta`.
 * @param {number} [sobreposicaoMaxima=0] - Maior similaridade com outra aula.
 * @param {?number} [fundamentacaoScore=null] - De `fundamentacao.calcularFundamentacao`.
 * @returns {Object} Componentes e score determinístico (0 a 1).
 */
function computeScoreDeterministico(texto, aula, sobreposicaoMaxima = 0, fundamentacaoScore = null) {
  const textoNorm = normalizeTitulo(texto);

  const termosObjetivo = normalizeTitulo(aula?.objetivos)
    .split(' ')
    .filter(w => w.length > 3);
  const cobertura = termosObjetivo.length
    ? termosObjetivo.filter(t => textoNorm.includes(t)).length / termosObjetivo.length
    : 1;

  const penalidadeSobreposicao = Math.max(0, 1 - Math.max(0, sobreposicaoMaxima - 0.55));

  const secoesPresentes = SECOES_ESPERADAS_CONTEUDO.filter(s => textoNorm.includes(s)).length;
  const completudeEstrutural = secoesPresentes / SECOES_ESPERADAS_CONTEUDO.length;

  // Fundamentação em fontes: componente extra, ativo só com pesquisa em `web`
  // (fundamentacaoScore numérico). Entra na média do determinístico — o peso de 30%
  // do determinístico na nota composta e a rubrica de 5 critérios não mudam.
  const componentesBase = [cobertura, penalidadeSobreposicao, completudeEstrutural];
  const comFundamentacao = typeof fundamentacaoScore === 'number';
  if (comFundamentacao) componentesBase.push(fundamentacaoScore);
  const determ = componentesBase.reduce((a, b) => a + b, 0) / componentesBase.length;
  return {
    determ: Math.max(0, Math.min(1, determ)),
    componentes: { cobertura, penalidadeSobreposicao, completudeEstrutural, ...(comFundamentacao ? { fundamentacao: fundamentacaoScore } : {}) }
  };
}

/**
 * Fórmula: `Score = 0,7 × RubricaLLM + 0,3 × Determinístico` (capability `quality-scoring`).
 * Compõe o score final a partir da rubrica (5 critérios 0-10) e do
 * determinístico (0-1). Retorna também rubricaLLM (0-1) para o relatório.
 * @param {Object<string, number>} rubrica10 - Notas 0–10 por critério.
 * @param {number} determ0a1 - Score determinístico.
 * @param {Object<string, number>} [pesos=PESOS_RUBRICA] - Peso de cada critério.
 * @returns {Object} Score final (0 a 1) e `rubricaLLM`.
 */
function computeScoreComposto(rubrica10, determ0a1, pesos = PESOS_RUBRICA) {
  const r = rubrica10 || {};
  const rubricaLLM =
    ((r.planoAula ?? 0) / 10) * pesos.planoAula +
    ((r.planoEnsinoEmenta ?? 0) / 10) * pesos.planoEnsinoEmenta +
    ((r.nivelPublicoModalidade ?? 0) / 10) * pesos.nivelPublicoModalidade +
    ((r.qualidadeDidatica ?? 0) / 10) * pesos.qualidadeDidatica +
    ((r.clarezaEstrutura ?? 0) / 10) * pesos.clarezaEstrutura;

  const score = 0.7 * rubricaLLM + 0.3 * (determ0a1 ?? 0);
  return {
    score: Math.round(Math.max(0, Math.min(1, score)) * 100) / 100,
    rubricaLLM: Math.round(Math.max(0, Math.min(1, rubricaLLM)) * 100) / 100
  };
}

/**
 * Extrai os 5 critérios da rubrica de um texto de revisão (formato pedido em
 * revisaoQualidadeSkill: "Critério: N/10"). Retorna null se nenhum critério
 * for reconhecido — aciona o fallback para o formato antigo de nota única.
 * @param {string} texto - Revisão de uma aula.
 * @returns {?{criterios: Object<string, ?number>, rubricaLLM: number}}
 */
function parseRubricaCriterios(texto) {
  const t = texto || '';
  const buscar = (label) => {
    const re = new RegExp(label + '\\s*:?\\s*(\\d+(?:\\.\\d+)?)\\s*/\\s*10', 'i');
    const m = t.match(re);
    return m ? Math.max(0, Math.min(10, parseFloat(m[1]))) : null;
  };
  const criterios = {
    planoAula: buscar('Ader[êe]ncia ao Plano de Aula'),
    planoEnsinoEmenta: buscar('Ader[êe]ncia ao Plano de Ensino e Ementa'),
    nivelPublicoModalidade: buscar('Adequa[çc][ãa]o a N[íi]vel[/,]P[úu]blico[/,]Modalidade'),
    qualidadeDidatica: buscar('Qualidade Did[áa]tica'),
    clarezaEstrutura: buscar('Clareza e Estrutura')
  };
  const valores = Object.values(criterios);
  if (valores.some(v => v === null)) return null;
  // determ=0 aqui é só para reaproveitar o cálculo da média ponderada da
  // rubrica dentro de computeScoreComposto — o campo `rubricaLLM` retornado
  // já é o valor puro (0-1), sem o fator de composição 0.7/0.3.
  const { rubricaLLM } = computeScoreComposto(criterios, 0);
  return { criterios, rubricaLLM };
}

// Rótulos legíveis dos critérios da rubrica (chave interna → nome exibido).
const ROTULOS_CRITERIOS = {
  planoAula: 'Aderência ao Plano de Aula',
  planoEnsinoEmenta: 'Aderência ao Plano de Ensino e Ementa',
  nivelPublicoModalidade: 'Adequação a Nível/Público/Modalidade',
  qualidadeDidatica: 'Qualidade Didática',
  clarezaEstrutura: 'Clareza e Estrutura'
};

/**
 * Monta a linha "Foco sugerido desta rodada" a partir dos critérios parseados
 * da rubrica — o critério de menor nota é onde uma melhoria tem mais espaço
 * de ganho (nivelamento) e, pelos pesos do score composto, é a única direção
 * com chance sistemática de passar no gate de aceite (+0.02). Retorna '' se
 * todos os critérios estiverem ≥ 9 (sem foco: sinal de convergência).
 * @param {Object<string, number>} criterios
 * @returns {string}
 */
function buildFocoSugerido(criterios) {
  const entradas = Object.entries(criterios || {}).filter(([, v]) => typeof v === 'number');
  if (!entradas.length) return '';
  const [chaveMin, notaMin] = entradas.reduce((min, e) => (e[1] < min[1] ? e : min));
  if (notaMin >= 9) return '';
  return `\n\n**Foco sugerido desta rodada:** ${ROTULOS_CRITERIOS[chaveMin] || chaveMin} (${notaMin}/10)\n`;
}

// ── Diretório "saídas" — memória persistente entre etapas ──────────────────
const SAIDAS_ROOT = path.join(__dirname, 'saídas');

/**
 * Converte o nome do curso em nome de pasta (`"Nome do Curso"` → `"Nome_do_Curso"`).
 * Usado só no fallback legado `saídas/{slug}`.
 * @param {string} s
 * @returns {string}
 */
function slugify(s) {
  return (s || 'curso')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'curso';
}

/**
 * Caminho da pasta raiz do projeto (`pastaProjeto`, ou `saídas/{slug}` em projetos
 * legados), **sem criar nada** no disco.
 *
 * Esta é a versão para quem só lê. Criar pasta ao ler tem consequência: até esta
 * separação, abrir uma pasta vazia deixava lá um `scr/` órfão, e a validação
 * seguinte recusava a própria pasta por "não estar vazia" ({@link validarPastaProjeto}).
 * @param {Object} sess
 * @returns {string}
 * @throws {Error} Com `semProjeto: true`, se a sessão não tem pasta nem nome.
 * @example
 * const arquivo = path.join(scrPath(sess), 'projeto.json'); // leitura: não cria
 */
function courseRootPath(sess) {
  const pasta = String(sess.config?.pastaProjeto || '').trim();
  const nome = String(sess.config?.nome || '').trim();
  // Sem pasta E sem nome não existe projeto: o fallback antigo caía em
  // `saídas/curso` (slugify('') === 'curso'), uma pasta genérica dentro da
  // própria aplicação. Um curso gerado por sessão vazia ia para lá e sumia de
  // vista — e, pior, se misturava ao de outra sessão igualmente anônima.
  if (!pasta && !nome) {
    const err = new Error(MSG_SEM_PROJETO);
    err.semProjeto = true;
    throw err;
  }
  return pasta || path.join(SAIDAS_ROOT, slugify(nome));
}

/**
 * Caminho da pasta `scr/` (artefatos internos `.txt`/`.json`), **sem criá-la**.
 * Use em leitura; para gravar, use {@link courseScrDir}.
 * @param {Object} sess
 * @returns {string}
 */
function scrPath(sess) {
  return path.join(courseRootPath(sess), 'scr');
}

/**
 * Pasta raiz do projeto, criada se não existir. Use ao **gravar**.
 * @param {Object} sess
 * @returns {string}
 */
function courseRootDir(sess) {
  const dir = courseRootPath(sess);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Pasta `scr/` do projeto, criada se não existir. Use ao **gravar**.
 * @param {Object} sess
 * @returns {string}
 */
function courseScrDir(sess) {
  const dir = scrPath(sess);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Abre o diálogo nativo de seleção de pasta do Windows a partir do processo do
// servidor (necessário porque navegadores não expõem caminhos absolutos de
// pastas ao JavaScript da página). Só faz sentido para uso local, com servidor
// e navegador na mesma máquina — ver capability native-folder-picker.
// Última pasta escolhida no seletor (persistida no servidor, para o diálogo
// abrir nela da próxima vez em vez de na raiz do usuário). O caminho do arquivo
// pode ser redirecionado por ULTIMA_PASTA_FILE (usado nos testes).
function ultimaPastaFile() {
  return process.env.ULTIMA_PASTA_FILE || path.join(__dirname, '.ultima-pasta.json');
}

/**
 * Devolve a última pasta lembrada, ou null se não houver, o arquivo estiver
 * ilegível ou a pasta não existir mais.
 * @returns {?string}
 */
function lerUltimaPasta() {
  try {
    const { pasta } = JSON.parse(fs.readFileSync(ultimaPastaFile(), 'utf-8'));
    if (typeof pasta === 'string' && pasta && fs.existsSync(pasta)) return pasta;
  } catch { /* sem arquivo ou ilegível: sem pasta lembrada */ }
  return null;
}

/**
 * Lembra a última pasta escolhida no seletor nativo.
 * @param {string} pasta
 */
function gravarUltimaPasta(pasta) {
  try {
    fs.writeFileSync(ultimaPastaFile(), JSON.stringify({ pasta, atualizadoEm: new Date().toISOString() }, null, 2), 'utf-8');
  } catch (err) {
    logger.warn(`[escolher-pasta] Não foi possível gravar a última pasta: ${err.message}`);
  }
}

/**
 * Abre o diálogo nativo de seleção de pasta do Windows (PowerShell + `System.Windows.Forms`)
 * a partir do processo do servidor, porque o navegador não expõe caminhos absolutos.
 * Só faz sentido em uso local, com servidor e navegador na mesma máquina.
 * @param {?string} [pastaInicial=null] - Pasta em que o diálogo abre.
 * @returns {Promise<?string>} Pasta escolhida, ou `null` se o usuário cancelar.
 */
function escolherPastaWindows(pastaInicial = null) {
  return new Promise((resolve, reject) => {
    // Usa um Form invisível TopMost como dono do diálogo em vez de tentar
    // reaproveitar o HWND do navegador via GetForegroundWindow/P-Invoke: mais
    // simples (sem compilação de C# via Add-Type) e mais confiável, porque
    // TopMost força o diálogo acima de qualquer janela independentemente de
    // qual processo está com foco no instante em que o script roda.
    const script = `
      Add-Type -AssemblyName System.Windows.Forms

      $owner = New-Object System.Windows.Forms.Form
      $owner.TopMost = $true
      $owner.StartPosition = 'CenterScreen'
      $owner.Width = 0
      $owner.Height = 0
      $owner.ShowInTaskbar = $false
      [void]$owner.Show()
      [void]$owner.Focus()

      $f = New-Object System.Windows.Forms.FolderBrowserDialog
      $f.Description = 'Selecione a pasta do projeto'
      if ($env:PASTA_INICIAL) { $f.SelectedPath = $env:PASTA_INICIAL }

      $result = $f.ShowDialog($owner)
      $owner.Close()

      if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
        Write-Output $f.SelectedPath
      }
    `;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      // A pasta inicial vai por variável de ambiente (não interpolada no script).
      { timeout: 120_000, env: { ...process.env, PASTA_INICIAL: pastaInicial || '' } },
      (err, stdout, stderr) => {
        if (err) {
          if (stderr) err.message += `\n${stderr}`;
          return reject(err);
        }
        const pasta = stdout.trim();
        resolve(pasta || null);
      }
    );
  });
}

/**
 * Lê a "memória" (texto puro) de uma etapa já persistida, se existir.
 * @param {Object} sess
 * @param {string} baseName - Nome do arquivo sem extensão (ex.: `ementa`).
 * @returns {string} Conteúdo de `scr/{baseName}.txt`, ou `''`.
 */
function readMemory(sess, baseName) {
  try {
    return fs.readFileSync(path.join(scrPath(sess), `${baseName}.txt`), 'utf-8');
  } catch {
    return '';
  }
}

/**
 * Monta o conteúdo consolidado do curso a partir das aulas, no mesmo formato que
 * o laço de geração produz (`# Aula N: Título` seguido do texto, aulas separadas
 * por linha em branco dupla).
 *
 * `sess.conteudo` é um **derivado** de `conteudoPorAula` — é dele que saem o
 * `conteudo_final.docx` e o export da Etapa 5. Esta função existe para que toda
 * reconstrução use a mesma montagem: duplicá-la foi o que deixou o import de
 * uma aula atualizar o item da lista e esquecer o consolidado.
 * @param {Array<{titulo: (string|undefined), texto: (string|undefined)}>} [aulas=[]]
 * @returns {string} Conteúdo consolidado; `''` se não houver aulas.
 * @example
 * consolidarConteudoDasAulas([{ titulo: 'Variáveis', texto: 'corpo' }]);
 * // => '# Aula 1: Variáveis\n\ncorpo'
 */
function consolidarConteudoDasAulas(aulas = []) {
  return (aulas || []).map((a, i) =>
    `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${a.titulo}\n\n${a.texto || ''}`
  ).join('');
}

/**
 * Reconstrói sess.aulas a partir dos arquivos aula{NN}_conteudo.txt em disco,
 * para projetos cujo projeto.json ficou com "aulas": [] (ex.: sessão perdida
 * em memória antes de sess.aulas ser persistida), mas cujo conteúdo de cada
 * aula já foi gerado e gravado normalmente. Extrai o título da primeira linha
 * de cada arquivo (formato "# Aula N - Título" / "# Aula N: Título").
 * @param {Object} sess
 * @returns {Object[]} Aulas reconstruídas.
 */
function reconstruirAulasApartirDosArquivos(sess) {
  let arquivos;
  try {
    arquivos = fs.readdirSync(scrPath(sess));
  } catch {
    return [];
  }
  const indices = arquivos
    .map(f => f.match(/^aula(\d+)_conteudo\.txt$/))
    .filter(Boolean)
    .map(m => Number(m[1]))
    .sort((a, b) => a - b);

  return indices.map(n => {
    const idx = String(n).padStart(2, '0');
    const primeiraLinha = readMemory(sess, `aula${idx}_conteudo`).split('\n')[0] || '';
    const tituloMatch = primeiraLinha.match(/Aula\s*\d+\s*[-:–]\s*(.+)$/i);
    return { titulo: tituloMatch ? tituloMatch[1].trim() : `Aula ${n}`, modulo: '', objetivos: '' };
  });
}

/**
 * Restaura sess.conteudoPorAula a partir do disco quando a sessão in-memory
 * está vazia (ex.: restart do servidor, refresh de página sem carregar projeto).
 * Opera em cascata: sess.aulas → projeto.json → arquivos em disco → erro 400
 * (responsabilidade do caller).
 * Preenche `sess.conteudoPorAula` (`LessonContent[]`); se nada for encontrado, o campo
 * continua vazio.
 * @param {Object} sess
 */
function restoreConteudoPorAula(sess) {
  if (sess.conteudoPorAula?.length) return;

  if (!sess.aulas?.length && sess.config?.nome) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'projeto.json'), 'utf-8'));
      if (p.aulas?.length) {
        sess.aulas = p.aulas;
        if (p.config) Object.assign(sess.config, p.config);
      }
    } catch { /* projeto.json ausente ou corrompido — caller verifica resultado */ }
  }

  if (!sess.aulas?.length && sess.config?.nome) {
    const reconstruidas = reconstruirAulasApartirDosArquivos(sess);
    if (reconstruidas.length) {
      logger.warn(`[restoreConteudoPorAula] projeto.json com "aulas" vazio para "${sess.config.nome}" — reconstruído a partir de ${reconstruidas.length} arquivo(s) aula*_conteudo.txt em disco.`);
      sess.aulas = reconstruidas;
      saveProject(sess);
    }
  }

  if (sess.aulas?.length) {
    sess.conteudoPorAula = sess.aulas.map((aula, i) => {
      const idx = String(i + 1).padStart(2, '0');
      return { ...aula, texto: readMemory(sess, `aula${idx}_conteudo`) };
    });
  }
}

/**
 * Serializa os campos não-textuais da sessão em projeto.json para recuperação futura.
 * @param {Object} sess
 * @param {?Object} [stageInfo=null] - Etapa concluída a registrar em `stages`.
 */
function saveProject(sess, stageInfo = null) {
  if (!sess.config?.nome) return;
  const scrDir = courseScrDir(sess);
  const projetoPath = path.join(scrDir, 'projeto.json');
  let projeto = {};
  try {
    projeto = JSON.parse(fs.readFileSync(projetoPath, 'utf-8'));
  } catch { /* arquivo novo ou corrompido */ }

  projeto.config = sess.config;
  projeto.bncc = sess.bncc || { ativo: false, publico: null, nivel: null, itens: [] };
  projeto.metodologia = sess.metodologia || '';
  // Só sobrescreve as aulas do disco quando a sessão realmente tem alguma: rotas sem
  // relação com o plano chamam saveProject antes da restauração lazy e apagariam a lista.
  if (sess.aulas?.length) projeto.aulas = sess.aulas;
  else projeto.aulas = projeto.aulas || [];
  projeto.inputs = sess.inputs || {};
  // Estado de completude do conteúdo por aula (completa | curta | incompleta);
  // ausente em projetos antigos = completa.
  if (sess.estadoAulas) projeto.estadoAulas = sess.estadoAulas;
  if (sess.previewAprovado) projeto.previewAprovado = sess.previewAprovado;
  if (sess.custoProjetoUsd != null) projeto.custoProjetoUsd = Number(sess.custoProjetoUsd.toFixed(6));
  projeto.ultimaModificacao = new Date().toISOString();
  if (!projeto.stages) projeto.stages = {};
  if (stageInfo?.baseName) {
    projeto.stages[stageInfo.baseName] = {
      fonte: stageInfo.fonte || 'ia',
      geradoEm: new Date().toISOString()
    };
  }
  // Escrita atômica: arquivo temporário + rename, para nunca deixar um
  // projeto.json parcial (ou com restos de uma versão mais longa anterior).
  const tmpPath = `${projetoPath}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(projeto, null, 2), 'utf-8');
    fs.renameSync(tmpPath, projetoPath);
    if (sess.uso) governanca.gravarUso(sess);
  } catch (err) {
    logger.error('[saveProject] Erro ao gravar projeto.json:', err.message);
    try { fs.unlinkSync(tmpPath); } catch { /* temporário já ausente */ }
  }
}

/**
 * Regra do projeto: toda etapa geradora persiste `.txt` + `.docx`.
 * Persiste o resultado de uma etapa em disco: um .txt em /scr (memória, lido pelas
 * próximas etapas) e um .docx na raiz (entregável formatado, igual ao da exportação).
 * @param {Object} sess
 * @param {string} baseName - Nome base dos arquivos (ex.: `plano_de_ensino`).
 * @param {string} label - Título do documento .docx.
 * @param {string} content - Texto em Markdown.
 * @param {Object[]} [sites=[]] - Fontes citadas (lista "Fontes Consultadas").
 * @param {('ia'|'usuario')} [fonte='ia'] - Origem do conteúdo.
 * @returns {Promise<void>}
 */
async function persistStage(sess, baseName, label, content, sites = [], fonte = 'ia') {
  try {
    const scrDir = courseScrDir(sess);
    const rootDir = courseRootDir(sess);
    fs.writeFileSync(path.join(scrDir, `${baseName}.txt`), content, 'utf-8');
    const doc = buildDocx(sess.config, label, content, sites);
    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(path.join(rootDir, `${baseName}.docx`), buffer);
    saveProject(sess, { baseName, fonte });
  } catch (err) {
    logger.error(`Erro ao persistir "${baseName}":`, err.message);
  }
}

// ── Downloads robustos e retomada do polling externo (change geracao-retomavel) ──

const DOWNLOAD_TIMEOUT_MS_PADRAO = 300_000; // 5 min no total
const MAX_DOWNLOAD_BYTES_PADRAO = 500 * 1024 * 1024; // 500 MB

/**
 * Baixa `url` para `destino` com timeout total, limite de tamanho e gravação em
 * disco por stream — sem carregar o arquivo inteiro na memória (APIs nativas do
 * Node). Escreve num arquivo temporário e só renomeia no sucesso; em qualquer
 * falha o temporário é removido.
 * @param {string} url
 * @param {string} destino - Caminho final do arquivo.
 * @param {Object} [opcoes]
 * @param {string} [opcoes.rotulo='o arquivo'] - Nome usado nas mensagens de erro.
 * @param {number} [opcoes.timeoutMs]
 * @param {number} [opcoes.maxBytes]
 * @returns {Promise<void>}
 */
async function baixarParaArquivo(url, destino, { rotulo = 'o arquivo', timeoutMs, maxBytes } = {}) {
  const limiteTempo = timeoutMs ?? (Number(process.env.DOWNLOAD_TIMEOUT_MS) || DOWNLOAD_TIMEOUT_MS_PADRAO);
  const limiteBytes = maxBytes ?? (Number(process.env.MAX_DOWNLOAD_BYTES) || MAX_DOWNLOAD_BYTES_PADRAO);
  const tmp = `${destino}.baixando`;
  fs.rmSync(tmp, { force: true });
  const signal = makeAbortSignal(limiteTempo);
  try {
    const resp = await fetchObs(url, { signal });
    if (!resp.ok) throw new Error(`Falha ao baixar ${rotulo} (status ${resp.status}).`);
    const declarado = Number(resp.headers?.get?.('content-length'));
    if (declarado > limiteBytes) {
      throw new Error(`${rotulo} excede o limite de tamanho (${Math.round(limiteBytes / 1024 / 1024)} MB).`);
    }
    if (resp.body && typeof resp.body.getReader === 'function') {
      let recebidos = 0;
      const limitador = new Transform({
        transform(chunk, _enc, cb) {
          recebidos += chunk.length;
          if (recebidos > limiteBytes) return cb(new Error(`${rotulo} excede o limite de tamanho (${Math.round(limiteBytes / 1024 / 1024)} MB).`));
          cb(null, chunk);
        }
      });
      await pipeline(Readable.fromWeb(resp.body), limitador, fs.createWriteStream(tmp), { signal });
    } else {
      // Resposta sem stream (ex.: doubles de teste): cai no buffer, ainda com o limite.
      const buffer = Buffer.from(await resp.arrayBuffer());
      if (buffer.length > limiteBytes) throw new Error(`${rotulo} excede o limite de tamanho (${Math.round(limiteBytes / 1024 / 1024)} MB).`);
      fs.writeFileSync(tmp, buffer);
    }
    fs.renameSync(tmp, destino);
    return destino;
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || /aborted|timeout/i.test(err?.code || '')) {
      throw new Error(`Tempo limite excedido ao baixar ${rotulo} (${Math.round(limiteTempo / 1000)} s).`);
    }
    throw err;
  }
}

// ── SSE helper ──────────────────────────────────────────────────────────────
/**
 * Configura a resposta como stream SSE (`text/event-stream`, sem cache nem buffering,
 * keep-alive no socket).
 * @param {express.Response} res
 */
function sseHeaders(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  if (res.socket) {
    res.socket.setKeepAlive(true, 10_000);
    res.socket.setNoDelay(true);
  }
}

/**
 * Mantém viva uma resposta SSE de longa duração escrevendo um comentário SSE
 * (`: ping`) em intervalo fixo. Sem isso, uma geração longa que fique minutos sem
 * emitir evento pode ser cortada por inatividade — o TCP keep-alive de `sseHeaders`
 * é camada 4 e não resolve. O comentário é ignorado pelo `EventSource`, portanto não
 * chega ao `onmessage` do cliente nem altera o contrato de eventos.
 *
 * Fica fora de `sseHeaders` de propósito: rotas SSE curtas não precisam do ciclo.
 * Chame a função devolvida no `finally` da rota, junto de `res.end()`.
 * @param {express.Response} res
 * @param {number} [ms] - Intervalo entre pings; padrão `SSE_HEARTBEAT_MS` ou 15000.
 * @returns {function(): void} Função que encerra o ciclo (idempotente).
 * @example
 * const pararPing = heartbeatSSE(res);
 * try { ... } finally { pararPing(); res.end(); }
 */
function heartbeatSSE(res, ms = Number(process.env.SSE_HEARTBEAT_MS) || 15_000) {
  const timer = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, ms);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

/**
 * Envia um evento SSE (`data: {json}`). Eventos `done` são enriquecidos com tokens,
 * custo e link do trace.
 * @param {express.Response} res
 * @param {{type: string}} obj - Evento (`progress`, `site`, `token`, `warning`, `done` ou `error`; ver PROJECT.md §4, "SSE Events").
 */
function send(res, obj) {
  if (obj && obj.type === 'done') obj = enriquecerDone(obj);
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
  if (typeof res.flush === 'function') res.flush();
}

/**
 * Erro de pré-condição em rota SSE: EventSource não lê corpo de resposta
 * não-200, então a recusa precisa chegar como evento SSE.
 *
 * `extras` existe para a recusa que o frontend precisa distinguir das demais —
 * hoje só a de tema duplicado, que leva `status: 409`. `type` e `message` são
 * escritos DEPOIS da mescla: um `extras.message` acidental não apaga o motivo
 * da recusa, que é a única coisa que o usuário vê.
 * @param {express.Response} res
 * @param {string} message
 * @param {Object} [extras] - Campos adicionais do evento (ex.: `{ status: 409 }`).
 * @example
 * return sseError(res, 'Execute a consolidação antes de adicionar temas.');
 * @example
 * return sseError(res, `O tema "${t}" já existe.`, { status: 409, tema });
 */
function sseError(res, message, extras = {}) {
  sseHeaders(res);
  send(res, { ...extras, type: 'error', message });
  res.end();
}

/**
 * Mensagem única de sessão sem projeto. A sessão vive só em memória: reiniciar o
 * servidor a esvazia sem que a página perceba — o formulário continua preenchido
 * na tela, e as etapas passavam a gerar com `config` vazia.
 * @type {string}
 */
const MSG_SEM_PROJETO = 'Projeto não configurado nesta sessão — o servidor pode ter sido ' +
  'reiniciado e a sessão vive só em memória. Carregue o projeto (ou salve a Etapa 1) antes de gerar.';

/**
 * Há um curso configurado nesta sessão?
 * @param {Object} sess
 * @returns {boolean}
 * @example
 * if (!temProjeto(sess)) return; // nada a gerar
 */
function temProjeto(sess) {
  return !!String(sess?.config?.nome || '').trim() || !!String(sess?.config?.pastaProjeto || '').trim();
}

/**
 * Guarda das rotas SSE geradoras: sem projeto na sessão, emite `error` com
 * `semProjeto: true` (a interface usa a marca para avisar que a sessão caiu) e
 * encerra, sem chamar o modelo e sem gravar nada.
 *
 * Gerar com `config` vazia não falhava: o modelo inventava nome, duração e aulas,
 * e o resultado ia parar numa pasta genérica dentro da aplicação.
 * @param {Object} sess
 * @param {express.Response} res
 * @returns {boolean} `true` se a requisição foi barrada (o handler deve retornar).
 * @example
 * if (barrarSemProjeto(sess, res)) return;
 */
function barrarSemProjeto(sess, res) {
  if (temProjeto(sess)) return false;
  if (!res.headersSent) sseHeaders(res);
  send(res, { type: 'error', message: MSG_SEM_PROJETO, semProjeto: true });
  res.end();
  return true;
}

/**
 * Mesma guarda para rotas JSON: responde 400 com `semProjeto: true`.
 * @param {Object} sess
 * @param {express.Response} res
 * @returns {boolean} `true` se a requisição foi barrada.
 */
function barrarSemProjetoJson(sess, res) {
  if (temProjeto(sess)) return false;
  res.status(400).json({ error: MSG_SEM_PROJETO, semProjeto: true });
  return true;
}

/**
 * O servidor está rodando sob um supervisor que o reinicia a cada mudança de
 * arquivo (`node --watch`)?
 *
 * Medido neste projeto (Node 22, Windows): sob `node --watch` o processo filho
 * tem `process.execArgv === []` — **o argumento não é visível de dentro**. O que
 * o Node define é a variável de ambiente `WATCH_REPORT_DEPENDENCIES`, e é por
 * ela que dá para saber.
 *
 * Ausência significa "não dá para saber" e devolve `false`: a variável é
 * mecanismo INTERNO do Node, não API pública, e pode mudar de nome numa versão
 * futura. Com a ausência liberando, o pior caso de um Node futuro é voltar ao
 * comportamento de antes desta guarda — nunca uma recusa falsa que trave quem
 * não está sob watch nenhum.
 * @returns {boolean}
 * @example
 * if (sobSupervisorDeRecarga()) logger.warn('geração vai morrer no meio');
 */
function sobSupervisorDeRecarga() {
  return process.env.WATCH_REPORT_DEPENDENCIES != null;
}

/**
 * A escotilha que libera gerar mesmo sob supervisor de recarga.
 *
 * Guarda sem saída vira cela: quem souber o risco (projeto fora de pasta
 * sincronizada, curso curto) continua podendo gerar.
 * @returns {boolean}
 */
function geracaoSobWatchPermitida() {
  const v = String(process.env.PERMITIR_GERACAO_SOB_WATCH || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'sim';
}

/**
 * Guarda das rotas SSE geradoras contra a recarga automática, no mesmo molde de
 * {@link barrarSemProjeto}: barrada a requisição, emite `error` e encerra.
 *
 * Uma geração dura minutos e a sessão vive só em memória. Um toque em qualquer
 * módulo que o servidor carrega — inclusive um toque do OneDrive sincronizando
 * a pasta — mata o processo, derruba o SSE e perde o trabalho pago. No Windows
 * o filho morre sem sinal e sem evento `exit`: nada vai para `falhas.log` e a
 * queda parece um crash sem rastro.
 *
 * Em 09/12/2026 o servidor subiu 47 vezes num dia, sete delas em 65 segundos, e
 * um desses reinícios apagou a sessão de um curso cuja Etapa 4 acabara de
 * concluir com as 20 aulas. A regra já estava escrita no CLAUDE.md e mesmo
 * assim foi violada o dia inteiro: documentação não impede, guarda impede.
 *
 * Só as rotas GERADORAS. Ler config, listar projetos e servir a tela não perdem
 * nada num reinício, e barrar tudo tornaria `npm run dev:watch` inútil para
 * aquilo a que ele serve: desenvolver tela.
 *
 * **Vem antes de {@link barrarSemProjeto}**, e recusa mesmo com a sessão vazia.
 * Sob recarga automática a sessão vazia é EFEITO do processo que acabou de
 * morrer: anunciar a falta de projeto primeiro dá um diagnóstico verdadeiro e
 * inútil, porque recarregar o projeto só dura até o próximo toque de arquivo.
 * Em 09/12/2026 foi o que aconteceu: dois cliques no mesmo botão, com dois
 * reinícios entre eles, deram mensagens diferentes para a mesma causa.
 * @param {express.Response} res
 * @param {string} etapa - Nome legível da etapa, usado na mensagem de recusa.
 * @returns {boolean} `true` se a requisição foi barrada (o handler deve retornar).
 * @example
 * if (barrarSobWatch(res, 'plano de aula')) return;
 */
function barrarSobWatch(res, etapa) {
  if (!sobSupervisorDeRecarga() || geracaoSobWatchPermitida()) return false;
  logger.warn(`[watch] "${etapa}" recusada: servidor sob recarga automática (node --watch).`);
  if (!res.headersSent) sseHeaders(res);
  send(res, {
    type: 'error',
    message: `O servidor está rodando com recarga automática (\`node --watch\`, o \`npm run dev:watch\`), e por isso a etapa "${etapa}" não foi iniciada. ` +
      'Uma geração dura minutos e a sessão vive só na memória do servidor: qualquer toque em arquivo ' +
      '— até o do OneDrive sincronizando a pasta — reinicia o processo e mata a geração no meio, ' +
      'sem deixar rastro. Pare o servidor e suba com `npm run dev` (ou `npm start`), que não vigia ' +
      'arquivos.\n\n' +
      'Ao subir de novo a sessão começa vazia, porque ela também vive só em memória: o projeto ' +
      'vai precisar ser recarregado. Nada se perde em disco, e o aviso no topo da página faz ' +
      'isso em um clique.\n\n' +
      'Para assumir o risco mesmo assim, defina PERMITIR_GERACAO_SOB_WATCH=1.',
    sobWatch: true
  });
  res.end();
  return true;
}

/**
 * Guarda de exclusividade das rotas SSE geradoras: no máximo **uma** etapa em
 * curso por sessão. Barrada a requisição, emite `error` e encerra; liberada,
 * toma a trava para si antes de devolver o controle ao handler.
 *
 * Existe porque as etapas geradoras gravam na pasta do projeto com nomes fixos
 * (`plano_aula{NN}.txt`, `conteudo_aula{NN}.txt`, manifestos). Duas execuções
 * simultâneas da mesma sessão escrevem nos mesmos caminhos sem se enxergar: em
 * 09/12/2026 a Etapa 4 entregou um documento montado a partir de duas divisões
 * diferentes do curso, porque a segunda execução encontrou os arquivos da
 * primeira e os adotou como seus — sem pagar por eles, e portanto sem nenhum
 * sinal de custo denunciando a troca.
 *
 * A trava é **solta em `res.on('close')`**, não em `finally`: `close` dispara em
 * qualquer encerramento — conclusão, erro, desconexão, exceção que escapa para
 * `erroNaoTratado` —, enquanto um `finally` só cobre os caminhos de que o autor
 * se lembrou. Uma trava presa deixaria a etapa inutilizável até o reinício.
 *
 * Dono já desconectado **perde a posse**: a Etapa 5 refaz a mesma URL depois de
 * uma queda de conexão (ver `retomar-geracao-ui`), e recusar essa retomada por
 * causa de uma trava órfã transformaria uma queda recuperável em falha definitiva.
 * @param {Object} sess
 * @param {express.Response} res
 * @param {string} etapa - Nome legível da etapa, usado na mensagem de recusa.
 * @returns {boolean} `true` se a requisição foi barrada (o handler deve retornar).
 * @example
 * if (barrarEtapaEmCurso(sess, res, 'plano de aula')) return;
 */
function barrarEtapaEmCurso(sess, res, etapa) {
  const atual = sess.etapaEmCurso;
  if (atual && !atual.conexao.disconnected) {
    // Só o nome da etapa: nome de curso e pasta do projeto não entram no log.
    logger.warn(`[trava] "${etapa}" recusada: "${atual.etapa}" em curso nesta sessão.`);
    if (!res.headersSent) sseHeaders(res);
    send(res, {
      type: 'error',
      message: `A etapa "${atual.etapa}" já está em execução nesta sessão. Espere ela terminar antes de iniciar outra — duas gerações ao mesmo tempo gravam nos mesmos arquivos e corrompem o resultado.`,
      etapaEmCurso: atual.etapa
    });
    res.end();
    return true;
  }
  if (atual) logger.info(`[trava] "${etapa}" assume a trava de "${atual.etapa}", cuja conexão já caiu.`);
  const conexao = clientAbort(res);
  sess.etapaEmCurso = { etapa, conexao };
  // Só solta se ainda for a MESMA trava: sem esta checagem, o `close` tardio de
  // uma conexão que já perdeu a posse soltaria a trava do sucessor.
  res.on('close', () => {
    if (sess.etapaEmCurso?.conexao === conexao) sess.etapaEmCurso = null;
  });
  return false;
}

// ── Contador global de tokens utilizados (todas as etapas/sessões) ─────────
const tokenUsage = { prompt: 0, completion: 0, total: 0 };

/**
 * Nome estável do span de uma chamada externa: provedor + método + caminho sem
 * ids (ex.: "download.get.arquivo"). Hoje o único provedor é `download` — as
 * integrações de slides e vídeo saíram do produto.
 * @param {string} url
 * @param {Object} [init] - Opções do `fetch`.
 * @returns {string}
 */
function nomeSpanExterno(url, init) {
  const prov = 'download';
  let seg = 'raiz';
  try {
    const partes = new URL(url).pathname.split('/').filter(Boolean)
      .filter(p => !/^[0-9a-f-]{8,}$/i.test(p) && !/^[A-Za-z0-9_]{16,}$/.test(p));
    seg = prov === 'download' ? 'arquivo' : (partes.slice(0, 3).join('/') || 'raiz');
  } catch { /* URL inválida cai em "raiz" */ }
  return `${prov}.${String(init?.method || 'GET').toLowerCase()}.${seg}`;
}

/**
 * fetch de serviços externos que não são o modelo (hoje, downloads de
 * arquivo) com span de observabilidade (status e duração). Devolve
 * exatamente a resposta do fetch.
 * @param {string} url
 * @param {Object} [init]
 * @returns {Promise<Response>}
 */
async function fetchObs(url, init) {
  const inicio = Date.now();
  const nome = nomeSpanExterno(url, init);
  try {
    const resp = await fetch(url, init);
    observabilidade.registrarSpan({ nome, inicio, status: resp.status, erro: resp.status >= 500 ? `HTTP ${resp.status}` : null });
    return resp;
  } catch (err) {
    observabilidade.registrarSpan({ nome, inicio, erro: err.message || String(err) });
    throw err;
  }
}

/**
 * Fecha o `done` SSE com os números reais da etapa: tokens, custo (USD) e, com
 * o Langfuse ligado, o link do trace. Só quando houve chamadas ao LLM.
 * @param {Object} obj - Evento `done`.
 * @returns {Object}
 */
function enriquecerDone(obj) {
  const ctx = observabilidade.contexto();
  if (!ctx || !ctx.geracoes) return obj;
  const traceUrl = observabilidade.urlTrace(ctx.traceId);
  return {
    ...obj,
    traceId: ctx.traceId,
    tokens: ctx.tokens.total,
    custoUsd: ctx.custoDesconhecido && !ctx.custoUsd ? null : Number(ctx.custoUsd.toFixed(6)),
    ...(traceUrl ? { traceUrl } : {})
  };
}

/** Teto de entradas guardadas no log de geração: diagnóstico, não arquivo permanente. */
const MAX_ENTRADAS_GERACAO_LOG = 2000;

/**
 * Tamanho a partir do qual a poda do log de geração é disparada. Podá-lo é relê-lo
 * e reescrevê-lo — exatamente o que o formato de acréscimo existe para evitar —,
 * então o preço é pago de longe em longe, nunca por chamada.
 */
const PODA_GERACAO_LOG_BYTES = 1024 * 1024;

/**
 * Caminho do log de geração no formato de acréscimo (uma entrada por linha).
 * @param {Object} sess - Sessão com projeto identificável.
 * @returns {string} Caminho de `scr/geracao_log.jsonl`.
 * @example caminhoGeracaoLog(sess) // => '.../scr/geracao_log.jsonl'
 */
function caminhoGeracaoLog(sess) {
  return path.join(courseScrDir(sess), 'geracao_log.jsonl');
}

/**
 * Descarta as entradas mais antigas do log de geração até o teto.
 *
 * Só é chamada quando o arquivo passa de {@link PODA_GERACAO_LOG_BYTES}: é a única
 * operação cara que resta, e por isso não entra no caminho de cada chamada.
 * @param {string} arquivo - Caminho do `.jsonl`.
 * @returns {void}
 * @example podarGeracaoLog('.../geracao_log.jsonl')
 */
function podarGeracaoLog(arquivo) {
  const linhas = fs.readFileSync(arquivo, 'utf-8').split('\n').filter(l => l.trim());
  if (linhas.length <= MAX_ENTRADAS_GERACAO_LOG) return;
  const mantidas = linhas.slice(-MAX_ENTRADAS_GERACAO_LOG);
  fs.writeFileSync(arquivo, mantidas.join('\n') + '\n', 'utf-8');
}

/**
 * Acrescenta uma entrada ao log de geração — uma linha por chamada ao LLM, com o
 * traceId para cruzar o registro local com o painel do Langfuse. Só com projeto
 * identificável, e nunca interrompe a geração.
 *
 * Grava por acréscimo (JSON Lines), e não reescrevendo um array: array JSON só é
 * válido fechado, então somar uma linha custava o tamanho do todo. Com o teto de
 * entradas isso não sumia, apenas saturava — medido em 09/12/2026, 1968 entradas,
 * 665 KB, 23 ms de parse e serialização por chamada, numa pasta que costuma estar
 * sincronizada. O custo agora é o tamanho da entrada.
 * @param {Object} sess - Sessão com projeto identificável.
 * @param {Object} entrada - Campos da entrada (traceId, etapa, tokens, custo...).
 * @returns {void}
 * @example anexarGeracaoLog(sess, { traceId: 'abc', etapa: 'conteudo' })
 */
function anexarGeracaoLog(sess, entrada) {
  if (!sess || !(sess.config?.nome || sess.config?.pastaProjeto)) return;
  try {
    const arquivo = caminhoGeracaoLog(sess);
    const linha = JSON.stringify({ ...entrada, em: new Date().toISOString() });
    fs.appendFileSync(arquivo, linha + '\n', 'utf-8');
    let tamanho = 0;
    try { tamanho = fs.statSync(arquivo).size; } catch { /* recém-criado */ }
    if (tamanho > PODA_GERACAO_LOG_BYTES) podarGeracaoLog(arquivo);
  } catch (err) {
    logger.warn('[geracao_log] não foi possível gravar o log de geração:', err.message);
  }
}

/**
 * Lê o log de geração de uma pasta `scr`, aceitando os dois formatos.
 *
 * O `.jsonl` é o formato de acréscimo; o `.json` é o array anterior, que segue em
 * disco nos projetos dos usuários e na linha de base versionada. Nada é convertido
 * por conta própria: converter ao subir mexeria sem pedir no arquivo do usuário, e
 * uma conversão interrompida deixaria o histórico truncado.
 *
 * Linha ilegível é ignorada: num arquivo de acréscimo, uma escrita interrompida
 * corrompe a última linha, não o arquivo.
 * @param {string} scrDir - Pasta `scr` do projeto.
 * @returns {Array<Object>} Entradas na ordem em que foram gravadas.
 * @example lerGeracaoLog('.../scr') // => [{ traceId: 'abc', ... }]
 */
function lerGeracaoLog(scrDir) {
  const jsonl = path.join(scrDir, 'geracao_log.jsonl');
  if (fs.existsSync(jsonl)) {
    const entradas = [];
    for (const linha of fs.readFileSync(jsonl, 'utf-8').split('\n')) {
      if (!linha.trim()) continue;
      try { entradas.push(JSON.parse(linha)); } catch { /* linha truncada */ }
    }
    return entradas;
  }
  try {
    const dados = JSON.parse(fs.readFileSync(path.join(scrDir, 'geracao_log.json'), 'utf-8'));
    return Array.isArray(dados) ? dados : [];
  } catch { return []; }
}

/**
 * Uma linha por chamada ao LLM, com o traceId para cruzar com o painel do Langfuse.
 * @param {Object} ctx - Contexto de observabilidade.
 * @param {Object} resumo - Resumo da generation.
 */
function registrarGeracaoLog(ctx, resumo) {
  if (ctx?.sess && typeof resumo.custoUsd === 'number') {
    ctx.sess.custoProjetoUsd = (ctx.sess.custoProjetoUsd || 0) + resumo.custoUsd;
    persistirCustoProjeto(ctx.sess);
  }
  anexarGeracaoLog(ctx?.sess, {
    traceId: resumo.traceId,
    etapa: ctx?.etapa,
    ...ctx?.meta,
    modelo: resumo.modelo,
    tokens: resumo.usage ? {
      entrada: resumo.usage.prompt_tokens || 0, saida: resumo.usage.completion_tokens || 0, total: resumo.usage.total_tokens || 0,
      entradaEmCache: tokensEmCache(resumo.usage)
    } : null,
    finishReason: resumo.finishReason || null,
    custoUsd: resumo.custoUsd,
    latenciaMs: resumo.latenciaMs,
    erro: resumo.erro
  });
}

/**
 * Custo acumulado do projeto em projeto.json (só o campo, sem regravar o resto).
 * @param {Object} sess
 */
function persistirCustoProjeto(sess) {
  if (!sess?.config?.nome) return;
  try {
    const arquivo = path.join(courseScrDir(sess), 'projeto.json');
    const projeto = JSON.parse(fs.readFileSync(arquivo, 'utf-8'));
    projeto.custoProjetoUsd = Number((sess.custoProjetoUsd || 0).toFixed(6));
    const tmp = `${arquivo}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(projeto, null, 2), 'utf-8');
    fs.renameSync(tmp, arquivo);
  } catch {
    // Sem projeto.json ainda: o custo vai junto no próximo saveProject. Mas o
    // temporário leva o PID no nome e nunca seria reaproveitado — sem isto ele
    // ficaria na pasta do curso para sempre.
    try { fs.unlinkSync(tmp); } catch { /* temporário ausente */ }
  }
}

/**
 * Resumo por aula: finish_reason, tokens de saída e palavras — para acompanhar
 * truncamento e tamanho dos cursos ao longo do tempo.
 * @param {Object} sess
 * @param {Object} resumo
 */
function registrarGeracaoAula(sess, resumo) {
  const ctx = observabilidade.contexto();
  anexarGeracaoLog(sess, { tipo: 'aula', traceId: ctx?.traceId, etapa: 'conteudo', ...resumo });
  logger.info('aula gerada', { aula: resumo.aula, estado: resumo.estado, palavras: resumo.palavras, finishReason: resumo.finishReason });
}

/**
 * Soma o usage de uma chamada ao contador global e ao histórico do projeto
 * (`scr/token_usage.json`), quando há projeto identificável.
 * @param {?{prompt_tokens: number, completion_tokens: number, total_tokens: number}} usage
 * @param {Object} [sess]
 */
function addUsage(usage, sess) {
  if (!usage) return;
  tokenUsage.prompt += usage.prompt_tokens || 0;
  tokenUsage.completion += usage.completion_tokens || 0;
  tokenUsage.total += usage.total_tokens || 0;
  // Histórico persistido por projeto — só quando há projeto identificável
  // (evita criar pasta "curso" antes da configuração da Etapa 1).
  if (sess?.config?.nome || sess?.config?.pastaProjeto) persistTokenUsage(sess, usage);
}

// ── Histórico de uso de tokens por projeto (scr/token_usage.json) ───────────
// Acumula o total e a quebra por dia; leitura tolerante a arquivo ausente ou
// corrompido (recomeça zerado sem interromper a geração).
/**
 * Soma um usage ao histórico de tokens (total e por dia).
 * @param {Object} atual - Histórico atual (`{ total, porDia }`).
 * @param {Object} usage
 * @param {string} dia - `AAAA-MM-DD`.
 * @returns {Object} Novo histórico.
 */
function acumulaTokenUsage(atual, usage, dia) {
  const zero = () => ({ prompt: 0, completion: 0, total: 0 });
  const d = (atual && typeof atual === 'object' && !Array.isArray(atual)) ? atual : {};
  d.total = d.total || zero();
  d.porDia = d.porDia || {};
  d.porDia[dia] = d.porDia[dia] || zero();
  const somas = [['prompt', usage.prompt_tokens], ['completion', usage.completion_tokens], ['total', usage.total_tokens]];
  for (const [k, v] of somas) {
    d.total[k] = (d.total[k] || 0) + (v || 0);
    d.porDia[dia][k] = (d.porDia[dia][k] || 0) + (v || 0);
  }
  d.atualizadoEm = new Date().toISOString();
  return d;
}

/**
 * Lê `scr/token_usage.json` (zerado se ausente ou corrompido).
 * @param {Object} sess
 * @returns {Object}
 */
function readTokenUsage(sess) {
  try {
    return JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'token_usage.json'), 'utf-8'));
  } catch {
    return null;
  }
}

/**
 * Acumula e grava o uso de tokens do projeto.
 * @param {Object} sess
 * @param {Object} usage
 */
function persistTokenUsage(sess, usage) {
  try {
    const dia = new Date().toISOString().slice(0, 10);
    const dados = acumulaTokenUsage(readTokenUsage(sess), usage, dia);
    fs.writeFileSync(path.join(courseScrDir(sess), 'token_usage.json'), JSON.stringify(dados, null, 2), 'utf-8');
  } catch (e) {
    logger.error('Erro ao persistir token_usage.json:', e.message);
  }
}

// ── Histórico de scores por ciclo de melhorias (scr/score_historico.json) ──
// Alimenta o aviso de convergência (early stopping) no upload da próxima
// revisão anotada. Tolerante a arquivo ausente/corrompido (nunca bloqueia o
// ciclo de melhorias).
/**
 * Lê `scr/score_historico.json` (lista vazia se ausente ou corrompido).
 * @param {Object} sess
 * @returns {Object[]}
 */
function readScoreHistorico(sess) {
  try {
    const dados = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'score_historico.json'), 'utf-8'));
    return Array.isArray(dados?.ciclos) ? dados : { ciclos: [] };
  } catch {
    return { ciclos: [] };
  }
}

/**
 * Acrescenta o registro de um ciclo de melhorias ao histórico de scores.
 * @param {Object} sess
 * @param {Object} registroCiclo
 */
function persistScoreHistorico(sess, registroCiclo) {
  try {
    const dados = readScoreHistorico(sess);
    dados.ciclos.push(registroCiclo);
    fs.writeFileSync(path.join(courseScrDir(sess), 'score_historico.json'), JSON.stringify(dados, null, 2), 'utf-8');
  } catch (e) {
    logger.error('Erro ao persistir score_historico.json:', e.message);
  }
}

// ── GET /api/bncc ───────────────────────────────────────────────────────────
app.get('/api/bncc', (req, res) => {
  const { nivel, tipo } = req.query;
  if (tipo === 'competencias') {
    return res.json({ itens: bnccData.competenciasGerais });
  }
  const nivelMap = { ef1: 'ef1', ef2: 'ef2', em: 'em' };
  const key = nivelMap[nivel];
  if (!key) {
    return res.status(400).json({ error: 'Parâmetro inválido. Use nivel=ef1|ef2|em ou tipo=competencias.' });
  }
  res.json({ itens: bnccData.habilidades[key] });
});

// ── POST /api/bncc/selecionar ────────────────────────────────────────────────
app.post('/api/bncc/selecionar', (req, res) => {
  const sess = getSession(req, res);
  const { publico, nivel, itens } = req.body;
  if (!itens || !itens.length) {
    return res.status(400).json({ error: 'Selecione ao menos um item antes de continuar.' });
  }
  sess.bncc = { ativo: true, publico: publico || 'adulto', nivel: nivel || 'competencias', itens };
  res.json({ ok: true });
});

// ── POST /api/bncc/pular ─────────────────────────────────────────────────────
app.post('/api/bncc/pular', (req, res) => {
  const sess = getSession(req, res);
  sess.bncc = { ativo: false, publico: null, nivel: null, itens: [] };
  res.json({ ok: true });
});

// ── GET /api/metodologia ─────────────────────────────────────────────────────
app.get('/api/metodologia', async (req, res) => {
  const sess = getSession(req, res);
  // Gera (duas chamadas ao modelo) mas nao tem trava de exclusividade: a guarda
  // entra pelo barrarSemProjeto para que a rota nao fique de fora do conjunto.
  if (barrarSobWatch(res, 'metodologia')) return;
  if (barrarSemProjeto(sess, res)) return;
  const client = clientAbort(res);
  const { nome, publico, carga, duracao, nivel, proporcaoTeoricoPratico, modalidade, objetivos, preRequisitos } = sess.config;
  try {
    const skill = skills.metodologiaSkill({ nome, publico, carga, duracao, nivel, proporcaoTeoricoPratico, modalidade, objetivos, preRequisitos, bnccContext: buildPedagogicalContext(sess) });
    const completion = await chamarOpenAI('chat', {
      model: skill.model,
      messages: [
        { role: 'system', content: skill.system },
        { role: 'user', content: skill.user }
      ]
    }, { signal: client.signal }, { nome: 'metodologia.gerar' });
    addUsage(completion.usage, sess);
    sess.metodologia = completion.choices[0]?.message?.content?.trim() || '';
    res.json({ ok: true, metodologia: getMetodologia(sess) });
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a geração da metodologia — interrompendo /api/metodologia');
      return;
    }
    logger.error('Erro ao gerar metodologia:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/metodologia/confirmar — torna a metodologia definitiva ───────
// Ponto de confirmação explícito: gera a ementa pendente (se houver) usando a
// metodologia final (gerada por IA ou reimportada editada) e persiste a
// metodologia em disco, seguindo o mesmo padrão das demais etapas.
app.post('/api/metodologia/confirmar', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSemProjetoJson(sess, res)) return;
  if (!sess.metodologia) return res.status(400).json({ error: 'Gere a metodologia antes de confirmar.' });

  try {
    if (sess._precisaGerarEmenta) {
      const { nome, publico, carga, duracao, nivel, objetivos, modalidade } = sess.config;
      const skill = skills.ementaSkill({
        nome, publico, carga, duracao, nivel, objetivos, modalidade,
        proporcaoTeoricoPratico: sess.config.proporcaoTeoricoPratico,
        metodologia: getMetodologia(sess),
        preRequisitos: sess.config.preRequisitos,
        bnccContext: buildPedagogicalContext(sess)
      });
      const completion = await chamarOpenAI('chat', {
        model: skill.model,
        messages: [
          { role: 'system', content: skill.system },
          { role: 'user', content: skill.user }
        ]
      }, { signal: clientAbort(res).signal }, { nome: 'ementa.gerar' });
      addUsage(completion.usage, sess);
      sess.ementa = completion.choices[0]?.message?.content?.trim() || '';
      sess._precisaGerarEmenta = false;
    }

    if (sess.ementa) await persistStage(sess, 'ementa', 'Ementa do Curso', sess.ementa);
    await persistStage(sess, 'metodologia', 'Metodologia Pedagógica', sess.metodologia);

    res.json({ ok: true, ementa: sess.ementa });
  } catch (err) {
    logger.error('Erro ao confirmar metodologia:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/qualidade (SSE) ─────────────────────────────────────────────────
app.get('/api/qualidade', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'relatório de qualidade')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'relatório de qualidade')) return;
  if (!sess.conteudo && !sess.conteudoPorAula?.length) {
    return sseError(res, 'Conclua ao menos a Etapa 5 antes de gerar o relatório de qualidade.');
  }
  sseHeaders(res);
  const client = clientAbort(res);
  send(res, { type: 'progress', message: 'Iniciando análise pedagógica...' });

  try {
    // Conteúdo integral das aulas + notas por aula e documentos de referência completos:
    // chamada única quando cabe; senão análise por módulo (etapa 1) e síntese final (etapa 2).
    const { skill } = await montarContextoQualidade({ res, sess, client });
    if (client.disconnected) return;
    send(res, { type: 'progress', message: 'Analisando coerência pedagógica...' });
    const stream = await chamarOpenAI('chat', {
      model: skill.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: skill.system },
        { role: 'user', content: skill.user }
      ]
    }, { signal: client.signal }, { nome: 'qualidade.avaliar' });

    let fullText = '';
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) {
        fullText += text;
        send(res, { type: 'token', text });
      }
      if (chunk.usage) addUsage(chunk.usage, sess);
    }
    if (client.disconnected) return;

    sess.relatorioQualidade = fullText;
    await persistStage(sess, 'relatorio_qualidade', 'Relatório Técnico-Pedagógico', fullText);
    send(res, { type: 'progress', message: 'Relatório concluído' });
    send(res, { type: 'done', fullText });
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a geração do relatório de qualidade — interrompendo /api/qualidade');
      return;
    }
    logger.error(err);
    send(res, { type: 'error', message: err.message || 'Erro ao gerar relatório de qualidade' });
  } finally {
    res.end();
  }
});

// ── GET /api/ppc (SSE) ───────────────────────────────────────────────────────
app.get('/api/ppc', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'exportação do PPC')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'exportação do PPC')) return;
  if (!sess.conteudo) {
    return sseError(res, 'Conclua a Etapa 5 antes de gerar o PPC.');
  }
  sseHeaders(res);
  const client = clientAbort(res);
  send(res, { type: 'progress', message: 'Gerando PPC — Perfil do Egresso...' });

  const pedagCtx = buildPedagogicalContext(sess);

  try {
    const perfilEgressoSkill = skills.perfilEgressoSkill({ config: sess.config, ementa: sess.ementa, planoEnsino: sess.planoEnsino });
    const perfilEgressoResp = await chamarOpenAI('chat', { model: perfilEgressoSkill.model, messages: [{ role: 'system', content: perfilEgressoSkill.system }, { role: 'user', content: perfilEgressoSkill.user }] }, { signal: client.signal }, { nome: 'ppc.perfil-egresso' });
    addUsage(perfilEgressoResp.usage, sess);
    const perfilEgresso = perfilEgressoResp.choices[0]?.message?.content?.trim() || '';
    if (client.disconnected) return;
    send(res, { type: 'progress', message: 'Gerando PPC — Competências e Habilidades...' });

    const competenciasSkill = skills.competenciasSkill({ config: sess.config, ementa: sess.ementa, planoEnsino: sess.planoEnsino, bncc: sess.bncc });
    const competenciasResp = await chamarOpenAI('chat', { model: competenciasSkill.model, messages: [{ role: 'system', content: competenciasSkill.system }, { role: 'user', content: competenciasSkill.user }] }, { signal: client.signal }, { nome: 'ppc.competencias' });
    addUsage(competenciasResp.usage, sess);
    const competencias = competenciasResp.choices[0]?.message?.content?.trim() || '';
    if (client.disconnected) return;
    send(res, { type: 'progress', message: 'Gerando PPC — Perfil Docente...' });

    const perfilDocenteSkill = skills.perfilDocenteSkill({ config: sess.config, ementa: sess.ementa });
    const perfilDocenteResp = await chamarOpenAI('chat', { model: perfilDocenteSkill.model, messages: [{ role: 'system', content: perfilDocenteSkill.system }, { role: 'user', content: perfilDocenteSkill.user }] }, { signal: client.signal }, { nome: 'ppc.perfil-docente' });
    addUsage(perfilDocenteResp.usage, sess);
    const perfilDocente = perfilDocenteResp.choices[0]?.message?.content?.trim() || '';
    if (client.disconnected) return;
    send(res, { type: 'progress', message: 'Gerando PPC — Infraestrutura...' });

    const conteudoInfra = await conteudoParaInfraestrutura({ res, sess, client });
    if (client.disconnected) return;
    const infraestruturaSkill = skills.infraestruturaSkill({ config: sess.config, conteudo: conteudoInfra });
    const infraestruturaResp = await chamarOpenAI('chat', { model: infraestruturaSkill.model, messages: [{ role: 'system', content: infraestruturaSkill.system }, { role: 'user', content: infraestruturaSkill.user }] }, { signal: client.signal }, { nome: 'ppc.infraestrutura' });
    addUsage(infraestruturaResp.usage, sess);
    const infraestrutura = infraestruturaResp.choices[0]?.message?.content?.trim() || '';
    if (client.disconnected) return;
    send(res, { type: 'progress', message: 'Montando documento PPC...' });

    const assemblySkill = skills.ppcAssemblySkill({
      config: sess.config, ementa: sess.ementa,
      pesquisa: blocoPesquisaGeral(sess) ? '' : (sess.pesquisa || ''), pesquisaBloco: blocoPesquisaGeral(sess),
      planoEnsino: sess.planoEnsino, planoAula: sess.planoAula,
      metodologia: getMetodologia(sess), bncc: sess.bncc,
      perfilEgresso, competencias, perfilDocente, infraestrutura
    });

    const stream = await chamarOpenAI('chat', {
      model: assemblySkill.model, stream: true, stream_options: { include_usage: true },
      messages: [{ role: 'system', content: assemblySkill.system }, { role: 'user', content: assemblySkill.user }]
    }, { signal: client.signal }, { nome: 'ppc.documento' });

    let fullText = '';
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) { fullText += text; send(res, { type: 'token', text }); }
      if (chunk.usage) addUsage(chunk.usage, sess);
    }
    if (client.disconnected) return;

    await persistStage(sess, 'ppc_completo', 'Projeto Pedagógico de Curso', fullText);
    send(res, { type: 'progress', message: 'PPC concluído' });
    send(res, { type: 'done', fullText });
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a geração do PPC — interrompendo /api/ppc');
      return;
    }
    logger.error(err);
    send(res, { type: 'error', message: err.message || 'Erro ao gerar PPC' });
  } finally {
    res.end();
  }
});

/**
 * A pasta tem um `scr/` sem nada dentro?
 * @param {string} pasta - Raiz do projeto.
 * @returns {boolean} `false` também quando `scr/` não existe ou não é legível.
 */
function scrVazio(pasta) {
  try { return fs.readdirSync(path.join(pasta, 'scr')).length === 0; } catch { return false; }
}

/**
 * Pasta de projeto aceita: inexistente, vazia, já projeto (scr/projeto.json) ou
 * dentro de saídas/ (legado). Um `scr/` vazio não conta como conteúdo (foi o
 * próprio sistema que o criou). Qualquer outra pasta com conteúdo é recusada.
 * @param {string} dir - Pasta escolhida pelo usuário.
 * @param {Object} [opcoes]
 * @param {string} [opcoes.anterior=''] - Pasta atual do projeto (troca permitida para ela mesma).
 * @returns {Object} Resultado da validação (`ok` e, se recusada, o motivo).
 */
function validarPastaProjeto(dir, { anterior = '' } = {}) {
  const pasta = path.resolve(dir);
  if (anterior && pasta === path.resolve(anterior)) return { ok: true, pasta };
  if (!fs.existsSync(pasta)) return { ok: true, pasta };
  let st;
  try { st = fs.statSync(pasta); } catch { return { ok: false, pasta, erro: `Pasta não acessível: ${pasta}` }; }
  if (!st.isDirectory()) return { ok: false, pasta, erro: `O caminho não é uma pasta: ${pasta}` };
  if (fs.existsSync(path.join(pasta, 'scr', 'projeto.json'))) return { ok: true, pasta };
  // projeto.json corrompido é preservado como .bak (ver carregar-projeto): ainda é um projeto.
  try {
    if (fs.readdirSync(path.join(pasta, 'scr')).some(f => /^projeto\.json\.corrompido-.*\.bak$/.test(f))) return { ok: true, pasta };
  } catch { /* sem scr/ */ }
  if (pasta === SAIDAS_ROOT || pasta.startsWith(SAIDAS_ROOT + path.sep)) return { ok: true, pasta };
  // Um `scr/` VAZIO não conta como conteúdo: quem o criou foi o próprio sistema,
  // ao abrir a pasta. Sem este desconto, a pasta que o sistema sujou era recusada
  // por ele mesmo ("não está vazia"), e só restava apagar o `scr/` à mão.
  // `scr/` COM arquivos continua recusado: pasta com conteúdo desconhecido e sem
  // `projeto.json` exige decisão de quem usa, não adivinhação nossa.
  const restantes = fs.readdirSync(pasta).filter(f => !(f === 'scr' && scrVazio(pasta)));
  if (restantes.length === 0) return { ok: true, pasta };
  return {
    ok: false, pasta,
    erro: 'A pasta não está vazia e não é um projeto existente (falta scr/projeto.json). Escolha uma pasta vazia ou a pasta de um projeto.'
  };
}

// ── GET /api/escolher-pasta — abre o seletor nativo de pasta do Windows ─────
app.get('/api/escolher-pasta', async (req, res) => {
  // O seletor abre uma janela na máquina do servidor: só faz sentido local.
  if (!ehLoopbackIp(req.socket?.remoteAddress)) {
    return res.status(403).json({ error: 'O seletor de pasta só está disponível na máquina do servidor.' });
  }
  try {
    const pasta = await escolherPastaWindows(lerUltimaPasta());
    if (pasta) gravarUltimaPasta(pasta);
    res.json({ pasta });
  } catch (err) {
    logger.error('[escolher-pasta] Erro ao abrir seletor nativo:', err.message);
    res.status(500).json({ error: 'Não foi possível abrir o seletor de pasta. Digite o caminho manualmente.' });
  }
});

/**
 * Campos de `sess.config` gravados por outra rota que não `POST /api/config`.
 *
 * Hoje são os três da Etapa 5, todos de `POST /api/orientacoes`. A Etapa 1 não
 * os exibe nem os envia, então uma re-submissão dela os apagaria junto com o
 * objeto inteiro. Esta lista é o ponto único que precisa crescer quando uma
 * rota nova passar a gravar em `sess.config`.
 * @type {string[]}
 */
const CAMPOS_DE_OUTRAS_ROTAS = ['orientacoes', 'exemplosEscopo', 'exemplosQtd'];

// ── POST /api/config ────────────────────────────────────────────────────────
app.post('/api/config', async (req, res) => {
  const sess = getSession(req, res);
  const { nome, publico, carga, duracao, nivel, objetivos, modalidade, preRequisitos, proporcaoTeoricoPratico, pastaProjeto } = req.body;
  const pastaProjetoAnterior = (sess.config.pastaProjeto || '').trim();
  if (!modalidade) return res.status(400).json({ error: 'O campo modalidade é obrigatório.' });
  if (!proporcaoTeoricoPratico) return res.status(400).json({ error: 'O campo proporção teórico/prático é obrigatório.' });
  if (!pastaProjeto?.trim()) return res.status(400).json({ error: 'O campo pasta do projeto é obrigatório.' });

  // Carga e duração decidem o número de aulas do curso inteiro
  // (`Math.max(1, Math.round(carga * 60 / duracao))`). Sem esta validação,
  // `carga` vazia virava `Number('') === 0` e o curso inteiro colapsava em UMA
  // aula, sem erro nenhum: o `max(1, ...)` escondia o dado faltando. Texto não
  // numérico produzia `NaN`, e `duracao` zero, `Infinity`. Os limites são os
  // mesmos que o formulário já declara em `public/index.html`.
  const faixas = [
    { valor: carga, campo: 'carga horária total', unidade: 'horas', min: 1, max: 999 },
    { valor: duracao, campo: 'duração por aula', unidade: 'minutos', min: 15, max: 480 }
  ];
  for (const f of faixas) {
    const num = Number(String(f.valor ?? '').trim());
    if (!String(f.valor ?? '').trim() || !Number.isFinite(num)) {
      return res.status(400).json({ error: `Informe a ${f.campo} em ${f.unidade} (número entre ${f.min} e ${f.max}).` });
    }
    if (num < f.min || num > f.max) {
      return res.status(400).json({ error: `A ${f.campo} deve ficar entre ${f.min} e ${f.max} ${f.unidade} (recebido: ${num}).` });
    }
  }

  {
    const pasta = path.resolve(pastaProjeto.trim());
    if (pastaProjeto.includes('..')) return res.status(400).json({ error: 'Caminho inválido: não pode conter "..".' });
    if (pasta === path.resolve(__dirname) || pasta.startsWith(path.resolve(__dirname) + path.sep)) {
      return res.status(400).json({ error: 'Caminho inválido: não pode apontar para o diretório da aplicação.' });
    }
    const v = validarPastaProjeto(pasta, { anterior: pastaProjetoAnterior });
    if (!v.ok) return res.status(400).json({ error: v.erro });
    logger.info(`[config] pasta do projeto aceita: ${pasta}`);
    try {
      fs.mkdirSync(pasta, { recursive: true });
      fs.accessSync(pasta, fs.constants.W_OK);
    } catch {
      return res.status(400).json({ error: `Pasta não acessível ou sem permissão de escrita: ${pasta}` });
    }
  }

  // Campos de conteúdo pedagógico que determinam se a ementa deve ser regerada.
  const camposConteudo = ['nome', 'publico', 'carga', 'duracao', 'nivel', 'objetivos'];
  const conteudoMudou = camposConteudo.some(k => (req.body[k] || '') !== (sess.config[k] || ''));

  // `sess.config = req.body` substituía o objeto inteiro, e o payload da Etapa 1
  // não carrega os campos que a Etapa 5 grava por `POST /api/orientacoes`.
  // Resultado: voltar à Etapa 1 para corrigir um campo apagava, em silêncio, as
  // orientações ao instrutor e a escolha de exemplos. Preservados por nome, e
  // não por merge cego, para que o próximo campo de outra rota precise ser
  // acrescentado aqui de propósito — e não herde a armadilha. Um
  // `{ ...sess.config, ...req.body }` resolveria o caso de hoje e impediria a
  // Etapa 1 de esvaziar os próprios campos opcionais.
  // Só dentro do MESMO projeto. A sessão sobrevive ao recarregamento da página
  // (cookie), então criar um projeto novo na mesma sessão herdava as orientações
  // e a escolha de exemplos do projeto anterior — e o `saveProject()` abaixo as
  // gravava no `projeto.json` do novo, sem o usuário ter pedido nada.
  //
  // A identidade é "mesma pasta OU mesmo nome de curso", e não só a pasta: na
  // Etapa 1 a pasta é editável, e corrigi-la no projeto em andamento é o caso
  // que esta preservação existe para atender. Exigir a pasta igual trocaria um
  // vazamento por um apagamento. Só quando as duas mudam juntas o pedido deixa
  // de ser o projeto anterior sob qualquer leitura.
  const mesmoProjeto = (pastaProjeto || '').trim() === pastaProjetoAnterior
    || (nome || '').trim() === (sess.config.nome || '').trim();
  const preservados = {};
  if (mesmoProjeto) {
    for (const k of CAMPOS_DE_OUTRAS_ROTAS) {
      if (sess.config?.[k] !== undefined) preservados[k] = sess.config[k];
    }
  }
  // `...preservados` DEPOIS de `...req.body`: se um dia o payload da Etapa 1
  // passar a mandar um desses campos, o valor já gravado continua vencendo e a
  // rota dona segue sendo a única a alterá-lo.
  sess.config = { ...req.body, ...preservados };
  governanca.carregarUso(sess); // restaura scr/uso.json se o projeto já existir

  // pastaProjeto não entra em conteudoMudou (não deve reprocessar o pipeline),
  // mas precisa ser persistida imediatamente, sem depender da regeneração da
  // ementa abaixo — senão projeto.json fica desatualizado se a sessão for
  // perdida antes de qualquer outra etapa ser gerada.
  if ((pastaProjeto || '').trim() !== pastaProjetoAnterior) {
    saveProject(sess);
  }

  // A ementa deixa de ser gerada aqui — a Etapa 1 agora é preenchida ANTES da
  // metodologia existir (ver POST /api/metodologia/confirmar), então gerar a
  // ementa neste ponto produziria um texto sem alinhamento metodológico.
  // Apenas registra se será necessário gerá-la na confirmação da metodologia.
  sess._precisaGerarEmenta = !sess.ementa || conteudoMudou;

  res.json({ ok: true });
});

// ── POST /api/orientacoes — ajustes da Etapa 5 sem re-submeter o config ─────
// O nome ficou estreito: a rota grava também a escolha de exemplos (escopo e
// quantidade), que é da mesma tela e do mesmo momento. Renomeá-la custaria mais
// (contagens de endpoints no PROJECT.md, tabela do README, chamada no front)
// do que o ganho de precisão do nome.
app.post('/api/orientacoes', (req, res) => {
  const sess = getSession(req, res);
  if (barrarSemProjetoJson(sess, res)) return;
  sess.config.orientacoes = (req.body.orientacoes || '').trim();
  if (req.body.exemplosEscopo !== undefined || req.body.exemplosQtd !== undefined) {
    const e = conteudoSecoes.normalizarExemplos({
      escopo: req.body.exemplosEscopo,
      quantidade: req.body.exemplosQtd
    });
    sess.config.exemplosEscopo = e.escopo;
    sess.config.exemplosQtd = e.quantidade;
  }
  saveProject(sess);
  res.json({ ok: true });
});

// ── GET /api/aulas — aulas do plano (seleção de preview) + estado por aula ───
app.get('/api/aulas', (req, res) => {
  const sess = getSession(req, res);
  // Restauração lazy: quando sess.aulas não está em memória (p.ex. após reinício do
  // servidor), tenta recuperar de projeto.json e, se necessário, dos arquivos de conteúdo.
  // A guarda é `temProjeto`, e não `config.nome`: as demais rotas aceitam
  // `nome` OU `pastaProjeto`, e exigir só `nome` deixava de fora uma sessão que
  // tem a pasta e portanto já sabe onde procurar.
  if (!sess.aulas?.length && temProjeto(sess)) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'projeto.json'), 'utf-8'));
      if (p.aulas?.length) {
        sess.aulas = p.aulas;
        if (p.config) Object.assign(sess.config, p.config);
      }
    } catch { /* projeto.json ausente ou corrompido */ }
    if (!sess.aulas?.length) {
      const reconstruidas = reconstruirAulasApartirDosArquivos(sess);
      if (reconstruidas.length) sess.aulas = reconstruidas;
    }
  }
  // `estadoAulas` acompanha a lista para que a UI consiga mostrar o progresso real
  // depois de uma queda de conexão no meio da geração, sem recarregar o projeto.
  const estadoAulas = Object.fromEntries(
    Object.entries(estadoAulasAtual(sess)).map(([k, v]) => [k, { estado: v.estado, palavras: v.palavras }]));
  // Lista vazia tem duas causas muito diferentes: "a Etapa 4 ainda não rodou" e
  // "a sessão não tem projeto" (reinício do servidor, sessão expirada). Sem este
  // campo elas chegam idênticas ao cliente, e em 09/12/2026 a tela escolheu a
  // explicação errada: mandou refazer uma Etapa 4 que tinha acabado de concluir.
  // Aditivo de propósito — 200 e `aulas: []` continuam iguais, porque
  // `buscarEstadoAulas` consome esta mesma rota só pelo `estadoAulas`.
  const semProjeto = !temProjeto(sess);
  if (!sess.aulas?.length) return res.json({ aulas: [], estadoAulas, ...(semProjeto ? { semProjeto: true } : {}) });
  res.json({ aulas: sess.aulas.map((a, i) => ({ idx: i, titulo: a.titulo || `Aula ${i + 1}` })), estadoAulas });
});

// ── GET /api/search (SSE) ───────────────────────────────────────────────────
// Pesquisa web real em 4–5 consultas focadas (mercado, ferramentas/documentação,
// referências didáticas, certificações e, com BNCC ativa, referências
// educacionais). Só grava pesquisa.txt/.docx/.json quando as consultas devolvem
// citações suficientes (≥3 fontes em ≥2 domínios); consulta sem nenhuma
// citação conta como falha (a resposta veio de memória). Sem isso — ou se a
// busca falhar — emite `error` (status 'falhou', `semPesquisaDisponivel`) e
// NÃO grava nada; o fallback para o conhecimento do modelo só roda por decisão
// explícita do usuário (`?semBusca=1`) e grava o texto com selo, status
// 'sem_web' e fonte 'modelo_sem_busca'.
/**
 * Temas de CONTEÚDO declarados nos objetivos do curso, com a checagem de coerência
 * de `nome` e `publico` — uma única chamada ao modelo de economia
 * ({@link skills.temasDosObjetivosSkill}).
 *
 * É daqui que sai o assunto das consultas da Etapa 2: antes ele vinha do nome do
 * curso, e um nome que não descreve o conteúdo fazia o corpus inteiro sair de
 * outro assunto. O resultado fica na sessão, com chave nos três campos de
 * entrada, para que a etapa seguinte não pague a chamada de novo. Falha nunca
 * bloqueia: devolve lista vazia e a pesquisa segue como antes desta mudança.
 * @param {Object} sess - Sessão (usa `config.objetivos`, `config.nome`, `config.publico`).
 * @param {?Object} [client] - Contexto de aborto do cliente SSE.
 * @returns {Promise<Object>} `{ chave, assunto, temas: string[],
 *   divergencias: Array<{campo, texto, motivo}>, falhou? }` — `chave` identifica os
 *   três campos de entrada, para a sessão lembrar a confirmação do usuário.
 * @example
 * const { temas } = await lerTemasDosObjetivos(sess);
 * skills.planejarConsultasPesquisa({ ...curso, temasObjetivos: temas });
 */
async function lerTemasDosObjetivos(sess, client = null) {
  const objetivos = String(sess.config?.objetivos || '').trim();
  const nome = String(sess.config?.nome || '');
  const publico = String(sess.config?.publico || '');
  const chave = `${objetivos}||${nome}||${publico}`;
  const vazio = { chave, assunto: '', temas: [], divergencias: [] };
  if (!objetivos) return vazio;
  if (sess.temasObjetivos?.chave === chave) return sess.temasObjetivos;

  const sk = skills.temasDosObjetivosSkill({ objetivos, nome, publico });
  try {
    const completion = await chamarOpenAI('chat', {
      model: sk.model,
      response_format: sk.response_format,
      messages: [{ role: 'system', content: sk.system }, { role: 'user', content: sk.user }]
    }, { signal: client?.signal }, { nome: 'pesquisa.temas-objetivos', semCalibracao: true });
    addUsage(completion.usage, sess);
    const parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
    const info = {
      chave,
      assunto: String(parsed.assunto || '').trim(),
      temas: skills.limitarTemasObjetivos(parsed.temas),
      divergencias: (Array.isArray(parsed.divergencias) ? parsed.divergencias : [])
        .filter(d => d && (d.campo === 'nome' || d.campo === 'publico'))
        .map(d => ({ campo: d.campo, texto: String(d.texto || ''), motivo: String(d.motivo || '') }))
    };
    sess.temasObjetivos = info;
    return info;
  } catch (err) {
    // Falha própria não para a etapa: sem temas, o planejamento volta ao de antes.
    logger.warn('[pesquisa] Falha ao ler os temas dos objetivos:', err.message);
    return { ...vazio, falhou: true };
  }
}

app.get('/api/search', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'pesquisa web')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'pesquisa web')) return;
  sseHeaders(res);
  const client = clientAbort(res);
  const { topicos = '', limite = 3, semBusca } = req.query;
  const semWeb = semBusca === '1';
  sess.inputs.topicos = topicos;
  sess.inputs.limite = Number(limite);
  const { nome, nivel, publico, modalidade, objetivos, preRequisitos } = sess.config;

  send(res, { type: 'progress', message: 'Iniciando pesquisa...' });

  // Skill de pesquisa na internet — usa o modelo com capacidade de busca web
  // (Responses API + web_search) e referencia a ementa já gerada para manter o foco.
  const skillArgs = { nome, nivel, publico, modalidade, topicos, ementa: sess.ementa, objetivos, preRequisitos, metodologia: getMetodologia(sess), bnccContext: buildPedagogicalContext(sess) };

  // Falha de pesquisa: nada é gravado; a UI oferece "tentar novamente" e
  // "continuar sem pesquisa web" (exceto chave inválida, que o fallback não resolve).
  const falhaPesquisa = (message, err = null) => send(res, {
    type: 'error',
    message,
    status: 'falhou',
    semPesquisaDisponivel: !(err instanceof OpenAI.AuthenticationError)
  });

  try {
    let fullText = '';
    let meta = null;
    const sitesCollected = [];

    if (semWeb) {
      send(res, { type: 'progress', message: '⚠️ Gerando a partir do conhecimento do modelo (sem pesquisa web)...' });
      const fbSkill = skills.pesquisaFallbackSkill(skillArgs);
      const completion = await chamarOpenAI('chat', {
        model: fbSkill.model,
        max_tokens: 2000,
        messages: [
          { role: 'system', content: fbSkill.system },
          { role: 'user', content: fbSkill.user }
        ]
      }, { signal: combineSignals(client.signal, makeAbortSignal(SEARCH_FALLBACK_TIMEOUT_MS)) }, { nome: 'pesquisa.fallback' });
      if (client.disconnected) return;
      addUsage(completion.usage, sess);
      fullText = SELO_SEM_PESQUISA_WEB + (completion.choices[0]?.message?.content || '');
      meta = {
        status: 'sem_web', fonte: 'modelo_sem_busca', modelo: fbSkill.model,
        geradoEm: new Date().toISOString(), consultas: [], fontes: [], achados: []
      };
    } else {
      const ano = new Date().getFullYear();
      // Antes de gastar busca alguma: os temas de conteúdo dos objetivos (de onde
      // sai o assunto das consultas) e a checagem de coerência de nome e público.
      send(res, { type: 'progress', message: 'Lendo os temas dos objetivos...' });
      const temasInfo = await lerTemasDosObjetivos(sess, client);
      if (client.disconnected) return;
      if (req.query.confirmarDivergencia === '1') sess.divergenciaConfirmada = temasInfo.chave;
      // Campo de identificação que descreve outro assunto gera um corpus inteiro
      // fora do curso, e o erro é silencioso: a tela mostra temas plausíveis, com
      // fontes reais. Por isso o aviso vem ANTES das buscas, não depois.
      if (temasInfo.divergencias.length && sess.divergenciaConfirmada !== temasInfo.chave) {
        send(res, {
          type: 'divergencia',
          assunto: temasInfo.assunto,
          campos: temasInfo.divergencias,
          message: 'Os campos de identificação do curso não descrevem o assunto dos objetivos.'
        });
        return;
      }
      // O perfil de custo define quantas consultas planejadas entram (Econômico 2, Padrão 4, Premium 5);
      // a consulta extra de referências educacionais (BNCC ativa) não conta no limite.
      const consultasPlanejadas = skills.planejarConsultasPesquisa({ nome, nivel, publico, topicos, objetivos: sess.config.objetivos, temasObjetivos: temasInfo.temas, bnccAtivo: !!sess.bncc?.ativo, ano });
      const limiteConsultas = (governanca.perfil(sess).consultasPesquisa || consultasPlanejadas.length) + (sess.bncc?.ativo ? 1 : 0);
      const consultas = consultasPlanejadas.slice(0, Math.max(1, limiteConsultas));
      const fontes = [];
      const fontePorUrl = new Map();
      const achados = [];
      const secoes = [];
      let ultimoErro = null;
      let modelo = skills.modeloPesquisa();
      const deCachePorConsulta = {}; // id da consulta → data original, para as consultas atendidas pelo cache

      for (let i = 0; i < consultas.length; i++) {
        if (client.disconnected) return;
        const consulta = consultas[i];
        observabilidade.definirContexto({ consulta: consulta.id });
        send(res, { type: 'progress', message: `Consulta ${i + 1}/${consultas.length}: ${consulta.titulo}...` });
        governanca.aplicarDegradacao(sess); // entre unidades de trabalho
        const skill = skills.pesquisaWebSkill({ ...skillArgs, consulta, ano });
        skill.searchContextSize = governanca.perfil(sess).contextoBusca || skill.searchContextSize;
        skill.model = governanca.modeloDoPapel(sess, 'pesquisa', skill.model); // escolha do usuário > modelo de pesquisa do perfil > padrão
        modelo = skill.model;

        let completion;
        try {
          completion = await executarPesquisaWeb(skill, {
            clientCtx: client,
            semCache: req.query.semCache === '1',
            onRetry: () => send(res, { type: 'progress', message: 'Reconectando...' })
          });
        } catch (err) {
          // Erro de configuração/chave afeta todas as consultas: interrompe já.
          if (err.configInvalida || err instanceof OpenAI.AuthenticationError || client.disconnected || ehErroDeGovernanca(err)) throw err;
          ultimoErro = err;
          send(res, { type: 'progress', message: `⚠️ Consulta "${consulta.titulo}" falhou: ${err.message}` });
          continue;
        }
        addUsage(completion.usage, sess);
        if (completion.deCache) {
          deCachePorConsulta[consulta.id] = completion.deCache.geradoEm;
          send(res, { type: 'progress', message: `Consulta ${i + 1}/${consultas.length}: resultado do cache (pesquisado em ${new Date(completion.deCache.geradoEm).toLocaleDateString('pt-BR')}) — sem custo.` });
        }

        const message = completion.choices[0]?.message || {};
        const texto = (message.content || '').trim();
        const fonteIds = new Set();
        for (const ann of message.annotations || []) {
          if (ann.type !== 'url_citation' || !ann.url_citation?.url) continue;
          const url = limparUrlFonte(ann.url_citation.url);
          if (!fontePorUrl.has(url)) {
            const fonte = { id: `f${fontes.length + 1}`, url, titulo: ann.url_citation.title || url, dominio: dominioDe(url), consultaId: consulta.id };
            fontes.push(fonte);
            fontePorUrl.set(url, fonte);
          }
          fonteIds.add(fontePorUrl.get(url).id);
        }
        // Resposta sem nenhuma citação veio da memória do modelo: não conta.
        if (!fonteIds.size || !texto) {
          send(res, { type: 'progress', message: `⚠️ Consulta "${consulta.titulo}" não retornou fontes — descartada.` });
          continue;
        }
        secoes.push(`## ${consulta.titulo}\n\n${texto}`);
        achados.push({ tema: consulta.titulo, consultaId: consulta.id, eixo: consulta.eixo || 'conteudo', resumo: texto, fonteIds: [...fonteIds] });
      }
      if (client.disconnected) return;

      for (const f of fontes) sitesCollected.push({ url: f.url, title: f.titulo });
      const avaliacao = avaliarFontesPesquisa(sitesCollected);
      if (!achados.length || !avaliacao.ok) {
        if (!achados.length && ultimoErro) throw ultimoErro;
        const motivo = sitesCollected.length === 0
          ? 'A busca não retornou nenhuma fonte (a resposta pode ter vindo apenas da memória do modelo).'
          : `A busca retornou poucas fontes (${avaliacao.fontes} fonte(s) em ${avaliacao.dominios} domínio(s); mínimo ${PESQUISA_MIN_FONTES} em ${PESQUISA_MIN_DOMINIOS}).`;
        logger.warn(`[pesquisa] descartada: ${avaliacao.fontes} fonte(s), ${avaliacao.dominios} domínio(s)`);
        falhaPesquisa(`${motivo} Nada foi gravado. Tente novamente ou continue sem pesquisa web.`);
        return;
      }

      send(res, { type: 'progress', message: 'Lendo fontes...' });
      for (const site of sitesCollected) send(res, { type: 'site', ...site });

      fullText = secoes.join('\n\n') +
        '\n\n## Fontes consultadas\n' + fontes.map(f => `- [${f.id}] ${f.titulo} — ${f.url}`).join('\n');
      meta = {
        status: 'web', fonte: 'ia', modelo, geradoEm: new Date().toISOString(),
        consultas: consultas.map(c => ({
          id: c.id, texto: c.foco,
          ...(deCachePorConsulta[c.id] ? { deCache: true, pesquisadoEm: deCachePorConsulta[c.id] } : {})
        })), fontes, achados
      };
    }

    // Simula streaming progressivo do texto para manter a UX em tempo real
    const CHUNK_SIZE = 24;
    for (let i = 0; i < fullText.length; i += CHUNK_SIZE) {
      if (client.disconnected) break;
      send(res, { type: 'token', text: fullText.slice(i, i + CHUNK_SIZE) });
      await new Promise(r => setTimeout(r, 15));
    }
    if (client.disconnected) return;

    send(res, { type: 'progress', message: 'Sintetizando...' });
    sess.pesquisa = fullText;
    await persistStage(sess, 'pesquisa', 'Pesquisa Web', fullText, sitesCollected, meta.fonte);
    escreverPesquisaMeta(sess, meta);
    send(res, { type: 'progress', message: 'Concluído' });
    send(res, { type: 'done', fullText, status: meta.status });
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a pesquisa web — interrompendo /api/search');
      return;
    }
    logger.error(err);
    falhaPesquisa(err.message || 'Erro na pesquisa', err);
  } finally {
    res.end();
  }
});

// ── Curadoria de Temas (Etapa 2.5) ──────────────────────────────────────────

// GET /api/curadoria/extrair (SSE): extrai tópicos de cada consulta da pesquisa
app.get('/api/curadoria/extrair', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'curadoria — extração de temas')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'curadoria — extração de temas')) return;
  // task 2.1 — verificar pesquisa.txt
  if (!readMemory(sess, 'pesquisa')) {
    return sseError(res, 'Pesquisa não encontrada. Execute a Etapa 2 (Pesquisa Web) antes da curadoria.');
  }
  const meta = lerPesquisaMeta(sess);
  const achados = meta?.achados || [];
  if (!achados.length) {
    return sseError(res, 'Nenhum resultado de pesquisa disponível para extração de tópicos.');
  }

  sseHeaders(res);
  const client = clientAbort(res);
  const { nome, nivel } = sess.config;

  try {
    send(res, { type: 'progress', message: 'Iniciando extração de tópicos...' });

    // task 2.3 — paralelismo controlado (mesmo padrão de CONTEUDO_PARALELISMO)
    const paralelismo = Math.min(2, Math.max(1, parseInt(process.env.CONTEUDO_PARALELISMO, 10) || 1));
    const topicosPorPesquisa = [];
    let totalTopicos = 0;

    // Processa em batches de tamanho `paralelismo`
    for (let i = 0; i < achados.length; i += paralelismo) {
      if (client.disconnected) return;
      const batch = achados.slice(i, i + paralelismo);
      const resultados = await Promise.all(batch.map(async (achado) => {
        const idx = achados.indexOf(achado);
        // task 2.4 — progress por consulta
        send(res, { type: 'progress', message: `Extraindo tópicos da consulta ${idx + 1} de ${achados.length}...` });
        const pesquisa_id = achado.consultaId || `c${idx + 1}`;
        // O achado grava o texto da pesquisa em `resumo`. Lendo `achado.texto`,
        // que não existe, o prompt ia VAZIO e o modelo inventava os tópicos a
        // partir do nome do curso e da própria persona — era daí que vinham
        // tópicos de outro assunto e URLs de exemplo no catálogo.
        const conteudo = String(achado.resumo || achado.texto || '').trim();
        if (!conteudo) {
          send(res, { type: 'progress', message: `⚠️ Consulta ${pesquisa_id} sem texto de pesquisa — nada a extrair.` });
          return { pesquisa_id, eixo: achado.eixo || 'conteudo', topicos: [] };
        }
        const sk = skills.extrairTopicosSkill({
          pesquisa_id,
          conteudo_pesquisa: conteudo,
          nome, nivel,
          objetivos: sess.config.objetivos,
          eixo: achado.eixo || 'conteudo'
        });
        const completion = await chamarOpenAI('chat', {
          model: sk.model,
          response_format: sk.response_format,
          messages: [
            { role: 'system', content: sk.system },
            { role: 'user', content: sk.user }
          ]
        }, { signal: client.signal }, { nome: 'curadoria.extrair' });
        addUsage(completion.usage, sess);
        const parsed = JSON.parse(completion.choices[0].message.content);
        // O id e o eixo são da CONSULTA, não do que o modelo devolveu: são dados
        // que a rota já sabe, e é por eles que o catálogo rastreia a fonte de cada
        // tema e calcula a frequência sobre as consultas de conteúdo.
        return { ...parsed, pesquisa_id, eixo: achado.eixo || 'conteudo' };
      }));
      topicosPorPesquisa.push(...resultados);
      totalTopicos += resultados.reduce((s, r) => s + (r.topicos?.length || 0), 0);
    }

    if (client.disconnected) return;

    // Consultas web dos temas declarados nos objetivos: uma por tema, eixo
    // `conteudo`. Sem temas extraídos (falha da leitura), mantém a consulta única
    // com o texto integral — o comportamento anterior a esta mudança.
    if (sess.config.objetivos && String(sess.config.objetivos).trim() && !client.disconnected) {
      const { publico, modalidade } = sess.config;
      const ano = new Date().getFullYear();
      const { temas } = await lerTemasDosObjetivos(sess, client);
      if (client.disconnected) return;
      const consultasObj = temas.length
        ? temas.map((tema, n) => ({
          id: `c_obj${n + 1}`,
          titulo: `Tópicos dos objetivos: ${tema}`,
          eixo: 'conteudo',
          foco: `Pesquise o tema "${tema}", citado nos objetivos do curso: fundamentos, ` +
            `ferramentas, exemplos práticos de aplicação e referências.`
        }))
        : [{
          id: 'c_obj',
          titulo: 'Tópicos dos objetivos do curso',
          eixo: 'conteudo',
          foco: `Pesquise especificamente os seguintes tópicos citados nos objetivos do curso: ` +
            `${String(sess.config.objetivos).trim()}. Forneça fundamentos, ferramentas, ` +
            `exemplos práticos e referências para cada tema mencionado.`
        }];

      for (const consultaObj of consultasObj) {
        if (client.disconnected) return;
        send(res, { type: 'progress', message: `Pesquisando na web: ${consultaObj.titulo}...` });
        const skObj = skills.pesquisaWebSkill({ nome, nivel, publico, modalidade, consulta: consultaObj, ano });
        let textoObj = '';
        try {
          const compObj = await executarPesquisaWeb(skObj, { clientCtx: client });
          addUsage(compObj.usage, sess);
          textoObj = (compObj.choices[0]?.message?.content || '').trim();
        } catch (err) {
          if (client.disconnected) return;
          logger.warn('[curadoria] Falha ao pesquisar objetivos:', err.message);
        }
        if (!textoObj || client.disconnected) continue;
        send(res, { type: 'progress', message: `Extraindo tópicos de ${consultaObj.id}...` });
        const skExtr = skills.extrairTopicosSkill({
          pesquisa_id: consultaObj.id,
          conteudo_pesquisa: textoObj,
          nome, nivel,
          objetivos: sess.config.objetivos,
          eixo: 'conteudo'
        });
        try {
          const compExtr = await chamarOpenAI('chat', {
            model: skExtr.model,
            response_format: skExtr.response_format,
            messages: [{ role: 'system', content: skExtr.system }, { role: 'user', content: skExtr.user }]
          }, { signal: client.signal }, { nome: 'curadoria.extrair.objetivo' });
          addUsage(compExtr.usage, sess);
          const parsedObj = JSON.parse(compExtr.choices[0].message.content);
          topicosPorPesquisa.push({ ...parsedObj, pesquisa_id: consultaObj.id, eixo: 'conteudo' });
          totalTopicos += parsedObj.topicos?.length || 0;
        } catch (err) {
          if (client.disconnected) return;
          logger.warn('[curadoria] Falha ao extrair tópicos dos objetivos:', err.message);
        }
      }
    }

    if (client.disconnected) return;

    // task 2.5 — gravar topicos_por_pesquisa.json
    fs.writeFileSync(
      path.join(courseScrDir(sess), 'topicos_por_pesquisa.json'),
      JSON.stringify(topicosPorPesquisa, null, 2), 'utf-8'
    );

    // task 2.6 — done com contagem
    send(res, { type: 'progress', message: 'Extração concluída.' });
    send(res, { type: 'done', totalTopicos, totalConsultas: achados.length });
  } catch (err) {
    if (client.disconnected) return;
    logger.error('[curadoria] Erro na extração de tópicos:', err.message);
    send(res, { type: 'error', message: err.message || 'Erro ao extrair tópicos' });
  } finally {
    res.end();
  }
});

// GET /api/curadoria/consolidar (SSE): consolida tópicos em catálogo único
app.get('/api/curadoria/consolidar', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'curadoria — consolidação de temas')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'curadoria — consolidação de temas')) return;
  const topicosPath = path.join(scrPath(sess), 'topicos_por_pesquisa.json');
  // task 3.1 — verificar arquivo de tópicos
  if (!fs.existsSync(topicosPath)) {
    return sseError(res, 'Tópicos extraídos não encontrados. Execute a extração antes de consolidar.');
  }

  // lê níveis selecionados pelo usuário; padrão: apenas basico
  const niveisParam = req.query.niveis || 'basico';
  const niveis_selecionados = niveisParam.split(',').map(n => n.trim()).filter(Boolean);

  sseHeaders(res);
  const client = clientAbort(res);
  const { nome, nivel } = sess.config;

  try {
    send(res, { type: 'progress', message: 'Consolidando catálogo de temas...' });

    const topicosPorPesquisa = JSON.parse(fs.readFileSync(topicosPath, 'utf-8'));

    // task 3.2 — consolidar. O denominador da frequência é o número de consultas
    // de eixo `conteudo`: as de didática não perguntaram sobre o assunto do curso.
    const totalConsultasConteudo = topicosPorPesquisa
      .filter(e => (e?.eixo || 'conteudo') === 'conteudo').length;
    const sk = skills.consolidarCatalogoSkill({ topicos_por_pesquisa: topicosPorPesquisa, nome, nivel, niveis_selecionados, objetivos: sess.config.objetivos, totalConsultasConteudo });
    const completion = await chamarOpenAI('chat', {
      model: sk.model,
      response_format: sk.response_format,
      messages: [
        { role: 'system', content: sk.system },
        { role: 'user', content: sk.user }
      ]
    }, { signal: client.signal }, { nome: 'curadoria.consolidar' });
    addUsage(completion.usage, sess);

    if (client.disconnected) return;

    const catalogo = JSON.parse(completion.choices[0].message.content);

    // task 3.3 — selecionado: sugerido E nível dentro dos marcados pelo usuário.
    // Exceção: tema declarado nos objetivos entra marcado mesmo fora desses níveis
    // — foi o usuário que declarou o escopo do curso, e o filtro de nível não pode
    // descartar o que ele próprio pediu.
    for (const tema of (catalogo.temas || [])) {
      if (!tema.eixo) tema.eixo = 'conteudo';
      if (tema.origem === 'objetivo') {
        tema.sugerido = true;
        tema.selecionado = true;
      } else {
        tema.selecionado = !!tema.sugerido && niveis_selecionados.includes(tema.nivel);
      }
    }

    // persiste quais níveis foram usados nesta geração
    catalogo.niveis_selecionados = niveis_selecionados;

    // task 3.4 — gravar catalogo_temas.json
    fs.writeFileSync(
      path.join(courseScrDir(sess), 'catalogo_temas.json'),
      JSON.stringify(catalogo, null, 2), 'utf-8'
    );

    // task 3.5 — atualizar em memória
    sess.catalogoTemas = catalogo;

    const total = catalogo.temas?.length || 0;
    send(res, { type: 'progress', message: `Catálogo gerado com ${total} tema(s).` });
    // task 3.6 — done
    send(res, { type: 'done', totalTemas: total, catalogo });
  } catch (err) {
    if (client.disconnected) return;
    logger.error('[curadoria] Erro na consolidação:', err.message);
    send(res, { type: 'error', message: err.message || 'Erro ao consolidar catálogo' });
  } finally {
    res.end();
  }
});

/**
 * Lê o log de decisões da curadoria (`scr/curadoria_log.json`).
 *
 * Arquivo PRÓPRIO, e não o `revisao_log.json`: aquele é da revisão de qualidade
 * (Etapa 5★), tem outro formato — um objeto `{ geradoEm, …, aulas }` — e
 * `registrarRevisaoLog()` o sobrescreve inteiro. Compartilhar o nome quebrava
 * nos dois sentidos: com a Etapa 5★ já executada, o `push` do array estourava
 * (`TypeError` dentro de handler async, servidor derrubado e "erro de fetch" na
 * tela); na ordem inversa, a Etapa 5★ apagava o registro da curadoria.
 *
 * Adota o conteúdo legado quando o `revisao_log.json` guarda um ARRAY: só a
 * curadoria gravava array ali, então o histórico dos projetos anteriores à
 * separação não se perde. O arquivo legado fica onde está, intocado.
 * @param {string} scrDir - Pasta `scr/` do projeto.
 * @returns {Object[]} Entradas já registradas, ou lista vazia.
 * @example
 * const log = lerLogCuradoria(courseScrDir(sess));
 */
function lerLogCuradoria(scrDir) {
  try {
    const lido = JSON.parse(fs.readFileSync(path.join(scrDir, 'curadoria_log.json'), 'utf-8'));
    if (Array.isArray(lido)) return lido;
  } catch { /* ausente ou ilegível: começa vazio */ }
  try {
    const legado = JSON.parse(fs.readFileSync(path.join(scrDir, 'revisao_log.json'), 'utf-8'));
    if (Array.isArray(legado)) return legado;
  } catch { /* sem legado da curadoria */ }
  return [];
}

// POST /api/curadoria/confirmar: salva decisões de curadoria do usuário
app.post('/api/curadoria/confirmar', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSemProjetoJson(sess, res)) return;
  const catalogoPath = path.join(courseScrDir(sess), 'catalogo_temas.json');

  // task 4.1 — validar payload
  const payload = req.body;
  if (!payload?.temas || !Array.isArray(payload.temas)) {
    return res.status(400).json({ error: 'Payload inválido. Envie { temas: [{ id, selecionado, nivel?, motivo_exclusao? }] }' });
  }

  // task 4.2 — ao menos um tema selecionado
  const algumSelecionado = payload.temas.some(t => t.selecionado);
  if (!algumSelecionado) {
    return res.status(400).json({ error: 'Ao menos um tema deve estar selecionado para gerar o plano de ensino.' });
  }

  let catalogo;
  try {
    catalogo = JSON.parse(fs.readFileSync(catalogoPath, 'utf-8'));
  } catch {
    return res.status(400).json({ error: 'Catálogo de temas não encontrado. Execute a consolidação antes de confirmar.' });
  }

  // task 4.3 — mesclar decisões
  for (const decisao of payload.temas) {
    const tema = (catalogo.temas || []).find(t => t.id === decisao.id);
    if (!tema) continue;
    tema.selecionado = !!decisao.selecionado;
    if (decisao.nivel !== undefined) tema.nivel = decisao.nivel;
    if (decisao.motivo_exclusao) tema.motivo_exclusao = decisao.motivo_exclusao;
  }
  fs.writeFileSync(catalogoPath, JSON.stringify(catalogo, null, 2), 'utf-8');

  // task 4.4 — log de decisão
  const scrDir = courseScrDir(sess);
  const logPath = path.join(scrDir, 'curadoria_log.json');
  const log = lerLogCuradoria(scrDir);
  const temasSelecionados = (catalogo.temas || []).filter(t => t.selecionado);
  log.push({
    timestamp: new Date().toISOString(),
    tipo: 'confirmacao-curadoria',
    temas_selecionados: temasSelecionados.length,
    resumo: `${temasSelecionados.length} de ${(catalogo.temas || []).length} temas confirmados`
  });
  try { fs.writeFileSync(logPath, JSON.stringify(log, null, 2), 'utf-8'); } catch { /* não bloqueia */ }

  // task 4.5 — atualizar em memória
  sess.catalogoTemas = catalogo;

  // task 4.6 — resposta
  res.json({ ok: true, temas_selecionados: temasSelecionados.length });
});

// GET /api/curadoria/pesquisa-complementar (SSE): pesquisa tema faltante
app.get('/api/curadoria/pesquisa-complementar', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'curadoria — pesquisa complementar')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'curadoria — pesquisa complementar')) return;
  const catalogoPath = path.join(courseScrDir(sess), 'catalogo_temas.json');
  const temaBruto = String(req.query.tema || '').trim();

  if (!temaBruto) {
    return sseError(res, 'Informe o parâmetro ?tema=NomeDoTema');
  }

  let catalogo;
  try {
    catalogo = JSON.parse(fs.readFileSync(catalogoPath, 'utf-8'));
  } catch {
    return sseError(res, 'Catálogo de temas não encontrado. Execute a consolidação antes de adicionar temas.');
  }

  // task 5.1 — verificar duplicata (normalizado: minúsculas, sem espaços extras)
  const normalizar = (s) => String(s || '').toLowerCase().trim();
  const temaNorm = normalizar(temaBruto);
  const duplicata = (catalogo.temas || []).find(t =>
    normalizar(t.tema) === temaNorm ||
    (t.sinonimos || []).some(s => normalizar(s) === temaNorm)
  );
  if (duplicata) {
    return sseError(res, `O tema "${temaBruto}" já existe no catálogo (id: ${duplicata.id}).`, { status: 409, tema: duplicata });
  }

  sseHeaders(res);
  const client = clientAbort(res);
  const { nome, nivel, publico, modalidade } = sess.config;
  const ano = new Date().getFullYear();

  try {
    send(res, { type: 'progress', message: `Pesquisando "${temaBruto}"...` });

    // task 5.2 — busca web para o tema
    const consultaComplementar = {
      id: `cc-${Date.now()}`,
      titulo: `Tema complementar: ${temaBruto}`,
      foco: `Conteúdo, aplicações práticas e referências sobre "${temaBruto}" no contexto do curso "${nome}" (nível: ${nivel || 'não especificado'}).`
    };
    const skWeb = skills.pesquisaWebSkill({ nome, nivel, publico, modalidade, consulta: consultaComplementar, ano });
    let textoResultado = '';
    try {
      const compWeb = await executarPesquisaWeb(skWeb, { clientCtx: client });
      addUsage(compWeb.usage, sess);
      textoResultado = (compWeb.choices[0]?.message?.content || '').trim();
    } catch (err) {
      if (client.disconnected) return;
      // fallback: usar o texto do tema sem pesquisa real
      textoResultado = `Tema: ${temaBruto}. Adicione este tema ao catálogo baseado no seu conhecimento sobre ${nome}.`;
      logger.warn('[curadoria] Falha na busca complementar, usando fallback:', err.message);
    }

    if (client.disconnected) return;
    send(res, { type: 'progress', message: 'Extraindo tópicos do resultado...' });

    // task 5.3 — extrair tópicos
    const skExtrair = skills.extrairTopicosSkill({ pesquisa_id: consultaComplementar.id, conteudo_pesquisa: textoResultado, nome, nivel });
    const compExtrair = await chamarOpenAI('chat', {
      model: skExtrair.model,
      response_format: skExtrair.response_format,
      messages: [
        { role: 'system', content: skExtrair.system },
        { role: 'user', content: skExtrair.user }
      ]
    }, { signal: client.signal }, { nome: 'curadoria.complementar.extrair' });
    addUsage(compExtrair.usage, sess);
    const topicosExtraidos = JSON.parse(compExtrair.choices[0].message.content);

    if (client.disconnected) return;

    // task 5.4 — mesclar no catálogo com origem 'complementar'
    const novoId = `T${String((catalogo.temas || []).length + 1).padStart(2, '0')}`;
    const novoTema = {
      id: novoId,
      tema: temaBruto,
      sinonimos: [],
      fontes: [consultaComplementar.id],
      frequencia: 0,
      nivel: nivel || 'intermediario',
      sugerido: true,
      justificativa: `Tema adicionado manualmente pelo usuário para o curso ${nome}.`,
      origem: 'complementar',
      selecionado: true,
      topicos: topicosExtraidos.topicos || []
    };
    if (!catalogo.temas) catalogo.temas = [];
    catalogo.temas.push(novoTema);
    fs.writeFileSync(catalogoPath, JSON.stringify(catalogo, null, 2), 'utf-8');
    sess.catalogoTemas = catalogo;

    // task 5.5 — done com o novo tema
    send(res, { type: 'done', tema: novoTema });
  } catch (err) {
    if (client.disconnected) return;
    logger.error('[curadoria] Erro na pesquisa complementar:', err.message);
    send(res, { type: 'error', message: err.message || 'Erro ao pesquisar tema complementar' });
  } finally {
    res.end();
  }
});

// ── GET /api/plano-ensino (SSE) ─────────────────────────────────────────────
app.get('/api/plano-ensino', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'plano de ensino')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'plano de ensino')) return;

  // tasks 6.1-6.2: catálogo de temas obrigatório
  const catalogoPath = path.join(scrPath(sess), 'catalogo_temas.json');
  if (!fs.existsSync(catalogoPath)) {
    return sseError(res, 'Catálogo de temas não encontrado. Execute a Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino.');
  }
  let catalogoTemas;
  try {
    catalogoTemas = JSON.parse(fs.readFileSync(catalogoPath, 'utf-8'));
  } catch {
    return sseError(res, 'Catálogo de temas inválido. Execute novamente a Curadoria de Temas.');
  }
  const temas_selecionados = (catalogoTemas.temas || []).filter(t => t.selecionado);
  if (temas_selecionados.length === 0) {
    return sseError(res, 'Nenhum tema selecionado no catálogo. Confirme ao menos um tema na Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino.');
  }

  sseHeaders(res);
  const client = clientAbort(res);
  const { ajustes = '' } = req.query;
  sess.inputs.ajustesEnsino = ajustes;
  const { nome, publico, carga, duracao, nivel, objetivos, modalidade } = sess.config;
  const numAulasEnsino = Math.max(1, Math.round((Number(carga) * 60) / Number(duracao)));

  send(res, { type: 'progress', message: 'Preparando plano de ensino...' });

  // Consulta a memória persistente (ementa + pesquisa) para manter coerência.
  const ementa = sess.ementa || readMemory(sess, 'ementa');
  const pesquisa = sess.pesquisa || readMemory(sess, 'pesquisa');

  // task 6.3 — temas_selecionados passados para o skill
  const skill = skills.planoEnsinoSkill({
    nome, publico, carga, duracao, nivel, objetivos, modalidade, ementa, pesquisa, ajustes,
    preRequisitos: sess.config.preRequisitos, pesquisaBloco: blocoPesquisaGeral(sess),
    metodologia: getMetodologia(sess), bnccContext: buildPedagogicalContext(sess),
    proporcaoTeoricoPratico: sess.config.proporcaoTeoricoPratico,
    numAulas: numAulasEnsino,
    temas_selecionados
  });

  try {
    const stream = await chamarOpenAI('chat', {
      model: skill.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: skill.system },
        { role: 'user', content: skill.user }
      ]
    }, { signal: client.signal }, { nome: 'plano-ensino.gerar' });

    let fullText = '';
    let firstChunk = true;

    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) {
        if (firstChunk) {
          send(res, { type: 'progress', message: 'Gerando plano de ensino...' });
          firstChunk = false;
        }
        fullText += text;
        send(res, { type: 'token', text });
      }
      if (chunk.usage) addUsage(chunk.usage, sess);
    }
    if (client.disconnected) return;

    // Cobertura dos temas aprovados: uma conferência mecânica e, no máximo, uma
    // nova tentativa. Duas specs discordavam aqui — uma mandava refazer, a outra
    // só avisar — e o código não fazia nenhum dos dois. Tema aprovado é decisão
    // do usuário: só sai do curso se ele tirar.
    //
    // A nova tentativa NÃO é streaming de propósito: o cliente já recebeu o texto
    // da primeira passada token a token, e o evento `done` é quem fixa o texto
    // final. Streamar a segunda emendaria um plano no outro na tela.
    let planoFinal = fullText;
    const faltantes = temasNaoCobertos(planoFinal, temas_selecionados);
    if (faltantes.length) {
      const nomes = nomesDosTemas(faltantes);
      logger.warn(`[plano-ensino] ${faltantes.length} tema(s) aprovado(s) fora do plano: ${nomes} — refazendo uma vez`);
      send(res, { type: 'warning', text:
        `O plano não cobriu ${faltantes.length} tema(s) aprovado(s) na curadoria: ${nomes}. ` +
        `Refazendo uma vez, nomeando o que faltou.` });

      const skillRecobrir = skills.planoEnsinoSkill({
        nome, publico, carga, duracao, nivel, objetivos, modalidade, ementa, pesquisa, ajustes,
        preRequisitos: sess.config.preRequisitos, pesquisaBloco: blocoPesquisaGeral(sess),
        metodologia: getMetodologia(sess), bnccContext: buildPedagogicalContext(sess),
        proporcaoTeoricoPratico: sess.config.proporcaoTeoricoPratico,
        numAulas: numAulasEnsino,
        temas_selecionados,
        temasFaltantes: faltantes
      });
      const recobrir = await chamarOpenAI('chat', {
        model: skillRecobrir.model,
        messages: [
          { role: 'system', content: skillRecobrir.system },
          { role: 'user', content: skillRecobrir.user }
        ]
      }, { signal: client.signal }, { nome: 'plano-ensino.recobrir' });
      addUsage(recobrir.usage, sess);
      if (client.disconnected) return;

      const textoRecobrir = (recobrir.choices[0]?.message?.content || '').trim();
      // A segunda versão só entra se cobrir pelo menos tanto quanto a primeira:
      // um plano que cobre menos temas não é melhor por ser mais novo.
      if (textoRecobrir && temasNaoCobertos(textoRecobrir, temas_selecionados).length <= faltantes.length) {
        planoFinal = textoRecobrir;
      }

      const aindaFaltam = temasNaoCobertos(planoFinal, temas_selecionados);
      if (aindaFaltam.length) {
        const nomesAinda = nomesDosTemas(aindaFaltam);
        logger.warn(`[plano-ensino] após a nova tentativa, seguem fora do plano: ${nomesAinda}`);
        send(res, { type: 'warning', text:
          `Mesmo na segunda tentativa o plano não cobriu: ${nomesAinda}. ` +
          `O plano foi entregue assim — reveja esses temas na Curadoria (Etapa 2.5) ou ` +
          `peça o ajuste no campo de ajustes antes de seguir para a Etapa 4.` });
      } else {
        send(res, { type: 'progress', message: 'Todos os temas aprovados estão no plano.' });
      }
    }

    sess.planoEnsino = planoFinal;
    await persistStage(sess, 'plano_de_ensino', 'Plano de Ensino', planoFinal);
    send(res, { type: 'progress', message: 'Concluído' });
    send(res, { type: 'done', fullText: planoFinal });
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a geração do plano de ensino — interrompendo /api/plano-ensino');
      return;
    }
    logger.error(err);
    send(res, { type: 'error', message: err.message || 'Erro ao gerar plano de ensino' });
  } finally {
    res.end();
  }
});

/**
 * Texto normalizado para a conferência de cobertura: sem acento, minúsculas.
 * @param {*} v - Valor qualquer; não-string vira string vazia.
 * @returns {string}
 */
function semAcentoMinusculo(v) {
  return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Um termo aparece no texto como palavra, não como pedaço de outra palavra.
 *
 * O casamento é delimitado de propósito: sem a borda, o tema "JS" se daria por
 * coberto dentro de "JSON" e "IA" dentro de "DIAGRAMA". A borda é qualquer
 * caractere não alfanumérico, então o hífen separa — "CSS-in-JS" conta como
 * menção a "CSS", e deve contar mesmo: quem escreveu aquilo nomeou o tema.
 * Termo de uma letra só é ignorado: não há como distingui-lo de ruído no texto
 * corrido de um plano.
 * @param {string} textoNorm - Texto já passado por {@link semAcentoMinusculo}.
 * @param {string} termo - Nome ou sinônimo do tema, ainda sem normalizar.
 * @returns {boolean}
 */
function termoAparece(textoNorm, termo) {
  const t = semAcentoMinusculo(termo).trim();
  if (t.length < 2) return false;
  const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`).test(textoNorm);
}

/**
 * Temas aprovados na curadoria que o plano de ensino gerado não nomeia.
 *
 * A conferência é por **nome e sinônimos**, não por id: o plano de ensino é texto
 * corrido e o prompt passa os temas pelo nome — não existe mapa módulo→tema para
 * conferir. A spec chegou a prometer que "cada módulo lista os `ids` dos temas que
 * cobre", o que nunca foi implementado; conferir o que existe é o que dá para
 * fazer sem mudar o formato do documento entregue.
 *
 * Limite declarado: isto prova que o nome do tema aparece no plano, não que o
 * plano o ensine. É a mesma garantia que a verificação de completude dá para uma
 * seção de aula — mecânica, barata e capaz de pegar a omissão inteira.
 * @param {string} textoPlano - Plano de ensino gerado.
 * @param {Array<Object>} temas - Temas com `selecionado: true` do catálogo.
 * @returns {Array<Object>} Os temas não encontrados, na ordem do catálogo.
 * @example
 * temasNaoCobertos('## Módulo 1\nFlexbox e Grid', [{ tema: 'Flexbox' }, { tema: 'Sass' }]);
 * // [{ tema: 'Sass' }]
 */
function temasNaoCobertos(textoPlano, temas) {
  const textoNorm = semAcentoMinusculo(textoPlano);
  if (!textoNorm) return Array.isArray(temas) ? [...temas] : [];
  return (temas || []).filter(t => {
    const termos = [t?.tema, ...(t?.sinonimos || [])].filter(Boolean);
    return !termos.some(termo => termoAparece(textoNorm, termo));
  });
}

/**
 * Nomes dos temas, em lista legível para mensagem de tela e de log.
 * @param {Array<Object>} temas - Temas do catálogo; de cada um é usado `tema`.
 * @returns {string} Nomes separados por vírgula, ou string vazia sem temas.
 * @example
 * nomesDosTemas([{ tema: 'Flexbox' }, { tema: 'Grid' }]); // 'Flexbox, Grid'
 */
function nomesDosTemas(temas) {
  return (temas || []).map(t => t?.tema || String(t)).join(', ');
}

// ── GET /api/plano-aula (SSE) ───────────────────────────────────────────────
// Retomável (change geracao-retomavel): grava plano_aulaNN.txt assim que cada
// aula termina e um manifesto com a divisão em aulas (plano_aula_progresso.json),
// de modo que, após uma queda, a nova execução reaproveita a divisão e as aulas
// prontas e gera só as que faltam. Ao final consolida plano_de_aula.txt/.docx e
// remove os arquivos de progresso. `?refazer=1` ignora o progresso anterior.
// Cada aula usa teto de tokens, timeout de inatividade e continuação em corte.
// Meta declarada do plano de aula, em palavras — ver `planoAulaSkill`.
// Medida na linha de base (`docs/baseline/capcut/geracao_log.json`): os planos
// gerados ocuparam 879, 902 e 1002 tokens de saída, ou seja ~560 palavras no
// maior deles. O valor abaixo é ~2x isso: descreve o que já acontece, com folga,
// em vez de impor um tamanho novo.
const PLANO_AULA_META_PALAVRAS = Number(process.env.PLANO_AULA_META_PALAVRAS) || 1200;

// O teto segue generoso e fixo, e isso é deliberado. Derivar da meta daria
// ~2.700 tokens — apertar 3x um orçamento que nunca truncou, com base em três
// amostras, trocaria um problema inexistente por um risco não medido. A
// invariante da change é "orçamento >= pedido x fator x margem"; um teto maior
// não a viola, e há teste garantindo que esta folga continua válida.
const PLANO_AULA_MAX_TOKENS = Number(process.env.PLANO_AULA_MAX_TOKENS) || 8000;

/**
 * Tentativas de dividir o curso em exatamente `numAulas` aulas.
 *
 * Três, e não uma como antes, porque a divisão roda no modelo econômico e
 * devolve JSON curto: o custo de insistir é baixo perto do de entregar um curso
 * que não fecha a carga horária. O valor certo só a operação diz, daí ser
 * configurável.
 *
 * Lido a cada chamada, e não fixado na carga do módulo, pelo mesmo motivo de
 * `arquivoDeFalhas()`: um teto que o teste não consegue variar é um teto não
 * verificado.
 * @returns {number} Teto de `PLANO_AULA_MAX_TENTATIVAS` (mínimo 1, padrão 3).
 */
function maxTentativasDivisao() {
  return Math.max(1, Number(process.env.PLANO_AULA_MAX_TENTATIVAS) || 3);
}

/**
 * Quantas aulas de excesso o servidor ainda reconcilia sozinho
 * (`PLANO_AULA_TOLERANCIA_FUSAO`, padrão 2). Zero desliga a reconciliação.
 *
 * Lido por chamada, e não na carga do módulo, pelo mesmo motivo de
 * {@link maxTentativasDivisao}: constante de carga não pode ser variada em teste.
 * @returns {number}
 */
function toleranciaFusaoAulas() {
  const bruto = Number(process.env.PLANO_AULA_TOLERANCIA_FUSAO);
  return Number.isFinite(bruto) && bruto >= 0 ? bruto : 2;
}

/**
 * Funde aulas adjacentes do mesmo módulo até a lista chegar em `numAulas`.
 *
 * Último recurso, depois de esgotadas as tentativas da IA e só quando SOBRAM
 * aulas: fundir redistribui conteúdo que já existe, enquanto completar uma
 * divisão curta exigiria inventar conteúdo que ninguém pediu. A cada passo escolhe
 * o par adjacente do mesmo módulo com maior similaridade — o par mais parecido é
 * o que menos perde ao virar uma aula só. Nada é descartado: títulos e objetivos
 * das duas vão para a aula resultante, e o módulo é preservado.
 * @param {Array<Object>} aulas - Divisão obtida (`LessonMeta[]`).
 * @param {number} numAulas - Alvo exato.
 * @returns {{aulas: Array<Object>, fusoes: string[]}} Lista reconciliada e o relato
 *   de cada fusão, para o usuário ver o que o servidor fez.
 * @example
 * fundirAulasExcedentes(vinteEUma, 20);
 * // { aulas: [...20], fusoes: ['"Rotas" + "Views" → "Rotas e Views"'] }
 */
function fundirAulasExcedentes(aulas, numAulas) {
  const lista = [...aulas];
  const fusoes = [];
  while (lista.length > numAulas) {
    let melhor = -1;
    let melhorNota = -1;
    for (let i = 0; i < lista.length - 1; i++) {
      const a = lista[i];
      const b = lista[i + 1];
      const mesmoModulo = String(a?.modulo || '').trim() === String(b?.modulo || '').trim();
      if (!mesmoModulo) continue;
      const nota = fundamentacao.similaridade(
        `${a?.titulo || ''} ${a?.objetivos || ''}`,
        `${b?.titulo || ''} ${b?.objetivos || ''}`
      );
      // `>` e não `>=`: no empate fica o par mais à esquerda, e a ordem do curso
      // torna a fusão determinística em vez de depender da varredura.
      if (nota > melhorNota) { melhorNota = nota; melhor = i; }
    }
    // Nenhum par dentro de um mesmo módulo: fundir atravessando a fronteira
    // misturaria módulos do plano de ensino, o que é pior que devolver a decisão.
    if (melhor < 0) break;
    const a = lista[melhor];
    const b = lista[melhor + 1];
    const titulo = [a?.titulo, b?.titulo].filter(Boolean).join(' e ');
    lista.splice(melhor, 2, {
      ...a,
      titulo,
      objetivos: [a?.objetivos, b?.objetivos].filter(Boolean).join('; ')
    });
    fusoes.push(`"${a?.titulo || 'sem título'}" + "${b?.titulo || 'sem título'}" → "${titulo}"`);
  }
  return { aulas: lista, fusoes };
}

app.get('/api/plano-aula', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'plano de aula')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'plano de aula')) return;
  sseHeaders(res);
  const client = clientAbort(res);
  const pararPing = heartbeatSSE(res); // rota longa: um plano por aula, curso inteiro
  const { observacoes = '' } = req.query;
  sess.inputs.observacoesAula = observacoes;
  const { nome, duracao, nivel, publico, modalidade, objetivos, carga } = sess.config;
  const numAulas = Math.max(1, Math.round((Number(carga) * 60) / Number(duracao)));
  const scrDir = courseScrDir(sess);
  const manifestoPath = path.join(scrDir, 'plano_aula_progresso.json');
  const arquivoAula = (i) => path.join(scrDir, `plano_aula${String(i + 1).padStart(2, '0')}.txt`);

  send(res, { type: 'progress', message: 'Planejando as aulas do curso...' });

  // Consulta a memória persistente para fundamentar o plano de aula.
  const ementa = sess.ementa || readMemory(sess, 'ementa');
  const planoEnsino = sess.planoEnsino || readMemory(sess, 'plano_de_ensino');

  try {
    // Retomada: reaproveita a divisão em aulas de uma execução interrompida.
    let aulas = null;
    if (req.query.refazer !== '1') {
      const manifesto = lerJsonSeguro(manifestoPath);
      if (Array.isArray(manifesto?.aulas)) {
        if (manifesto.aulas.length === numAulas) {
          aulas = manifesto.aulas;
        } else {
          // Manifesto de antes do alvo exato. Ele já era descartado aqui, só que
          // em silêncio — e como nunca batia, toda execução replanejava e regerava
          // o curso inteiro, pagando de novo sem que a tela dissesse por quê.
          send(res, {
            type: 'progress',
            message: `O plano anterior tinha ${manifesto.aulas.length} aula(s) para um curso de ${numAulas} — não fechava a carga horária e será refeito.`
          });
        }
      }
    } else {
      fs.rmSync(manifestoPath, { force: true });
      fs.readdirSync(scrDir).filter(f => /^plano_aula\d+\.txt$/.test(f)).forEach(f => fs.rmSync(path.join(scrDir, f), { force: true }));
    }
    const retomando = !!aulas;
    if (!aulas) {
      const planejado = await planLessons(sess, planoEnsino, msg => send(res, { type: 'progress', message: msg }), client.signal);
      if (client.disconnected) return;
      // Não fecha a carga horária: a etapa para AQUI, antes de gravar o manifesto
      // e antes da primeira chamada paga do laço, e devolve a decisão ao usuário.
      if (planejado.divergencia) {
        const temasAprovados = temasAprovadosDaCuradoria(sess);
        send(res, {
          type: 'aulas_nao_cabem',
          obtido: planejado.divergencia.obtido,
          esperado: planejado.divergencia.esperado,
          tentativas: planejado.divergencia.tentativas,
          ...(temasAprovados === null ? {} : { temasAprovados }),
          message: `A divisão do curso não fecha: ${planejado.divergencia.obtido} aula(s) para um curso de ${planejado.divergencia.esperado}.`
        });
        return;
      }
      // A IA não fechou o número, mas o excesso coube na tolerância e o servidor
      // fundiu aulas adjacentes do mesmo módulo. Nada se perde, porém o usuário
      // precisa saber que a grade não é exatamente a que a IA props.
      if (planejado.fusoes?.length) {
        send(res, {
          type: 'warning',
          text: `A IA dividiu o curso em ${planejado.fusoes.length + numAulas} aula(s) para um curso de ${numAulas}. ` +
            `Para fechar a carga horária, ${planejado.fusoes.length === 1 ? 'uma aula foi unida à seguinte' : `${planejado.fusoes.length} aulas foram unidas às seguintes`} ` +
            `dentro do mesmo módulo, sem perder conteúdo: ${planejado.fusoes.join('; ')}. Refaça a Etapa 4 se preferir outra divisão.`
        });
      }
      aulas = planejado.aulas;
      fs.writeFileSync(manifestoPath, JSON.stringify({ geradoEm: new Date().toISOString(), aulas }, null, 2), 'utf-8');
    }
    sess.aulas = aulas;
    const prontas = aulas.filter((_, i) => (fs.existsSync(arquivoAula(i)) ? fs.readFileSync(arquivoAula(i), 'utf-8').trim() : '')).length;
    send(res, {
      type: 'progress',
      message: retomando
        ? `Retomando o plano de aula: ${prontas} de ${aulas.length} aula(s) já gerada(s); gerando as demais...`
        : `${aulas.length} aula(s) identificada(s). Gerando plano de cada uma...`
    });

    let fullText = '';

    for (let i = 0; i < aulas.length; i++) {
      if (client.disconnected) break;

      const aula = aulas[i];
      observabilidade.definirContexto({ aula: i + 1 });
      const titulo = aula.titulo || `Aula ${i + 1}`;
      const heading = `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${titulo}\n\n`;
      fullText += heading;
      send(res, { type: 'token', text: heading });

      const existente = fs.existsSync(arquivoAula(i)) ? fs.readFileSync(arquivoAula(i), 'utf-8') : '';
      if (existente.trim()) {
        send(res, { type: 'progress', message: `Plano da aula ${i + 1} de ${aulas.length} já gerado — reaproveitado: ${titulo}` });
        fullText += existente;
        send(res, { type: 'token', text: existente });
        continue;
      }

      send(res, { type: 'progress', message: `Gerando plano da aula ${i + 1} de ${aulas.length}: ${titulo}` });

      // Ajuste 3 — consciência sequencial: mapa enxuto (título + objetivos) das
      // demais aulas, para evitar repetição/antecipação de conteúdo (Ajuste 4
      // reforça os limites de escopo desta aula específica no prompt da skill).
      const lessonSummaries = skills.summarizeLessons(aulas, { excludeIndex: i });

      const skill = skills.planoAulaSkill({
        nome, duracao, nivel, publico, modalidade, aula, index: i, total: aulas.length,
        ementa, planoEnsino, lessonSummaries, observacoes, objetivosCurso: objetivos,
        preRequisitos: sess.config.preRequisitos, pesquisaBloco: blocoPesquisaGeral(sess),
        metaPalavras: PLANO_AULA_META_PALAVRAS,
        metodologia: getMetodologia(sess), bnccContext: buildPedagogicalContext(sess),
        proporcaoTeoricoPratico: sess.config.proporcaoTeoricoPratico
      });

      let r;
      try {
        r = await gerarComContinuacao(res, skill, sess, client, { maxTokens: PLANO_AULA_MAX_TOKENS, nome: 'plano-aula.aula' });
      } catch (err) {
        if (client.disconnected) break;
        logger.error(`[plano-aula] Erro na aula ${i + 1}: ${err.message}`);
        send(res, { type: 'progress', message: `⚠️ Aula ${i + 1} falhou após todas as tentativas — continuando. Execute novamente para regerá-la.` });
        continue;
      }
      if (client.disconnected) break;
      fullText += r.texto;
      if (r.truncada) {
        // Resposta cortada por limite de tokens: o parcial fica registrado para
        // diagnóstico, mas NUNCA no .txt oficial — senão a aula truncada vira o
        // plano definitivo, a execução seguinte a pula pelo cache, e o trecho
        // cortado é injetado no prompt de conteúdo de todas as demais aulas.
        // Mesmo princípio de /api/conteudo, que manda o truncado para o .partial.
        fs.writeFileSync(`${arquivoAula(i)}.partial`, r.texto, 'utf-8');
        logger.warn(`[plano-aula] Aula ${i + 1} cortada por limite de tokens — não gravada como pronta.`);
        send(res, { type: 'warning', text: `Plano da aula ${i + 1} cortado por limite de tokens — execute a etapa de novo para completá-lo.` });
        continue;
      }
      // Grava a aula assim que termina: é o ponto de retomada se o servidor cair.
      fs.writeFileSync(arquivoAula(i), r.texto, 'utf-8');
    }
    if (client.disconnected) return;

    // Existir não basta: um arquivo vazio (escrita interrompida, disco cheio,
    // processo morto no meio) contaria como aula pronta e a etapa consolidaria
    // sem ela.
    const aulaPronta = (i) => {
      try { return fs.readFileSync(arquivoAula(i), 'utf-8').trim().length > 0; } catch { return false; }
    };
    const aulasFaltando = aulas.some((_, i) => !aulaPronta(i));
    if (!aulasFaltando) {
      sess.planoAula = fullText;
      await persistStage(sess, 'plano_de_aula', 'Plano de Aula', fullText);
      // Consolidado gravado: o progresso temporário não é mais necessário.
      fs.rmSync(manifestoPath, { force: true });
      aulas.forEach((_, i) => fs.rmSync(arquivoAula(i), { force: true }));
      send(res, { type: 'progress', message: 'Concluído' });
      send(res, { type: 'done', fullText });
    } else {
      send(res, { type: 'progress', message: 'Algumas aulas falharam — execute novamente para concluir.' });
      send(res, { type: 'done', fullText, incompleto: true });
    }
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a geração do plano de aula — interrompendo /api/plano-aula');
      return;
    }
    logger.error(err);
    send(res, { type: 'error', message: err.message || 'Erro ao gerar plano de aula' });
  } finally {
    pararPing();
    res.end();
  }
});


// ── Planeja a divisão do curso em aulas (título + módulo + objetivos) ──────
/**
 * Divide o curso em exatamente `numAulas` aulas (`carga × 60 ÷ duração`).
 *
 * Ajuste 2: usa EXCLUSIVAMENTE o plano de ensino como referência curricular
 * (nunca truncado) e exige um campo "modulo" rastreável a um módulo real do
 * plano de ensino, permitindo auditar a aderência da grade ao currículo.
 *
 * `numAulas` é **alvo exato**, não aproximação. Até esta mudança a função ficava
 * com "o resultado mais próximo" e retornava como se tivesse dado certo: a tela
 * anunciava "22 aula(s) identificada(s)" para um curso de 20, o número errado
 * virava o `total` do prompt de cada aula e o curso entregue estourava a carga
 * horária — tudo sem ninguém decidir por isso. Agora a divergência que
 * sobrevive às tentativas é **devolvida ao chamador**, que decide (em
 * `/api/plano-aula`, parando antes de gerar qualquer plano e passando a palavra
 * ao usuário).
 * @param {Object} sess
 * @param {string} [planoEnsinoOverride] - Plano de ensino a usar no lugar do da sessão.
 * @param {function(string): void} [onProgress] - Mensagens de progresso.
 * @param {AbortSignal} [signal]
 * @returns {Promise<{aulas: Array<{titulo: string, modulo: string, objetivos: string}>,
 *   divergencia: ?{obtido: number, esperado: number, tentativas: number[]}}>}
 *   `aulas` nunca vem vazio (no mínimo uma aula com o nome do curso, se a
 *   resposta vier vazia); `divergencia` é `null` quando a quantidade fecha.
 * @example
 * const { aulas, divergencia } = await planLessons(sess);
 * if (divergencia) return; // não fecha a carga horária: quem chamou decide
 */
async function planLessons(sess, planoEnsinoOverride, onProgress = () => {}, signal = undefined) {
  const { nome, carga, duracao, nivel, publico, modalidade } = sess.config;
  const totalMinutos = Number(carga) * 60;
  const numAulas = Math.max(1, Math.round(totalMinutos / Number(duracao)));

  const planoEnsino = planoEnsinoOverride || sess.planoEnsino || readMemory(sess, 'plano_de_ensino');

  const chamarSkill = async (correcao, divisaoAnterior) => {
    const skill = skills.planLessonsSkill({ nome, carga, duracao, nivel, publico, modalidade, planoEnsino, numAulas, correcao, divisaoAnterior });
    const completion = await chamarOpenAI('chat', {
      model: skill.model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: skill.system },
        { role: 'user', content: skill.user }
      ]
    }, signal ? { signal } : undefined, { nome: 'plano-aula.dividir' });
    addUsage(completion.usage, sess);
    let parsed = {};
    try {
      parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
    } catch {
      parsed = {};
    }
    return Array.isArray(parsed.aulas) ? parsed.aulas : [];
  };

  // Melhor tentativa, não a última: `aulas` era sobrescrito a cada volta, então
  // uma sequência 21 → 18 entregava 18 — mais longe do alvo e, por faltar em vez
  // de sobrar, fora do alcance da reconciliação. Empate fica com a que excede.
  const melhorQue = (candidata, atual) => {
    if (!atual.length) return true;
    const dc = Math.abs(candidata.length - numAulas);
    const da = Math.abs(atual.length - numAulas);
    if (dc !== da) return dc < da;
    return candidata.length > numAulas && atual.length < numAulas;
  };

  let aulas = [];
  let ultima = [];
  const tentativas = [];

  const maxTentativas = maxTentativasDivisao();

  for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
    // Da segunda em diante o modelo recebe quantas aulas devolveu E a divisão que
    // produziu: sem a lista, "funda dois pares" é ordem sem objeto, e ele rederiva
    // o curso do zero a cada tentativa em vez de corrigir o que fez.
    const obtidas = tentativa === 1
      ? await chamarSkill(undefined, undefined)
      : await chamarSkill(ultima.length, ultima);
    // Resposta vazia é falha de geração, não divergência de quantidade: insistir
    // com um "corrija de 0 para N" não corrige nada. Cai no fallback abaixo.
    if (!obtidas.length) break;

    ultima = obtidas;
    if (melhorQue(obtidas, aulas)) aulas = obtidas;
    tentativas.push(obtidas.length);
    if (obtidas.length === numAulas) { aulas = obtidas; break; }

    if (tentativa < maxTentativas) {
      onProgress(`A IA retornou ${obtidas.length} aula(s) em vez de ${numAulas}; tentando novamente (tentativa ${tentativa + 1} de ${maxTentativas})...`);
      logger.warn(`[planLessons] Tentativa ${tentativa}: ${obtidas.length} aulas, esperado ${numAulas}.`);
    }
  }

  if (!aulas.length) {
    return { aulas: [{ titulo: nome, objetivos: 'Cobrir o conteúdo geral do curso' }], divergencia: null, fusoes: [] };
  }

  if (aulas.length !== numAulas) {
    const excesso = aulas.length - numAulas;
    const tolerancia = toleranciaFusaoAulas();
    // Só excesso, e só dentro da tolerância. Faltar aula é falta de conteúdo, e o
    // servidor não inventa conteúdo; excesso grande vem do plano de ensino, e aí
    // quem decide o que sai do curso é o usuário, na Etapa 2.5.
    if (excesso > 0 && excesso <= tolerancia) {
      const { aulas: reconciliadas, fusoes } = fundirAulasExcedentes(aulas, numAulas);
      if (reconciliadas.length === numAulas) {
        logger.warn(`[planLessons] Reconciliado por fusão: tentativas ${tentativas.join(', ')} para ${numAulas}; ${fusoes.length} fusão(ões).`);
        return { aulas: reconciliadas, divergencia: null, fusoes };
      }
    }
    logger.warn(`[planLessons] Divergência persistente: tentativas ${tentativas.join(', ')} para ${numAulas} aulas esperadas.`);
    return { aulas, divergencia: { obtido: aulas.length, esperado: numAulas, tentativas }, fusoes: [] };
  }

  return { aulas, divergencia: null, fusoes: [] };
}

/**
 * Quantidade de temas que a curadoria aprovou, para o painel de decisão poder
 * dizer onde o excesso provavelmente nasceu.
 *
 * Cada tema aprovado é obrigado a aparecer em ao menos um módulo do plano de
 * ensino (ver `planoEnsinoSkill`). Quando o plano carrega mais temas do que as
 * aulas comportam, nenhuma retentativa na divisão resolve — o excesso já veio
 * no insumo, e o caminho é a Etapa 2.5.
 * @param {Object} sess
 * @returns {?number} Quantidade de temas selecionados, ou `null` se não houver catálogo.
 */
function temasAprovadosDaCuradoria(sess) {
  const temas = sess.catalogoTemas?.temas;
  if (!Array.isArray(temas)) return null;
  return temas.filter(t => t?.selecionado).length;
}

/**
 * Padrão de todas as etapas SSE (ver PROJECT.md §8). Teto de saída `MAX_TOKENS_AULA`;
 * corte por `finish_reason: length` gera um aviso SSE.
 * Executa uma chamada em streaming para uma skill de conteúdo e devolve o texto
 * completo gerado, repassando os tokens via SSE para o cliente.
 * @param {express.Response} res - Resposta SSE.
 * @param {Object} skill - `{ model, system, user }` de `skills.js`.
 * @param {Object} sess
 * @param {Object} [meta={}] - Nome da generation, aula etc.
 * @param {?Object} [clientCtx=null] - Contexto de desconexão do cliente.
 * @returns {Promise<string>} Texto completo gerado.
 */
async function streamSkillToClient(res, skill, sess, meta = {}, clientCtx = null) {
  // Timeout de inatividade: aborta a tentativa se nenhum delta chegar por STALL_TIMEOUT_MS.
  // Stall é retriável (API sob carga); disconnect do cliente não é.
  // Dois AbortControllers separados por tentativa: o stall não contamina sinais futuros.
  const MAX_STALL_RETRIES = Number(process.env.STALL_MAX_RETRIES ?? 2);

  for (let attempt = 0; attempt <= MAX_STALL_RETRIES; attempt++) {
    if (clientCtx?.signal.aborted) throw new Error('Client disconnected');

    const controller = new AbortController();
    if (clientCtx) clientCtx.signal.addEventListener('abort', () => controller.abort(), { once: true });

    let stallFired = false;
    let stallTimer = setTimeout(() => { stallFired = true; controller.abort(); }, STALL_TIMEOUT_MS);
    const resetStallTimer = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => { stallFired = true; controller.abort(); }, STALL_TIMEOUT_MS);
    };
    // Stall é retriável; client disconnect (clientCtx.signal.aborted) não é.
    const eraStall = () => stallFired && !clientCtx?.signal.aborted;

    let stream;
    try {
      stream = await chamarOpenAI('chat', {
        model: skill.model,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: meta.maxTokens || MAX_TOKENS_AULA,
        messages: skill.messages || [
          { role: 'system', content: skill.system },
          { role: 'user', content: skill.user }
        ]
      }, { signal: controller.signal }, { aoEsperar: resetStallTimer, nome: meta.nome });
    } catch (err) {
      clearTimeout(stallTimer);
      if (eraStall() && attempt < MAX_STALL_RETRIES) {
        logger.warn(`[stream] stall na abertura — tentativa ${attempt + 1}/${MAX_STALL_RETRIES + 1} (${meta.nome || 'skill'})`);
        send(res, { type: 'progress', message: `API sem resposta — repetindo (${attempt + 1}/${MAX_STALL_RETRIES})...` });
        continue;
      }
      throw err;
    }

    let text = '';
    let stalledDuranteStream = false;
    try {
      for await (const chunk of stream) {
        resetStallTimer();
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          text += delta;
          // Primeira tentativa: tokens em tempo real. Retentativas: acumula silenciosamente
          // para não duplicar o texto já exibido; o caller envia o conteúdo completo no done.
          if (attempt === 0) send(res, { type: 'token', text: delta });
        }
        const fr = chunk.choices[0]?.finish_reason;
        if (fr) meta.finishReason = fr;
        if (chunk.usage) {
          addUsage(chunk.usage, sess);
          meta.completionTokens = chunk.usage.completion_tokens;
        }
      }
    } catch (err) {
      if (eraStall() && attempt < MAX_STALL_RETRIES) {
        stalledDuranteStream = true;
      } else {
        throw err;
      }
    } finally {
      clearTimeout(stallTimer);
    }

    if (stalledDuranteStream) {
      logger.warn(`[stream] stall após ${STALL_TIMEOUT_MS}ms — tentativa ${attempt + 1}/${MAX_STALL_RETRIES + 1} (${meta.nome || 'skill'})`);
      send(res, { type: 'progress', message: `API parou de responder — repetindo (${attempt + 1}/${MAX_STALL_RETRIES})...` });
      meta.finishReason = undefined;
      continue;
    }

    if (meta.finishReason === 'length' && !meta.silenciarTruncamento) {
      logger.warn(`[stream] resposta truncada (${text.length} chars, finish_reason=length)`);
      send(res, { type: 'warning', text: 'Resposta truncada pelo limite de tokens. O conteúdo gerado pode estar incompleto — revise o arquivo gerado.' });
    }
    return text;
  }

  // Todas as retentativas por stall esgotadas.
  const e = new Error(`Stream inativo por ${STALL_TIMEOUT_MS}ms após ${MAX_STALL_RETRIES + 1} tentativa(s)`);
  e.code = 'STALL_EXHAUSTED';
  throw e;
}

// ── Pesquisa por módulo e fundamentação do conteúdo (change conteudo-fundamentado-em-pesquisa) ──
// Entre a Etapa 4 e a 5: uma consulta de pesquisa web por MÓDULO do plano de
// ensino (não por aula, para controlar custo e tempo). O resultado alimenta o
// conteúdo das aulas com fontes e achados citáveis por [F#].
const PESQUISA_MODULOS_PAUSA_MS = Number(process.env.PESQUISA_MODULOS_PAUSA_MS ?? 1500);

/**
 * Lê `scr/pesquisa_modulos.json` (pesquisa por módulo).
 * @param {Object} sess
 * @returns {?Object}
 */
function lerPesquisaModulos(sess) {
  try {
    return JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'pesquisa_modulos.json'), 'utf-8'));
  } catch {
    return null;
  }
}

/**
 * Grava `scr/pesquisa_modulos.json`.
 * @param {Object} sess
 * @param {Object} meta - Consultas, fontes e achados por módulo.
 */
function escreverPesquisaModulos(sess, meta) {
  const destino = path.join(courseScrDir(sess), 'pesquisa_modulos.json');
  const tmp = `${destino}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf-8');
    fs.renameSync(tmp, destino);
    delete sess._modFP; // invalida cache do fingerprint: próximo aulaJaCompleta relerá o geradoEm
  } catch (err) {
    logger.error('[pesquisa-modulos] Erro ao gravar pesquisa_modulos.json:', err.message);
    try { fs.unlinkSync(tmp); } catch { /* temporário ausente */ }
  }
}

/**
 * 'ok' (pesquisado), 'pulada' (escolha explícita de gerar sem pesquisa por
 * módulo), 'legado' (projeto anterior à funcionalidade, com conteúdo já gerado) ou
 * 'pendente' (a Etapa 5 ainda exige a pesquisa por módulo).
 * @param {Object} sess
 * @returns {('ok'|'pulada'|'legado'|'pendente')}
 */
function statusPesquisaModulos(sess) {
  const meta = lerPesquisaModulos(sess);
  if (meta?.pulada) return 'pulada';
  if (meta?.completo) return 'ok';
  if (meta) return 'pendente';
  return readMemory(sess, 'aula01_conteudo') ? 'legado' : 'pendente';
}

/**
 * A Etapa 5 exige a pesquisa por módulo (ou a escolha explícita de pular).
 * PESQUISA_MODULOS_OBRIGATORIA=false desliga a exigência (usado nos testes
 * herdados; projetos legados com conteúdo já gerado nunca são bloqueados).
 * @param {Object} sess
 * @returns {boolean}
 */
const exigePesquisaModulos = (sess) =>
  process.env.PESQUISA_MODULOS_OBRIGATORIA !== 'false' && statusPesquisaModulos(sess) === 'pendente';

/**
 * Aulas do projeto (`LessonMeta[]`) da sessão ou, se ela estiver vazia, do `projeto.json`.
 * @param {Object} sess
 * @returns {Object[]}
 */
function lerAulasDoProjeto(sess) {
  if (sess.aulas?.length) return sess.aulas;
  try {
    const p = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'projeto.json'), 'utf-8'));
    return Array.isArray(p.aulas) ? p.aulas : [];
  } catch {
    return [];
  }
}

/**
 * Dossiê da pesquisa geral (Etapa 2) no formato dos prompts: IDs em maiúsculas
 * (f1 → F1). Só existe quando a pesquisa foi feita na web.
 * @param {Object} sess
 * @returns {?{achados: Object[], fontes: Object[]}}
 */
function dossieDaPesquisaGeral(sess) {
  const meta = sess.pesquisaMeta || lerPesquisaMeta(sess);
  if (!meta || meta.status !== 'web' || !meta.fontes?.length) return null;
  const up = (id) => String(id).toUpperCase();
  return {
    fontes: meta.fontes.map(f => ({ id: up(f.id), url: f.url, titulo: f.titulo, dominio: f.dominio })),
    achados: (meta.achados || []).map(a => ({ tema: a.tema, resumo: a.resumo, fonteIds: (a.fonteIds || []).map(up) }))
  };
}

/**
 * Bloco de fontes e achados da pesquisa geral para os prompts (via `skills.pesquisaBlock`).
 * @param {Object} sess
 * @returns {string}
 */
function blocoPesquisaGeral(sess) {
  const d = dossieDaPesquisaGeral(sess);
  return d ? skills.pesquisaBlock(d.achados, d.fontes) : '';
}

/**
 * Dossiê DESTA aula: achados do módulo dela + gerais mais próximos, com IDs
 * [F#] locais. Modos: 'web' (cita), 'sem_web' (pesquisa por módulo pulada: não
 * cita nem simula referências) e 'nenhum' (projeto legado: prompts como antes).
 * @param {Object} sess
 * @param {Object} aula - `LessonMeta`.
 * @param {Object[]} aulas - Todas as aulas.
 * @returns {{modo: ('web'|'sem_web'|'nenhum'), achados: Object[], fontes: Object[]}}
 */
function dossieDaAula(sess, aula, aulas) {
  const modulos = lerPesquisaModulos(sess);
  if (modulos?.pulada) return { modo: 'sem_web', achados: [], fontes: [] };
  if (!modulos?.completo) return { modo: 'nenhum', achados: [], fontes: [] };
  const geral = (() => { const m = sess.pesquisaMeta || lerPesquisaMeta(sess); return m?.status === 'web' ? m : null; })();
  const { achados, fontes } = fundamentacao.selecionarFontesParaAula({
    aula, aulas, pesquisaModulos: modulos, pesquisaGeral: geral,
    maxAchados: governanca.perfil(sess).achadosDossie || fundamentacao.MAX_ACHADOS_POR_AULA // o perfil de custo define quantos achados entram
  });
  return fontes.length ? { modo: 'web', achados, fontes } : { modo: 'nenhum', achados: [], fontes: [] };
}

/**
 * Bloco de pesquisa de um dossiê para o prompt.
 * @param {{modo: string, achados: Object[], fontes: Object[]}} dossie
 * @param {boolean} citar - Inclui as regras de citação `[F#]`.
 * @returns {string}
 */
const blocoPesquisa = (dossie, citar) => skills.pesquisaBlock(dossie.achados, dossie.fontes, { modo: dossie.modo, citar });

// GET /api/pesquisa-modulos/status — estado da pesquisa por módulo (para a UI).
app.get('/api/pesquisa-modulos/status', (req, res) => {
  const sess = getSession(req, res);
  const meta = (sess.config?.nome || sess.config?.pastaProjeto) ? lerPesquisaModulos(sess) : null;
  res.json({
    status: (sess.config?.nome || sess.config?.pastaProjeto) ? statusPesquisaModulos(sess) : 'pendente',
    modulos: (meta?.modulos || []).map(m => ({ titulo: m.titulo, status: m.status, erro: m.erro })),
    obrigatoria: process.env.PESQUISA_MODULOS_OBRIGATORIA !== 'false'
  });
});

// POST /api/pesquisa-modulos/pular — escolha explícita de gerar o conteúdo SEM
// pesquisa por módulo: marca o projeto com fonte 'modelo_sem_busca' e as aulas
// passam a ser geradas sem citar nem simular referências.
app.post('/api/pesquisa-modulos/pular', (req, res) => {
  const sess = getSession(req, res);
  if (barrarSemProjetoJson(sess, res)) return;
  escreverPesquisaModulos(sess, {
    status: 'sem_web', fonte: 'modelo_sem_busca', modelo: null, geradoEm: new Date().toISOString(),
    completo: true, pulada: true, modulos: [], consultas: [], fontes: [], achados: []
  });
  saveProject(sess, { baseName: 'pesquisa_modulos', fonte: 'modelo_sem_busca' });
  res.json({ ok: true, status: 'pulada' });
});

/**
 * Etapas que `GET /api/estimativa` sabe estimar. As compostas gastam em mais de um
 * papel e por isso não têm perfil próprio em {@link custo.PERFIS}: elas somam os
 * perfis das suas partes.
 * @type {string[]}
 */
const ETAPAS_COM_ESTIMATIVA = ['pesquisa-curso', 'curadoria', 'pesquisa-modulos', 'conteudo', 'revisao'];

/**
 * Quantas consultas a Etapa 2 vai realmente abrir, pela mesma regra da rota que as
 * abre (`GET /api/search`): as planejadas, cortadas pelo teto do perfil de custo,
 * mais a de referências educacionais quando a BNCC está ativa — que não conta no teto.
 *
 * O planejamento é função pura, então estimar não gasta chamada. Com os temas dos
 * objetivos ainda não lidos, o planejador acrescenta a consulta de degradação
 * (`c_obj`), que some quando a etapa roda de verdade: nos perfis Econômico e Padrão
 * o teto corta antes e não há diferença; no Premium sem BNCC a estimativa pode sair
 * uma consulta maior que o gasto. Superestimar é o lado certo de errar aqui.
 * @param {Object} sess - Sessão do usuário.
 * @returns {number} Número de consultas.
 * @example
 * consultasDaPesquisaDoCurso(sess); // 4 no perfil Padrão sem BNCC
 */
function consultasDaPesquisaDoCurso(sess) {
  const cfg = sess.config || {};
  const planejadas = skills.planejarConsultasPesquisa({
    nome: cfg.nome, nivel: cfg.nivel, publico: cfg.publico, topicos: cfg.topicos,
    objetivos: cfg.objetivos, temasObjetivos: sess.temasObjetivos?.temas || [],
    bnccAtivo: !!sess.bncc?.ativo, ano: new Date().getFullYear()
  });
  const limite = (governanca.perfil(sess).consultasPesquisa || planejadas.length) + (sess.bncc?.ativo ? 1 : 0);
  return Math.min(planejadas.length, Math.max(1, limite));
}

// ── GET /api/estimativa — tokens e custo estimados ANTES de uma etapa pesada ──
// ?etapa=pesquisa-curso | curadoria | pesquisa-modulos | conteudo | revisao. É
// estimativa (faixa), calibrada com a linha de base; não inclui o custo por chamada
// da ferramenta web_search.
app.get('/api/estimativa', (req, res) => {
  const sess = getSession(req, res);
  const etapa = String(req.query.etapa || '');
  // A lista nomeada vem antes do perfil: etapa composta não tem perfil próprio, e
  // etapa nova sem estimativa precisa falhar dizendo o que existe — cair no ramo
  // final e ser contada em aulas daria um número plausível sobre a unidade errada.
  if (!ETAPAS_COM_ESTIMATIVA.includes(etapa)) {
    return res.status(400).json({
      error: `etapa sem estimativa: "${etapa || '(vazia)'}". Etapas com estimativa: ${ETAPAS_COM_ESTIMATIVA.join(', ')}.`,
      etapasAceitas: ETAPAS_COM_ESTIMATIVA
    });
  }
  const aulas = lerAulasDoProjeto(sess);
  let unidades;
  if (etapa === 'pesquisa-modulos') {
    const anterior = lerPesquisaModulos(sess);
    const ok = new Set((anterior?.modulos || []).filter(m => m.status === 'ok' && !anterior.pulada).map(m => m.id));
    unidades = fundamentacao.agruparModulos(aulas).filter(m => !ok.has(m.id)).length;
  } else if (etapa === 'conteudo') {
    unidades = aulas.filter((a, i) => !aulaJaCompleta(sess, a, i)).length;
    if (!aulas.length) {
      const horas = Number(sess.config?.carga), min = Number(sess.config?.duracao);
      unidades = horas > 0 && min > 0 ? Math.round(horas * 60 / min) : 0;
    }
  } else if (etapa === 'pesquisa-curso') {
    unidades = consultasDaPesquisaDoCurso(sess);
  } else if (etapa === 'curadoria') {
    // Uma extração por consulta que a pesquisa guardou com achado. Sem pesquisa
    // gravada é zero, e não um número tirado da quantidade de aulas: a curadoria
    // gasta por consulta, e dizer "20 aulas" aqui seria medir na unidade errada.
    unidades = (lerPesquisaMeta(sess)?.achados || []).length;
  } else {
    unidades = aulas.length;
  }
  // Modelo de cada etapa pelo papel/perfil (redação no conteúdo, avaliação na revisão) e fator
  // de calibração com o uso real da etapa equivalente (rota de geração).
  const etapaRota = { revisao: 'revisao-qualidade', 'pesquisa-curso': 'search', curadoria: 'curadoria_extrair' }[etapa] || etapa;
  const perfilAtivo = governanca.perfil(sess);
  const economia = etapa === 'conteudo'
    ? governanca.modeloDoPapel(sess, 'redacao', skills.modeloConteudo())
    : governanca.modeloDoPapel(sess, 'avaliacao');
  const modelos = { pesquisa: governanca.modeloDoPapel(sess, 'pesquisa', skills.modeloPesquisa()), economia };
  // Etapa que gasta em dois papéis soma dois perfis; cada parte calibra pela sua
  // própria chave, porque o erro de uma não fala pela outra.
  const partes = {
    'pesquisa-curso': [
      { etapa: 'temas-objetivos', unidades: 1, fator: governanca.fatorCalibracao(sess, 'search') },
      { etapa: 'pesquisa-curso', unidades, fator: governanca.fatorCalibracao(sess, 'search') }
    ],
    curadoria: [
      { etapa: 'curadoria-extracao', unidades, fator: governanca.fatorCalibracao(sess, 'curadoria_extrair') },
      // Sem consulta nenhuma não há o que consolidar: a Etapa 2 vem antes.
      { etapa: 'curadoria-consolidacao', unidades: unidades > 0 ? 1 : 0, fator: governanca.fatorCalibracao(sess, 'curadoria_consolidar') }
    ]
  }[etapa];
  const estimativa = partes
    ? custo.estimarEtapaComposta(etapa, { partes, modelos })
    : custo.estimarEtapa(etapa, { unidades, modelos, fator: governanca.fatorCalibracao(sess, etapaRota) });
  const saldo = governanca.saldoRestante(sess, etapaRota);
  res.json({
    ...estimativa,
    custoProjetoUsd: Number((sess.custoProjetoUsd || 0).toFixed(4)),
    orcamentoUsd: custo.lerOrcamento(),
    perfil: perfilAtivo.id,
    saldo,
    excedeSaldo: saldo.restanteUsd !== null && !!estimativa.custoUsd && estimativa.custoUsd.maximo > saldo.restanteUsd
  });
});

// ── GET/POST /api/orcamento — tetos, gasto, perfil e decisões (change governanca-de-custo) ──
app.get('/api/orcamento', (req, res) => {
  const sess = getSession(req, res);
  res.json(governanca.estado(sess));
});

app.post('/api/orcamento', (req, res) => {
  const sess = getSession(req, res);
  const r = governanca.ajustar(sess, req.body || {});
  if (r.erro) return res.status(400).json({ error: r.erro });
  res.json({ ok: true, ...(r.avisos?.length ? { avisos: r.avisos } : {}), ...governanca.estado(sess) });
});

// ── GET /api/pesquisa-modulos (SSE) ─────────────────────────────────────────
// Uma pesquisa web por módulo do plano de ensino (título, objetivos das aulas,
// nível e público). Retomável: módulos já pesquisados (status 'ok' no
// pesquisa_modulos.json) não são refeitos; `?refazer=1` ignora o cache. Grava
// scr/pesquisa_modulos.json (consultas, fontes e achados por módulo) e
// pesquisa_modulos.txt/.docx. Módulo sem nenhuma citação conta como falha.
app.get('/api/pesquisa-modulos', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'pesquisa por módulo')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'pesquisa por módulo')) return;
  const aulas = lerAulasDoProjeto(sess);
  if (!aulas.length) return sseError(res, 'Conclua a Etapa 4 (plano de aula) antes de pesquisar por módulo.');
  sseHeaders(res);
  const client = clientAbort(res);
  const { nome, nivel, publico, modalidade } = sess.config;
  const falha = (message, err = null) => send(res, {
    type: 'error', message, status: 'falhou',
    semPesquisaDisponivel: !(err instanceof OpenAI.AuthenticationError)
  });

  try {
    const modulos = fundamentacao.agruparModulos(aulas);
    const ano = new Date().getFullYear();
    const anterior = req.query.refazer === '1' ? null : lerPesquisaModulos(sess);
    const idsOk = new Set((anterior?.modulos || []).filter(m => m.status === 'ok' && !anterior.pulada).map(m => m.id));
    // Parte do que já foi pesquisado com sucesso (cache/retomada por módulo).
    const meta = {
      status: 'web', fonte: 'ia', modelo: skills.modeloPesquisa(), geradoEm: new Date().toISOString(),
      completo: false, pulada: false,
      modulos: (anterior?.modulos || []).filter(m => idsOk.has(m.id)),
      consultas: (anterior?.consultas || []).filter(c => idsOk.has(c.moduloId)),
      achados: (anterior?.achados || []).filter(a => idsOk.has(a.moduloId)),
      fontes: []
    };
    const idsUsados = new Set(meta.achados.flatMap(a => a.fonteIds || []));
    meta.fontes = (anterior?.fontes || []).filter(f => idsUsados.has(f.id));
    const fontePorUrl = new Map(meta.fontes.map(f => [f.url, f]));
    let proximo = meta.fontes.reduce((max, f) => Math.max(max, parseInt(String(f.id).replace(/\D/g, ''), 10) || 0), 0) + 1;
    const falhas = [];
    let pesquisadosAgora = 0;

    send(res, { type: 'progress', message: `${modulos.length} módulo(s) no plano de ensino${idsOk.size ? ` — ${idsOk.size} já pesquisado(s), retomando os demais` : ''}.` });

    for (let k = 0; k < modulos.length; k++) {
      if (client.disconnected) return;
      const modulo = modulos[k];
      if (idsOk.has(modulo.id)) {
        send(res, { type: 'progress', message: `Módulo ${k + 1}/${modulos.length}: ${modulo.titulo} — já pesquisado (cache).` });
        continue;
      }
      if (pesquisadosAgora > 0 && PESQUISA_MODULOS_PAUSA_MS > 0) await new Promise(r => setTimeout(r, PESQUISA_MODULOS_PAUSA_MS));
      send(res, { type: 'progress', message: `Pesquisando módulo ${k + 1}/${modulos.length}: ${modulo.titulo}...` });
      observabilidade.definirContexto({ modulo: modulo.titulo });
      governanca.aplicarDegradacao(sess); // entre unidades de trabalho
      const skill = skills.pesquisaModuloSkill({
        nome, nivel, publico, modalidade, modulo, ano,
        metodologia: getMetodologia(sess), bnccContext: buildPedagogicalContext(sess)
      });
      skill.searchContextSize = governanca.perfil(sess).contextoBusca || skill.searchContextSize;
      skill.model = governanca.modeloDoPapel(sess, 'pesquisa', skill.model); // escolha do usuário > modelo de pesquisa do perfil > padrão
      meta.modelo = skill.model;

      let completion;
      try {
        completion = await executarPesquisaWeb(skill, {
          clientCtx: client,
          semCache: req.query.semCache === '1' || req.query.refazer === '1',
          onRetry: () => send(res, { type: 'progress', message: 'Reconectando...' })
        });
      } catch (err) {
        if (err.configInvalida || err instanceof OpenAI.AuthenticationError || client.disconnected || ehErroDeGovernanca(err)) throw err;
        falhas.push({ titulo: modulo.titulo, erro: err.message });
        send(res, { type: 'progress', message: `⚠️ Módulo "${modulo.titulo}" falhou: ${err.message}` });
        continue;
      }
      if (!completion.deCache) pesquisadosAgora++; // a pausa entre módulos só vale depois de uma chamada real
      addUsage(completion.usage, sess);
      if (completion.deCache) {
        send(res, { type: 'progress', message: `Módulo ${k + 1}/${modulos.length}: resultado do cache (pesquisado em ${new Date(completion.deCache.geradoEm).toLocaleDateString('pt-BR')}) — sem custo.` });
      }

      const message = completion.choices[0]?.message || {};
      const texto = (message.content || '').trim();
      const fonteIds = new Set();
      for (const ann of message.annotations || []) {
        if (ann.type !== 'url_citation' || !ann.url_citation?.url) continue;
        const url = limparUrlFonte(ann.url_citation.url);
        if (!fontePorUrl.has(url)) {
          const fonte = { id: `f${proximo++}`, url, titulo: ann.url_citation.title || url, dominio: dominioDe(url), moduloId: modulo.id };
          meta.fontes.push(fonte);
          fontePorUrl.set(url, fonte);
        }
        fonteIds.add(fontePorUrl.get(url).id);
      }
      if (!fonteIds.size || !texto) {
        falhas.push({ titulo: modulo.titulo, erro: 'a busca não retornou fontes (resposta de memória do modelo)' });
        send(res, { type: 'progress', message: `⚠️ Módulo "${modulo.titulo}" não retornou fontes — será tentado de novo na próxima execução.` });
        continue;
      }
      meta.modulos.push({ id: modulo.id, titulo: modulo.titulo, aulas: modulo.aulas, status: 'ok' });
      meta.consultas.push({
        id: `c${meta.consultas.length + 1}`, moduloId: modulo.id, texto: `Módulo "${modulo.titulo}": ${modulo.objetivos.join(' | ')}`,
        ...(completion.deCache ? { deCache: true, pesquisadoEm: completion.deCache.geradoEm } : {})
      });
      meta.achados.push({ moduloId: modulo.id, tema: modulo.titulo, resumo: texto, fonteIds: [...fonteIds] });
      escreverPesquisaModulos(sess, meta); // progresso persistido: se o servidor cair, estes módulos não são refeitos
    }
    if (client.disconnected) return;

    const okCount = meta.modulos.filter(m => m.status === 'ok').length;
    if (okCount < modulos.length) {
      meta.modulos = [...meta.modulos, ...falhas.map(f => ({ id: null, titulo: f.titulo, status: 'falhou', erro: f.erro }))];
      escreverPesquisaModulos(sess, meta);
      falha(`Pesquisa concluída para ${okCount} de ${modulos.length} módulo(s). Falharam: ${falhas.map(f => f.titulo).join(', ')}. ` +
        `Os módulos concluídos serão reaproveitados ao tentar de novo; ou escolha gerar sem pesquisa por módulo.`);
      return;
    }
    const sites = meta.fontes.map(f => ({ url: f.url, title: f.titulo }));
    const avaliacao = avaliarFontesPesquisa(sites);
    if (!avaliacao.ok) {
      escreverPesquisaModulos(sess, meta);
      falha(`A pesquisa por módulo retornou poucas fontes (${avaliacao.fontes} fonte(s) em ${avaliacao.dominios} domínio(s); mínimo ${PESQUISA_MIN_FONTES} em ${PESQUISA_MIN_DOMINIOS}). ` +
        `Tente novamente ou escolha gerar sem pesquisa por módulo.`);
      return;
    }

    send(res, { type: 'progress', message: 'Lendo fontes...' });
    for (const site of sites) send(res, { type: 'site', ...site });

    const fullText = meta.modulos.map(m => `## Módulo: ${m.titulo}\n\n${meta.achados.find(a => a.moduloId === m.id)?.resumo || ''}`).join('\n\n') +
      '\n\n## Fontes consultadas\n' + meta.fontes.map(f => `- [${f.id.toUpperCase()}] ${f.titulo} — ${f.url}`).join('\n');
    for (const trecho of fullText.match(/.{1,24}/gs) || []) {
      if (client.disconnected) return;
      send(res, { type: 'token', text: trecho });
    }
    meta.completo = true;
    meta.geradoEm = new Date().toISOString();
    await persistStage(sess, 'pesquisa_modulos', 'Pesquisa por Módulo', fullText, sites, 'ia');
    escreverPesquisaModulos(sess, meta);
    send(res, { type: 'progress', message: 'Concluído' });
    send(res, { type: 'done', fullText, status: 'web', modulos: modulos.length });
  } catch (err) {
    if (client.disconnected) return;
    logger.error(err);
    falha(err.message || 'Erro na pesquisa por módulo', err);
  } finally {
    res.end();
  }
});

// ── Avaliação sobre o conteúdo integral (change avaliacao-conteudo-integral) ──
// Nenhuma skill de avaliação recebe texto cortado por contagem de caracteres.
// Cabendo na janela (AVALIACAO_MAX_TOKENS_ENTRADA, ~24 mil tokens por padrão), a
// avaliação segue em chamada única com o texto inteiro; não cabendo, ela é DIVIDIDA
// (map-reduce por seção) — nunca encurtada. Um teste estático proíbe qualquer corte por caracteres
// nas rotas de revisão, score, qualidade e PPC (e a função de corte foi removida).

/**
 * Fundamentação em fontes (0 a 1) — só com pesquisa em `web`; senão null e o
 * componente fica de fora do determinístico (peso de 30% inalterado).
 * @param {Object} sess
 * @param {Object} aula
 * @param {Object[]} aulas
 * @param {string} texto - Conteúdo da aula.
 * @returns {?number}
 */
function fundamentacaoDaAula(sess, aula, aulas, texto) {
  const dossie = dossieDaAula(sess, aula, aulas);
  return dossie.modo === 'web' ? fundamentacao.calcularFundamentacao(texto, dossie.fontes).score : null;
}

/**
 * Faz o parse de JSON sem lançar erro.
 * @param {string} texto
 * @returns {?Object} Objeto, ou `null` se inválido.
 */
function parseJsonSeguro(texto) {
  try { return JSON.parse(texto || '{}'); } catch { return {}; }
}

/**
 * Revisão de UMA aula: chamada única (texto inteiro) ou map-reduce por seção.
 * Devolve o texto da revisão e o registro de leitura (100% das seções lidas).
 * @param {Object} dados
 * @param {express.Response} dados.res - Resposta SSE.
 * @param {Object} dados.sess
 * @param {Object} dados.client - Contexto de desconexão do cliente.
 * @param {Object} dados.aula
 * @param {number} dados.i - Índice 0-based.
 * @param {Object} dados.ctxRev - Contexto comum da revisão (ementa, planos…).
 * @returns {Promise<{texto: string, modo: ('unica'|'map-reduce'), tokensEstimados: number, secoes: Object[], notasConsolidadas: ?Object, partes: (number|undefined)}>}
 */
async function revisarAula({ res, sess, client, aula, i, ctxRev }) {
  const limite = avaliacao.limiteTokensEntrada();
  const skillUnica = skills.revisaoQualidadeSkill({ ...ctxRev, aulaConteudo: aula.texto });
  const tokensEstimados = avaliacao.estimarTokens(skillUnica.system + skillUnica.user);
  const secoesLidas = avaliacao.dividirEmPartes(aula.texto, Number.MAX_SAFE_INTEGER)
    .map(p => ({ titulo: p.titulo, palavras: avaliacao.contarPalavras(p.texto), lida: true }));

  if (tokensEstimados <= limite) {
    const texto = await streamSkillToClient(res, skillUnica, sess, { nome: 'revisao.aula' }, client);
    return { texto, modo: 'unica', tokensEstimados, secoes: secoesLidas, notasConsolidadas: null };
  }

  // Map: cada parte da aula avaliada com os 5 critérios + contexto de referência.
  const base = avaliacao.estimarTokens(skills.revisaoSecaoSkill({ ...ctxRev, aulaTitulo: aula.titulo, aulaObjetivos: aula.objetivos, secao: { titulo: '', texto: '' }, indice: 0, total: 1 }).user);
  const maxParte = Math.max(500, Math.floor(limite - base - 600));
  const partes = avaliacao.dividirEmPartes(aula.texto, maxParte);
  send(res, { type: 'progress', message: `Aula ${i + 1}: conteúdo longo (~${tokensEstimados} tokens) — avaliando em ${partes.length} parte(s) e consolidando...` });
  const resultados = [];
  for (let n = 0; n < partes.length; n++) {
    if (client.disconnected) break;
    send(res, { type: 'progress', message: `Aula ${i + 1}: avaliando seção ${n + 1} de ${partes.length}…` });
    const sk = skills.revisaoSecaoSkill({ ...ctxRev, aulaTitulo: aula.titulo, aulaObjetivos: aula.objetivos, secao: partes[n], indice: n, total: partes.length });
    const comp = await chamarOpenAI('chat', {
      model: sk.model, response_format: sk.response_format,
      messages: [{ role: 'system', content: sk.system }, { role: 'user', content: sk.user }]
    }, { signal: client.signal }, { nome: 'revisao.secao' });
    addUsage(comp.usage, sess);
    const r = parseJsonSeguro(comp.choices[0]?.message?.content);
    resultados.push({
      titulo: partes[n].titulo, peso: avaliacao.contarPalavras(partes[n].texto),
      criterios: r.criterios || {}, observacoes: r.observacoes || '',
      melhorias: Array.isArray(r.melhorias) ? r.melhorias : [],
      citacoesFracas: Array.isArray(r.citacoesFracas) ? r.citacoesFracas : []
    });
  }
  const notas = avaliacao.mediaPonderadaCriterios(resultados.map(r => ({ criterios: r.criterios, peso: r.peso })));
  const notasFixas = {};
  for (const [chave, valor] of Object.entries(notas)) if (valor !== null) notasFixas[ROTULOS_CRITERIOS[chave]] = valor;
  const avaliacoesSecoes = resultados.map((r, n) =>
    `### Seção ${n + 1} de ${resultados.length}: ${r.titulo} (${r.peso} palavras)\n` +
    `Notas: ${Object.entries(r.criterios).map(([k, v]) => `${ROTULOS_CRITERIOS[k] || k}: ${v}/10`).join('; ') || 'não avaliada'}\n` +
    `Observações: ${r.observacoes || '—'}\n` +
    `Melhorias propostas:\n${r.melhorias.map(m => `- ${m}`).join('\n') || '- nenhuma'}\n` +
    `Alertas de citação: ${r.citacoesFracas.join('; ') || 'nenhum'}`
  ).join('\n\n');

  // Reduce: uma chamada final produz a revisão da aula, o resumo de melhorias e a
  // nota (fórmula existente: 0,7 × rubrica + 0,3 × determinístico, no caller).
  const skillReduce = skills.revisaoQualidadeSkill({ ...ctxRev, aulaConteudo: '', avaliacoesSecoes, notasFixas: Object.keys(notasFixas).length ? notasFixas : null });
  const texto = await streamSkillToClient(res, skillReduce, sess, { nome: 'revisao.consolidar' }, client);
  return { texto, modo: 'map-reduce', tokensEstimados, secoes: secoesLidas, notasConsolidadas: notas, partes: partes.length };
}

/**
 * Grava o registro de leitura e as notas da revisão (`scr/revisao_log.json`, `scr/notas_aulas.json`).
 * @param {Object} sess
 * @param {Object[]} aulasLog
 * @param {Object} notasPorAula
 */
function registrarRevisaoLog(sess, aulasLog, notasPorAula) {
  try {
    const scr = courseScrDir(sess);
    fs.writeFileSync(path.join(scr, 'revisao_log.json'), JSON.stringify({
      geradoEm: new Date().toISOString(), formulaVersao: avaliacao.FORMULA_VERSAO,
      limiteTokensEntrada: avaliacao.limiteTokensEntrada(), aulas: aulasLog
    }, null, 2), 'utf-8');
    fs.writeFileSync(path.join(scr, 'notas_aulas.json'), JSON.stringify(notasPorAula, null, 2), 'utf-8');
    sess.notasAulas = notasPorAula;
  } catch (e) {
    logger.warn('[revisao] não foi possível gravar revisao_log.json/notas_aulas.json:', e.message);
  }
}

/**
 * Notas por aula da última revisão (sessão ou disco) em texto, para o relatório técnico.
 * @param {Object} sess
 * @returns {string}
 */
function notasAulasTexto(sess) {
  let notas = sess.notasAulas;
  if (!notas) {
    try { notas = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'notas_aulas.json'), 'utf-8')); } catch { notas = null; }
  }
  if (!Array.isArray(notas) || !notas.length) return '';
  return notas.map(n => {
    const crit = n.criterios ? ` | ${Object.entries(n.criterios).map(([k, v]) => `${ROTULOS_CRITERIOS[k] || k}: ${v}/10`).join('; ')}` : '';
    return `- Aula ${n.numero}: ${n.titulo} — Nota: ${n.nota !== null && n.nota !== undefined ? Number(n.nota).toFixed(2) : 'N/A'}${crit}`;
  }).join('\n');
}

/**
 * Julgamento pareado original × candidato do gate de score. Cabendo, uma chamada
 * com as DUAS versões inteiras (a melhoria no fim da aula é vista). Não cabendo,
 * o gate avalia por seção alterada (pares emparelhados, sem cortar) e agrega
 * por média ponderada, mais uma checagem global de coerência com o resumo de TODAS
 * as seções. Mesmo modelo de nota composta; EPSILON_ACEITE e a regra [user] intactos.
 * @param {Object} dados - `sess`, `aula`, `aulas`, `textoAntigo`, `textoMesclado`, `planoAulaTrecho`,
 *   `ementa`, `planoEnsino`, `client` e `prefixo` (nome das generations).
 * @returns {Promise<Object>} Julgamento, modo (`unica` ou por seção) e seções vistas/alteradas.
 */
async function julgarVersoes({ sess, aula, aulas, textoAntigo, textoMesclado, planoAulaTrecho, ementa, planoEnsino, client, prefixo = 'score' }) {
  const limite = avaliacao.limiteTokensEntrada();
  const alter = avaliacao.secoesAlteradas(textoAntigo, textoMesclado);
  const base = {
    aulaTitulo: aula.titulo, aulaObjetivos: aula.objetivos, planoAulaTrecho, ementa, planoEnsino,
    nivel: sess.config.nivel, publico: sess.config.publico, modalidade: sess.config.modalidade,
    pesquisaBloco: blocoPesquisa(dossieDaAula(sess, aula, aulas), false)
  };
  const chamar = async (skill, nome) => {
    const comp = await chamarOpenAI('chat', {
      model: skill.model, response_format: skill.response_format,
      messages: [{ role: 'system', content: skill.system }, { role: 'user', content: skill.user }]
    }, client ? { signal: client.signal } : undefined, { nome });
    addUsage(comp.usage, sess);
    return JSON.parse(comp.choices[0]?.message?.content || '{}');
  };

  const unica = skills.scoreAulaSkill({ ...base, textoOriginal: textoAntigo, textoCandidato: textoMesclado, secoesAlteradas: alter.alteradas.map(a => a.titulo) });
  if (avaliacao.estimarTokens(unica.system + unica.user) <= limite) {
    const julgamento = await chamar(unica, `${prefixo}.pareado`);
    const vistas = [...new Set([...avaliacao.dividirEmPartes(textoAntigo, Number.MAX_SAFE_INTEGER).map(p => p.secao), ...alter.titulos])];
    return { julgamento, modo: 'unica', secoesVistas: vistas, secoesAlteradas: alter.alteradas.map(a => a.titulo) };
  }

  const semTextos = skills.scoreAulaSkill({ ...base, textoOriginal: '', textoCandidato: '' });
  const maxLado = Math.max(300, Math.floor((limite - avaliacao.estimarTokens(semTextos.system + semTextos.user) - 600) / 2));
  const itens = [];
  const vistas = [];
  for (const sec of alter.alteradas) {
    for (const par of avaliacao.emparelharPartes(sec.original, sec.candidato, maxLado)) {
      const sk = skills.scoreAulaSkill({
        ...base, secoesAlteradas: [sec.titulo],
        textoOriginal: par.original || '(esta seção não existia na versão original)',
        textoCandidato: par.candidato || '(esta seção foi removida na versão candidata)'
      });
      const j = await chamar(sk, `${prefixo}.pareado-secao`);
      itens.push({ original: j.original, candidato: j.candidato, peso: Math.max(avaliacao.contarPalavras(par.original), avaliacao.contarPalavras(par.candidato)) });
    }
    vistas.push(sec.titulo);
  }
  const coerencia = await chamar(
    skills.coerenciaGlobalSkill({
      aulaTitulo: aula.titulo, aulaObjetivos: aula.objetivos,
      resumoOriginal: avaliacao.resumoSecoes(textoAntigo), resumoCandidato: avaliacao.resumoSecoes(textoMesclado)
    }), `${prefixo}.coerencia-global`);
  const agregar = (lado) => {
    const c = avaliacao.mediaPonderadaCriterios(itens.map(it => ({ criterios: it[lado], peso: it.peso })));
    const global = typeof coerencia[lado] === 'number' ? coerencia[lado] : null;
    if (global !== null) c.clarezaEstrutura = c.clarezaEstrutura === null ? global : Math.round(((c.clarezaEstrutura + global) / 2) * 100) / 100;
    return c;
  };
  return {
    julgamento: { original: agregar('original'), candidato: agregar('candidato') },
    modo: 'por-secao',
    secoesVistas: [...vistas, 'coerência global (resumo de todas as seções)'],
    secoesAlteradas: alter.alteradas.map(a => a.titulo)
  };
}

/**
 * Aulas (título + texto) para a infraestrutura do PPC, a partir da sessão.
 * @param {Object} sess
 * @returns {Array<{titulo: string, texto: string}>}
 */
function aulasParaInfra(sess) {
  if (sess.conteudoPorAula?.length) return sess.conteudoPorAula.map((a, i) => ({ titulo: a.titulo || `Aula ${i + 1}`, texto: a.texto || '' }));
  return String(sess.conteudo || '').split(/^# Aula \d+:\s*/m).filter(Boolean)
    .map((bloco, i) => ({ titulo: `Aula ${i + 1}`, texto: bloco }));
}

/**
 * Contexto de conteúdo para a skill de infraestrutura: o conteúdo INTEGRAL quando
 * cabe; senão o resumo por aula + a lista de recursos mencionados em TODAS as
 * seções (map por aula).
 * @param {Object} dados - `{ res, sess, client }`.
 * @returns {Promise<string>}
 */
async function conteudoParaInfraestrutura({ res, sess, client }) {
  const limite = avaliacao.limiteTokensEntrada();
  if (avaliacao.estimarTokens(sess.conteudo) <= limite - 2000) return sess.conteudo;
  const aulas = aulasParaInfra(sess);
  const resumos = [];
  const recursos = new Set();
  for (let n = 0; n < aulas.length; n++) {
    if (client.disconnected) break;
    send(res, { type: 'progress', message: `Gerando PPC — Infraestrutura: lendo a aula ${n + 1} de ${aulas.length}...` });
    const sk = skills.recursosAulaSkill({ aulaTitulo: aulas[n].titulo, texto: aulas[n].texto });
    const comp = await chamarOpenAI('chat', {
      model: sk.model, response_format: sk.response_format,
      messages: [{ role: 'system', content: sk.system }, { role: 'user', content: sk.user }]
    }, { signal: client.signal }, { nome: 'ppc.recursos-aula' });
    addUsage(comp.usage, sess);
    const r = parseJsonSeguro(comp.choices[0]?.message?.content);
    resumos.push(`Aula ${n + 1} — ${aulas[n].titulo}: ${r.resumo || '(sem resumo)'}`);
    (Array.isArray(r.recursos) ? r.recursos : []).forEach(x => recursos.add(String(x).trim()));
  }
  return `Resumo por aula:\n${resumos.join('\n')}\n\nRecursos mencionados em todas as seções de todas as aulas:\n${[...recursos].filter(Boolean).map(r => `- ${r}`).join('\n') || '- nenhum identificado'}`;
}

/**
 * Relatório técnico-pedagógico: chamada única com o conteúdo integral quando
 * cabe; senão análise por módulo (etapa 1) e síntese final (etapa 2).
 * @param {Object} dados - `{ res, sess, client }`.
 * @returns {Promise<{skill: Object, modo: string}>} Skill final do relatório e o modo usado.
 */
async function montarContextoQualidade({ res, sess, client }) {
  const limite = avaliacao.limiteTokensEntrada();
  const aulas = sess.conteudoPorAula || [];
  const notasAulas = notasAulasTexto(sess);
  const integral = aulas.length
    ? aulas.map((c, i) => `### Aula ${i + 1}: ${c.titulo}\n${c.texto}`).join('\n\n---\n\n')
    : (sess.conteudo || '');
  const args = {
    config: sess.config, ementa: sess.ementa, planoEnsino: sess.planoEnsino, planoAula: sess.planoAula,
    metodologia: getMetodologia(sess), bncc: sess.bncc, pesquisaBloco: blocoPesquisaGeral(sess), notasAulas
  };
  const unica = skills.qualidadeSkill({ ...args, resumosAulas: integral });
  if (avaliacao.estimarTokens(unica.system + unica.user) <= limite || !aulas.length) return { skill: unica, modo: 'unica' };

  // Etapa 1: análise por módulo, com o conteúdo integral das aulas do módulo.
  const modulos = fundamentacao.agruparModulos(sess.aulas?.length ? sess.aulas : aulas);
  const baseTokens = avaliacao.estimarTokens(skills.qualidadeModuloSkill({ config: sess.config, modulo: { titulo: '' }, conteudoModulo: '', notasAulas: '' }).user);
  const analises = [];
  for (let k = 0; k < modulos.length; k++) {
    if (client.disconnected) break;
    const m = modulos[k];
    send(res, { type: 'progress', message: `Analisando o módulo ${k + 1} de ${modulos.length}: ${m.titulo}...` });
    const aulasDoModulo = m.aulas.map(idx => ({ idx, titulo: aulas[idx]?.titulo, texto: aulas[idx]?.texto || '' }));
    let conteudoModulo = aulasDoModulo.map(a => `### Aula ${a.idx + 1}: ${a.titulo}\n${a.texto}`).join('\n\n---\n\n');
    if (avaliacao.estimarTokens(conteudoModulo) > limite - baseTokens - 800) {
      // Módulo grande demais: cada aula entra como resumo de TODAS as suas seções.
      conteudoModulo = aulasDoModulo.map(a => `### Aula ${a.idx + 1}: ${a.titulo}\n${avaliacao.resumoSecoes(a.texto, 80)}`).join('\n\n');
    }
    const notasModulo = notasAulasTexto(sess).split('\n').filter(l => m.aulas.some(idx => l.startsWith(`- Aula ${idx + 1}:`))).join('\n');
    const sk = skills.qualidadeModuloSkill({ config: sess.config, modulo: m, conteudoModulo, notasAulas: notasModulo });
    const comp = await chamarOpenAI('chat', {
      model: sk.model, messages: [{ role: 'system', content: sk.system }, { role: 'user', content: sk.user }]
    }, { signal: client.signal }, { nome: 'qualidade.modulo' });
    addUsage(comp.usage, sess);
    analises.push(`## Módulo: ${m.titulo}\n${comp.choices[0]?.message?.content?.trim() || ''}`);
  }
  const skill = skills.qualidadeSkill({
    ...args, resumosAulas: analises.join('\n\n'),
    rotuloConteudo: 'Análise por Módulo (feita sobre o conteúdo integral das aulas)'
  });
  return { skill, modo: 'duas-etapas' };
}

// ── Geração do conteúdo de uma aula (change conteudo-completo-por-secoes) ────
// Duas passadas: (1) roteiro da aula em JSON planeja as seções; (2) cada seção
// é redigida em sua própria chamada em streaming, com teto de saída por seção.
// Resposta cortada por limite de tokens dispara continuação automática; aula
// que continua incompleta NUNCA vai para o .txt oficial (vai para .partial.txt)
// e bloqueia o avanço da Etapa 5. CONTEUDO_MODO=unico mantém a passada única
// (modo legado) — também com continuação e verificação de completude.
// O orçamento de cada chamada é derivado da meta de palavras do pedido
// (conteudoSecoes.orcamentoDeSaida), não de um teto fixo por etapa.
const MAX_CONTINUACOES_CONTEUDO = 2;
/**
 * Modo de geração do conteúdo: `secoes` (padrão) ou `unico` (`CONTEUDO_MODO=unico`, legado).
 * @returns {('secoes'|'unico')}
 */
const conteudoModo = () => ((process.env.CONTEUDO_MODO || 'secoes').toLowerCase() === 'unico' ? 'unico' : 'secoes');

/**
 * Fingerprint da pesquisa por módulo: muda quando pesquisa_modulos.json é regenerada,
 * forçando a invalidação das assinaturas de todas as aulas. Cacheado em sess._modFP.
 * @param {Object} sess
 * @returns {string}
 */
function pesquisaModulosFingerprint(sess) {
  if (!('_modFP' in sess)) {
    const m = lerPesquisaModulos(sess);
    sess._modFP = (m?.completo && !m?.pulada) ? (m.geradoEm || '') : '';
  }
  return sess._modFP;
}

/**
 * Assinatura da definição de uma aula e do curso: se mudou, a aula "completa"
 * de uma execução anterior já não vale e é refeita.
 * @param {Object} sess
 * @param {Object} aula
 * @returns {string}
 */
function assinaturaAula(sess, aula) {
  return require('node:crypto').createHash('sha1')
    // O dimensionamento entra aqui pelo mesmo motivo que o fingerprint da
    // pesquisa: a aula gerada sob outra meta não vale mais. Sem ele, recalibrar
    // a meta não chegava ao material — as aulas da execução anterior passavam
    // por prontas, inclusive as marcadas `curta`, que `aulaJaCompleta` aceita.
    .update(JSON.stringify([aula.titulo, aula.modulo || '', aula.objetivos || '', sess.config.nivel, sess.config.publico, sess.config.duracao, sess.config.preRequisitos || '', pesquisaModulosFingerprint(sess), dimensionamentoAula(sess)]))
    .digest('hex').slice(0, 12);
}

/**
 * Dimensionamento efetivamente aplicado a uma aula: entra na assinatura de
 * completude e é gravado em `estadoAulas` para que a refação possa ser
 * explicada em números.
 *
 * São os valores **aplicados**, não as constantes do `.env`: a meta é o produto
 * de quatro limites (teto configurado, orçamento de tokens, entrega medida e
 * fator de nível) mais o piso, e duas configurações diferentes podem levar à
 * mesma meta — hashear a constante bruta refaria o curso à toa.
 *
 * `exemplos` e `escopo` entram porque mudam o contrato da seção, não só o seu
 * tamanho: é deles que sai quantos blocos numerados ela deve entregar.
 * @param {Object} sess - Sessão do projeto.
 * @returns {{objetivo: number, consolidacao: number, exemplos: number, escopo: string}}
 * @example
 * dimensionamentoAula(sess); // => { objetivo: 810, consolidacao: 1080, exemplos: 2, escopo: 'objetivo' }
 */
function dimensionamentoAula(sess) {
  const nivel = sess.config?.nivel;
  const ex = exemplosDaConfig(sess);
  return {
    objetivo: metaDeProsa({ nivel, exemplos: ex.quantidade }),
    consolidacao: metaDeProsa({ nivel, exemplos: 0 }),
    exemplos: ex.quantidade,
    escopo: ex.escopo
  };
}

/**
 * Por que uma aula já gravada vai ser refeita, quando o motivo é o
 * dimensionamento — a mensagem que a tela mostra antes de gastar a chamada.
 *
 * Refazer um curso de 20 aulas é caro, e a invalidação sozinha trocaria um
 * defeito por outro: em vez de recalibrar sem efeito, o usuário clicaria
 * "Gerar" esperando retomar e veria tudo ser regerado sem explicação.
 * @param {Object} sess - Sessão do projeto.
 * @param {number} i - Índice 0-based da aula.
 * @returns {?string} Mensagem, ou `null` quando a causa não é o dimensionamento
 *   (definição da aula alterada, aula inexistente) — aí vale o silêncio de hoje.
 * @example
 * motivoDeRefazerPorDimensionamento(sess, 2);
 * // => 'Aula 3: gerada com meta de 1350 palavras por objetivo; agora são 810 — será refeita.'
 */
function motivoDeRefazerPorDimensionamento(sess, i) {
  const numero = String(i + 1).padStart(2, '0');
  const anterior = sess.estadoAulas?.[numero]?.dimensionamento;
  const atual = dimensionamentoAula(sess);
  if (!sess.estadoAulas?.[numero]) return null;
  if (!anterior) {
    return `Aula ${i + 1}: foi gerada antes de o dimensionamento passar a ser registrado — será refeita `
      + `com a meta atual de ${atual.objetivo} palavras por objetivo.`;
  }
  if (JSON.stringify(anterior) === JSON.stringify(atual)) return null;
  const partes = [];
  if (anterior.objetivo !== atual.objetivo) partes.push(`meta por objetivo de ${anterior.objetivo} para ${atual.objetivo}`);
  if (anterior.consolidacao !== atual.consolidacao) partes.push(`base da síntese e do sinótico de ${anterior.consolidacao} para ${atual.consolidacao}`);
  if (anterior.exemplos !== atual.exemplos) partes.push(`exemplos por seção de ${anterior.exemplos} para ${atual.exemplos}`);
  if (anterior.escopo !== atual.escopo) partes.push(`escopo dos exemplos de "${anterior.escopo}" para "${atual.escopo}"`);
  return `Aula ${i + 1}: o dimensionamento mudou (${partes.join('; ')}) — será refeita.`;
}

/**
 * Aula já gerada por inteiro (completa ou curta), com a mesma definição e com o
 * .txt oficial em disco — /api/conteudo a pula em vez de recomeçar da primeira.
 * @param {Object} sess
 * @param {Object} aula
 * @param {number} i - Índice 0-based.
 * @returns {boolean}
 */
function aulaJaCompleta(sess, aula, i) {
  const numero = String(i + 1).padStart(2, '0');
  const e = sess.estadoAulas?.[numero];
  return !!e && ['completa', 'curta'].includes(e.estado) && e.assinatura === assinaturaAula(sess, aula) &&
    !!readMemory(sess, `aula${numero}_conteudo`).trim();
}

/**
 * Lê e faz o parse de um arquivo JSON sem lançar erro.
 * @param {string} arquivo
 * @returns {?Object}
 */
function lerJsonSeguro(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf-8')); } catch { return null; }
}

/**
 * Gera um texto em streaming; se terminar com finish_reason 'length', pede
 * continuação (até MAX_CONTINUACOES_CONTEUDO vezes) e concatena.
 * Guarda em aulaNN_conteudo.partial.txt o que foi gerado de uma aula interrompida —
 * pela governança (pausa por orçamento ou disjuntor) ou por desconexão do cliente.
 * Nunca vai para o arquivo oficial: aula interrompida não é conteúdo aprovado.
 * @param {Object} sess
 * @param {number} numeroAula - Número 1-based.
 * @param {string} texto
 */
function guardarParcialAula(sess, numeroAula, texto) {
  if (!texto || !String(texto).trim()) return;
  try {
    const arquivo = path.join(courseScrDir(sess), `aula${String(numeroAula).padStart(2, '0')}_conteudo.partial.txt`);
    fs.writeFileSync(arquivo, texto, 'utf-8');
  } catch (err) {
    logger.warn(`[orcamento] não foi possível gravar o texto parcial da aula ${numeroAula}: ${err.message}`);
  }
}

/**
 * Estimativa do custo de UMA aula de conteúdo, **sem calibração** — é a base que
 * `governanca.emUnidade` usa para medir o erro da estimativa e para o gatilho de
 * custo do disjuntor (que aplica o fator por conta própria, uma vez só).
 *
 * Aplicar o fator aqui era aplicá-lo duas vezes em bases diferentes: o fator vinha
 * da razão medida por CHAMADA e encolhia a estimativa da AULA inteira até o piso
 * 0,5, fazendo o disjuntor disparar em toda aula por aritmética própria.
 * @param {Object} sess
 * @returns {number} US$.
 */
function estimativaDaAula(sess) {
  try {
    const modelo = governanca.modeloDoPapel(sess, 'redacao', skills.modeloConteudo());
    const est = custo.estimarEtapa('conteudo', {
      unidades: 1,
      modelos: { pesquisa: governanca.modeloDoPapel(sess, 'pesquisa', skills.modeloPesquisa()), economia: modelo }
    });
    return est?.custoUsd?.esperado || 0;
  } catch { return 0; }
}

/**
 * Gera um texto em streaming; se terminar com `finish_reason: length`, pede
 * continuação (até `MAX_CONTINUACOES_CONTEUDO` vezes) e concatena.
 * @param {express.Response} res
 * @param {Object} skill
 * @param {Object} sess
 * @param {Object} client - Contexto de desconexão do cliente.
 * @param {Object} [opcoes]
 * @param {number} [opcoes.maxTokens=MAX_TOKENS_AULA]
 * @param {string} [opcoes.nome] - Nome da generation.
 * @param {boolean} [opcoes.governar=false] - Aplica os gatilhos de continuação do disjuntor.
 * @returns {Promise<{texto: string, finishReason: string, truncada: boolean, continuacoes: number, completionTokens: number}>}
 */
async function gerarComContinuacao(res, skill, sess, client, { maxTokens = MAX_TOKENS_AULA, nome, governar = false } = {}) {
  const meta = { maxTokens, silenciarTruncamento: true, nome };
  let texto = await streamSkillToClient(res, skill, sess, meta, client);
  let tokens = meta.completionTokens || 0;
  let finishReason = meta.finishReason;
  let continuacoes = 0;
  // Com a governança ligada (conteúdo das aulas) o limite pode ser ampliado pelo usuário após o disparo.
  const limiteContinuacoes = governar ? governanca.limiteContinuacoes(sess, MAX_CONTINUACOES_CONTEUDO) : MAX_CONTINUACOES_CONTEUDO;
  while (finishReason === 'length' && continuacoes < limiteContinuacoes && !client?.disconnected) {
    continuacoes++;
    send(res, { type: 'progress', message: `Resposta cortada — solicitando continuação (${continuacoes}/${limiteContinuacoes})...` });
    const metaCont = { maxTokens, silenciarTruncamento: true, nome: nome ? `${nome}.continuar` : undefined };
    const contSkill = {
      ...skill,
      messages: [
        { role: 'system', content: skill.system },
        { role: 'user', content: skill.user },
        { role: 'assistant', content: texto },
        {
          role: 'user',
          content:
            `Sua resposta anterior foi CORTADA no meio. Continue EXATAMENTE de onde parou ` +
            `(o final do que você escreveu foi: "${texto.slice(-200)}"). NÃO repita nada do que já ` +
            `escreveu e conclua o texto por completo.`
        }
      ]
    };
    texto += await streamSkillToClient(res, contSkill, sess, metaCont, client);
    tokens += metaCont.completionTokens || 0;
    finishReason = metaCont.finishReason;
  }
  const truncada = finishReason === 'length';
  if (truncada && governar && !client?.disconnected) {
    // Continuações esgotadas sem terminar: o disjuntor interrompe e o usuário decide.
    const c = observabilidade.contexto();
    const unidade = governanca.rotuloUnidade() || (c?.meta?.aula ? `aula ${c.meta.aula}` : (c?.etapa || 'etapa'));
    const erro = governanca.gatilhoContinuacoes(sess, unidade);
    erro.parcial = texto;
    throw erro;
  }
  if (truncada) {
    send(res, { type: 'warning', text: 'Resposta truncada pelo limite de tokens mesmo após continuação — o trecho gerado será tratado como incompleto.' });
  }
  return { texto, finishReason, truncada, continuacoes, completionTokens: tokens };
}

/**
 * Primeiras palavras do corpo de uma seção (sem o título) para o "resumo das
 * seções já escritas" do prompt das seguintes.
 * @param {string} texto
 * @param {number} [palavras=40]
 * @returns {string}
 */
function resumirSecao(texto, palavras = 40) {
  const corpo = String(texto || '').replace(/^\s*#{1,6}[^\n]*\n/, '').replace(/#{1,6}\s*/g, '').trim();
  const partes = corpo.split(/\s+/).filter(Boolean);
  return partes.slice(0, palavras).join(' ') + (partes.length > palavras ? '…' : '');
}

/**
 * Garante que o texto da seção comece com o título planejado (títulos estáveis
 * são a base do merge de seções do ciclo de melhorias).
 * @param {string} texto
 * @param {string} titulo
 * @returns {string}
 */
function comTituloDaSecao(texto, titulo) {
  const t = String(texto || '').trim();
  const primeira = (t.split('\n')[0] || '').replace(/^#+\s*/, '');
  if (conteudoSecoes.ehMesmoTitulo(primeira, titulo)) return t;
  return `## ${titulo}\n\n${t}`;
}

/**
 * Gera o conteúdo de uma aula em duas passadas: roteiro (JSON com seções e metas de
 * palavras) e depois cada seção em sua própria chamada, expandindo as que ficam
 * curtas. Verifica a completude ao final (`conteudo-secoes.verificarCompletude`).
 *
 * A seção é um subconjunto da aula, não uma aula menor: o `tipo` planejado no roteiro
 * é propagado à skill (é ele que define o formato e os fechamentos permitidos) e
 * `conteudo-secoes.limparFechamentosForaDeEscopo` remove, antes e depois da expansão,
 * o que o modelo tiver escrito fora de escopo — avisando o cliente por evento `warning`.
 * @param {Object} dados - `res`, `sess`, `client`, `ctxSkill` (contexto comum da skill),
 *   `aula`, `metaPalavrasObjetivo`, `metaPalavrasConsolidacao` (capacidade da chamada sem
 *   reserva de artefato, base do peso da síntese e do quadro sinótico) e `preview`
 *   (pré-visualização não grava nada em disco, nem o texto parcial de uma aula interrompida).
 * @returns {Promise<Object>} Texto da aula, seções e resultado da verificação de completude.
 */
async function gerarAulaPorSecoes({ res, sess, client, ctxSkill, aula, metaPalavrasObjetivo, metaPalavrasConsolidacao = null, exemplos, preview = false }) {
  const i = ctxSkill.index;
  send(res, { type: 'progress', message: `Aula ${i + 1}: planejando as seções...` });
  let plano = null;
  const maxObjetivos = maxObjetivosPorAula();
  const escolha = conteudoSecoes.normalizarExemplos(exemplos);
  // No escopo "por objetivo" a distribuição é mecânica e o roteiro não é
  // consultado nem conferido a respeito; no escopo "por aula", o modelo
  // distribui e a soma é verificada.
  const exemplosDaAula = escolha.escopo === 'aula' && escolha.quantidade > 0 ? escolha.quantidade : null;
  // A recusa da tentativa anterior alimenta a seguinte: excesso de objetivos e
  // soma errada de exemplos são corrigíveis por instrução; JSON malformado não é.
  let recusa = null;
  for (let tentativa = 1; tentativa <= 2 && !plano; tentativa++) {
    const sk = skills.roteiroAulaSkill({
      ...ctxSkill,
      metaPalavras: metaPalavrasObjetivo,
      maxObjetivos,
      exemplosDaAula,
      correcao: recusa
    });
    const comp = await chamarOpenAI('chat', {
      model: sk.model,
      max_tokens: 1500,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: sk.system }, { role: 'user', content: sk.user }]
    }, { signal: combineSignals(client.signal, makeAbortSignal(60_000)) }, { nome: 'conteudo.roteiro-aula', tentativa });
    addUsage(comp.usage, sess);
    recusa = null;
    plano = conteudoSecoes.parseRoteiroAula(comp.choices[0]?.message?.content, {
      primeiraAula: i === 0,
      maxObjetivos,
      exemplosEsperados: exemplosDaAula,
      aoRejeitar: (m) => { recusa = m; }
    });
  }
  if (!plano) {
    // O aviso nomeia a causa e o parâmetro: sem isso o usuário vê a aula sair
    // pior (modo legado) sem saber o que ajustar.
    send(res, {
      type: 'warning',
      text: recusa?.motivo === 'objetivos-demais'
        ? `Aula ${i + 1}: o roteiro insistiu em ${recusa.objetivos} objetivos, acima do limite de ${recusa.max} ` +
          `(MAX_OBJETIVOS_POR_AULA) — gerando em passada única, com qualidade menor. ` +
          `Reduza os objetivos desta aula no plano de aulas ou eleve o limite.`
        : recusa?.motivo === 'exemplos-divergentes'
        ? `Aula ${i + 1}: o roteiro distribuiu ${recusa.exemplos} exemplo(s) em vez dos ${recusa.esperado} ` +
          `escolhidos — gerando em passada única, com qualidade menor.`
        : `Aula ${i + 1}: o roteiro das seções veio inválido — gerando em passada única.`
    });
    return null;
  }

  const metas = conteudoSecoes.metasPorSecao(metaPalavrasObjetivo, plano, { baseConsolidacao: metaPalavrasConsolidacao });
  const exemplosDaSecao = conteudoSecoes.exemplosPorSecao(plano, escolha);
  // `tipo` precisa chegar à skill: é ele que define o formato da seção e quais
  // elementos de fechamento ela pode ter (sem ele, toda seção vira "síntese da aula").
  const secoes = plano.map((s, n) => ({
    titulo: s.titulo, objetivo: s.objetivo, tipo: s.tipo,
    meta: metas[n], exemplos: exemplosDaSecao[n], texto: '', truncada: false
  }));
  const titulos = secoes.map(s => s.titulo);
  let tokens = 0;
  let continuacoes = 0;

  let verificacao;
  try {
    for (let n = 0; n < secoes.length; n++) {
      if (client.disconnected) break;
      const s = secoes[n];
      observabilidade.definirContexto({ secao: s.titulo });
      send(res, { type: 'progress', message: `Aula ${i + 1}: seção ${n + 1} de ${secoes.length} — ${s.titulo}` });
      const resumoEscritas = secoes.slice(0, n).map(a => `- ${a.titulo}: ${resumirSecao(a.texto)}`).join('\n');
      const sk = skills.secaoConteudoSkill({ ...ctxSkill, secao: s, secoesPlanejadas: titulos, resumoEscritas, metaPalavras: s.meta, exemplos: s.exemplos });
      if (n > 0) send(res, { type: 'token', text: '\n\n' });
      // Orçamento derivado da meta desta seção MAIS a parcela dos artefatos de
      // exemplo. Era 4.000 fixo: excessivo para a seção pequena e insuficiente
      // para a grande — uma seção de 2.160 palavras ocupa ~3.888 tokens e
      // estourava com 3% de folga. E, sem a parcela dos exemplos, o corte
      // cairia justamente no artefato, que vem por último na seção. A conta
      // mora em `orcamentoDaSecao` para que a expansão não possa divergir dela.
      const maxTokensSecao = orcamentoDaSecao(s);
      const r = await gerarComContinuacao(res, sk, sess, client, { maxTokens: maxTokensSecao, nome: 'conteudo.secao', governar: true });
      s.texto = comTituloDaSecao(r.texto, s.titulo);
      s.truncada = r.truncada;
      tokens += r.completionTokens;
      continuacoes += r.continuacoes;
    }
    observabilidade.definirContexto({ secao: undefined });

    // Desconexão no meio da aula: o laço acima sai por `break`, sem exceção, e o chamador
    // descarta o resultado. Sem isto as seções já escritas se perdiam — nem como parcial.
    // O `.txt` oficial continua intocado: aula interrompida nunca vira conteúdo oficial.
    if (client.disconnected) {
      // Pré-visualização não persiste nada: gravar o parcial aqui sobrescreveria o
      // texto de uma interrupção real da mesma aula só porque o modal foi fechado.
      if (!preview) guardarParcialAula(sess, i + 1, secoes.map(s => s.texto).filter(Boolean).join('\n\n'));
      return { texto: '', secoes, ...conteudoSecoes.verificarCompletude({ secoes }), finishReason: 'stop', completionTokens: tokens, continuacoes, modo: 'secoes' };
    }

    // Garantia mecânica do escopo: o prompt proíbe fechar a aula fora da síntese, mas o
    // modelo pode desobedecer. Limpar ANTES da verificação dá à passada de expansão a
    // chance de recompor a seção, em vez de marcá-la curta por efeito da própria limpeza.
    const ultimaAula = typeof ctxSkill.total === 'number' && i >= ctxSkill.total - 1;
    const removidos = [...conteudoSecoes.limparFechamentosForaDeEscopo(secoes, { ultimaAula }).removidos];

    // Passada de expansão: refaz as seções abaixo de 80% da meta e as que não
    // entregaram os exemplos declarados — a mesma chamada resolve as duas coisas.
    // (Aula já incompleta — truncada ou com seção ausente — não gasta chamadas expandindo.)
    verificacao = conteudoSecoes.verificarCompletude({ secoes });
    const paraExpandir = verificacao.estado === 'incompleta'
      ? []
      : [...new Set([...verificacao.curtas, ...verificacao.semExemplos])];
    for (const titulo of paraExpandir) {
      if (client.disconnected) break;
      const s = secoes.find(x => x.titulo === titulo);
      // Diz POR QUE a seção volta ao modelo. As duas razões já vêm separadas pela
      // verificação, e sozinha a palavra "curta" sugere contagem de palavras —
      // enganando quem lê o log quando o que faltou foi o exemplo declarado.
      const faltamExemplos = verificacao.semExemplos.includes(titulo);
      const motivo = verificacao.curtas.includes(titulo)
        ? (faltamExemplos ? 'curta e sem os exemplos declarados' : 'curta')
        : 'sem os exemplos declarados';
      send(res, { type: 'progress', message: `Aula ${i + 1}: expandindo a seção ${motivo} "${titulo}"...` });
      const sk = skills.expandirSecaoSkill({
        secao: s, textoAtual: s.texto, metaPalavras: s.meta,
        palavrasAtuais: conteudoSecoes.contarPalavrasSemExemplos(s.texto),
        aulaTitulo: aula.titulo, nivel: ctxSkill.nivel, metodologia: ctxSkill.metodologia, bnccContext: ctxSkill.bnccContext,
        orientacoes: ctxSkill.orientacoes, index: ctxSkill.index, total: ctxSkill.total,
        exemplos: s.exemplos, exemplosPresentes: conteudoSecoes.contarExemplos(s.texto)
      });
      observabilidade.definirContexto({ secao: titulo });
      const comp = await chamarOpenAI('chat', {
        // A expansão reescreve a seção inteira — prosa E artefatos de exemplo —,
        // então o teto é o MESMO da geração, pela mesma função. Derivar só de
        // `s.meta`, como antes, cortava no artefato (que vem por último) e a
        // resposta voltava com `finish_reason: 'length'`, descartada logo
        // abaixo: a seção mandada para cá por não ter exemplos ficava sem eles.
        model: sk.model, max_tokens: orcamentoDaSecao(s),
        messages: [{ role: 'system', content: sk.system }, { role: 'user', content: sk.user }]
      }, { signal: combineSignals(client.signal, makeAbortSignal(90_000)) }, { nome: 'conteudo.expandir-secao' });
      addUsage(comp.usage, sess);
      tokens += comp.usage?.completion_tokens || 0;
      const novo = comTituloDaSecao(comp.choices[0]?.message?.content || '', titulo);
      // Só aceita a expansão se terminou normalmente e realmente aumentou a seção.
      if (comp.choices[0]?.finish_reason !== 'length' && conteudoSecoes.contarPalavras(novo) > conteudoSecoes.contarPalavras(s.texto)) {
        s.texto = novo;
      }
    }
    observabilidade.definirContexto({ secao: undefined });
    // De novo depois da expansão: a reescrita pode reintroduzir o que foi removido.
    removidos.push(...conteudoSecoes.limparFechamentosForaDeEscopo(secoes, { ultimaAula }).removidos);
    if (removidos.length) {
      const detalhe = removidos.map(r => `"${r.bloco}" em "${r.titulo}"`).join('; ');
      const aviso = `Aula ${i + 1}: ${removidos.length} bloco(s) de fechamento fora de escopo removido(s) — ${detalhe}. Eles pertencem à seção de Síntese da aula.`;
      send(res, { type: 'warning', text: aviso }); // o cliente lê `text` nos warnings
      logger.warn(`[conteudo] ${aviso}`);
    }
    verificacao = conteudoSecoes.verificarCompletude({ secoes });
  } catch (err) {
    // Pausa por orçamento ou disjuntor no meio da aula: o que já foi escrito vai para o .partial (nunca para o oficial).
    if (ehErroDeGovernanca(err) && !preview) guardarParcialAula(sess, i + 1, [...secoes.map(x => x.texto), err.parcial].filter(Boolean).join('\n\n'));
    throw err;
  }

  return {
    texto: secoes.map(s => s.texto).join('\n\n'),
    secoes,
    ...verificacao,
    finishReason: secoes.some(s => s.truncada) ? 'length' : 'stop',
    completionTokens: tokens,
    continuacoes,
    modo: 'secoes'
  };
}

/**
 * Gera o conteúdo de uma aula em passada única (modo legado `CONTEUDO_MODO=unico`).
 * @param {Object} dados - `res`, `sess`, `client` e `ctxSkill`.
 * @returns {Promise<Object>} Texto da aula e resultado da verificação de completude.
 */
async function gerarAulaPassadaUnica({ res, sess, client, ctxSkill, metaPalavrasObjetivo }) {
  const skill = skills.conteudoSkill(ctxSkill);
  let r;
  try {
    // Mesmo princípio do modo por seções: o orçamento vem da meta da aula. Sem
    // meta (chamador legado que não a informa), cai no teto do modelo.
    const maxTokens = metaPalavrasObjetivo
      ? conteudoSecoes.orcamentoDeSaida(metaPalavrasObjetivo, ORCAMENTO)
      : MAX_TOKENS_AULA;
    r = await gerarComContinuacao(res, skill, sess, client, { maxTokens, nome: 'conteudo.aula', governar: true });
  } catch (err) {
    if (ehErroDeGovernanca(err)) guardarParcialAula(sess, ctxSkill.index + 1, err.parcial);
    throw err;
  }
  const verificacao = conteudoSecoes.verificarCompletude({ texto: r.texto, truncada: r.truncada });
  return {
    texto: r.texto,
    secoes: null,
    ...verificacao,
    finishReason: r.finishReason,
    completionTokens: r.completionTokens,
    continuacoes: r.continuacoes,
    modo: 'unico'
  };
}

/**
 * Estado de completude por aula — da sessão ou, quando a sessão foi perdida (ou o
 * cliente caiu no meio da geração), do projeto.json gravado em disco.
 * @param {Object} sess
 * @returns {Object<string, Object>} Mapa `"01" → { estado, palavras, ... }`; vazio se não houver nada.
 * @example
 * estadoAulasAtual(sess); // { '01': { estado: 'completa', palavras: 1820 } }
 */
function estadoAulasAtual(sess) {
  let estados = sess?.estadoAulas;
  if (!estados && (sess?.config?.nome || sess?.config?.pastaProjeto)) {
    try {
      estados = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'projeto.json'), 'utf-8')).estadoAulas;
    } catch { /* sem projeto.json: nenhuma aula marcada */ }
  }
  return estados || {};
}

/**
 * Lista de aulas (1-based) cujo conteúdo está marcado incompleto — vem da sessão
 * ou, quando a sessão foi perdida, do projeto.json. Estado ausente = completa.
 * @param {Object} sess
 * @returns {number[]}
 */
function aulasIncompletas(sess) {
  return Object.entries(estadoAulasAtual(sess))
    .filter(([, v]) => v?.estado === 'incompleta')
    .map(([k]) => Number(k))
    .sort((a, b) => a - b);
}

/**
 * "?aulas=3,5" → Set de índices 0-based (null = todas as aulas).
 * @param {string} valor - Parâmetro de query `aulas`.
 * @param {number} total - Total de aulas.
 * @returns {?Set<number>}
 */
function parseAulasAlvo(valor, total) {
  if (!valor) return null;
  const nums = String(valor).split(',').map(x => parseInt(x, 10)).filter(n => n >= 1 && n <= total);
  return nums.length ? new Set(nums.map(n => n - 1)) : null;
}

// ── GET /api/conteudo (SSE) ─────────────────────────────────────────────────
// Gera, para cada aula, um arquivo de conteúdo independente (Ajustes 1, 3 e 4
// de alinhamento e consciência sequencial) e persiste em saídas/<curso>/aulaNN_conteudo.docx.
// `?aulas=3,5` regenera só essas aulas (as demais são preservadas) — usado para
// refazer aulas marcadas incompletas. Uma aula incompleta nunca é gravada como
// pronta: o texto parcial vai para aulaNN_conteudo.partial.txt e a Etapa 5 fica
// bloqueada (evento `done` traz `incompletas`; rotas dependentes respondem erro).
// `?preview=1&aulaIdx=N` simula uma aula sem persistir nada: usa o plano de aulas como
// está (nunca replaneja, para o índice N continuar valendo o que o modal mostrou) e
// responde `error` se N estiver fora do intervalo ou se não houver plano.
app.get('/api/conteudo', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'conteúdo das aulas')) return;
  if (barrarEtapaEmCurso(sess, res, 'conteúdo das aulas')) return;
  // Sessão sem curso configurado: ou a Etapa 1 nunca foi feita, ou o servidor reiniciou e
  // perdeu a sessão (ela vive só em memória). Sem esta recusa a reconexão automática do
  // cliente cairia em planLessons com config vazia, planejando e gerando um curso novo.
  if (!temProjeto(sess)) {
    if (!res.headersSent) sseHeaders(res);
    send(res, {
      type: 'error',
      message: 'A sessão do curso não está mais ativa (o servidor pode ter sido reiniciado). Recarregue a página e reabra o projeto para continuar de onde parou.',
      semProjeto: true
    });
    return res.end();
  }
  if (exigePesquisaModulos(sess)) {
    return sseError(res, 'Antes de gerar o conteúdo, faça a pesquisa por módulo (ou escolha "gerar sem pesquisa por módulo").');
  }
  sseHeaders(res);
  const client = clientAbort(res);
  // Rota mais longa do sistema (um curso de 20 aulas fica aberto por dezenas de
  // minutos): sem ping periódico a conexão pode cair por inatividade.
  const pararPing = heartbeatSSE(res);
  const abertaEm = Date.now();
  const { nome, nivel, publico, duracao, modalidade, objetivos, carga } = sess.config;
  const numAulasEsperado = Math.max(1, Math.round((Number(carga) * 60) / Number(duracao)));

  send(res, { type: 'progress', message: 'Analisando os objetivos das aulas do curso...' });

  // Memória persistente consultada para fundamentar o conteúdo.
  const ementa = sess.ementa || readMemory(sess, 'ementa');
  const planoEnsino = sess.planoEnsino || readMemory(sess, 'plano_de_ensino');
  const planoAula = sess.planoAula || readMemory(sess, 'plano_de_aula');

  const preview = req.query.preview === '1';

  try {
    // `numAulasEsperado` é alvo exato (ver `planLessons`), mas um plano MAIOR que
    // ele não é replanejado aqui: a Etapa 4 já gravou o manifesto e os
    // `plano_aula{NN}.txt`, e replanejar nesta etapa os invalidaria em silêncio —
    // trocaria um defeito invisível por outro. Replanejar também nunca converge,
    // gasta uma chamada de LLM por requisição e, como planLessons é
    // não-determinístico, muda os índices entre o modal de seleção e esta
    // requisição. O preview nunca replaneja, pelo mesmo motivo. O que se faz é
    // avisar e apontar a Etapa 4.
    let aulas;
    if (sess.aulas?.length >= numAulasEsperado) {
      aulas = sess.aulas;
      if (aulas.length > numAulasEsperado) {
        send(res, {
          type: 'warning',
          text: `O plano de aulas tem ${aulas.length} aula(s) para um curso de ${numAulasEsperado} — a carga horária não fecha. Refaça a Etapa 4 para corrigir; o conteúdo será gerado com o plano atual.`
        });
      }
    } else if (preview) {
      if (!sess.aulas?.length) {
        send(res, { type: 'error', message: 'O plano de aulas ainda não foi gerado — conclua a Etapa 4 antes de pré-visualizar.' });
        return;
      }
      aulas = sess.aulas;
    } else {
      const planejado = await planLessons(sess, planoEnsino, msg => send(res, { type: 'progress', message: msg }), client.signal);
      aulas = planejado.aulas;
      // Aqui a divergência avisa mas não interrompe: parar a Etapa 5 por causa
      // dela deixaria o usuário sem conteúdo E sem caminho, porque a decisão
      // (refazer a divisão, ou ajustar os temas) pertence à Etapa 4.
      if (planejado.divergencia) {
        send(res, {
          type: 'warning',
          text: `A divisão do curso ficou em ${planejado.divergencia.obtido} aula(s) para um curso de ${planejado.divergencia.esperado}. Refaça a Etapa 4 para corrigir a grade.`
        });
      }
    }
    sess.aulas = aulas;

    // Enforcement: se o LLM retornou MENOS aulas que numAulasEsperado, expande mecanicamente
    // para garantir que todos os arquivos sejam criados. Não corta quando retorna mais —
    // a fórmula é estimativa mínima e aulas extras têm conteúdo válido.
    if (aulas.length < numAulasEsperado && aulas.length > 0) {
      logger.warn(`[conteudo] Expandindo de ${aulas.length} para ${numAulasEsperado} aulas por subdivisão mecânica.`);
      while (aulas.length < numAulasEsperado) {
        const iMaior = aulas.reduce((best, a, i, arr) =>
          (a.objetivos || '').length > (arr[best].objetivos || '').length ? i : best, 0);
        const mae = aulas[iMaior];
        aulas.splice(iMaior, 1,
          { ...mae, titulo: `${mae.titulo} (Parte 1)` },
          { ...mae, titulo: `${mae.titulo} (Parte 2)`, objetivos: `Continuação e aprofundamento de: ${mae.titulo}` }
        );
      }
      sess.aulas = aulas;
      send(res, { type: 'progress', message: `Ajuste: ${aulas.length} aula(s) definida(s) para geração de conteúdo.` });
    }

    let alvo = parseAulasAlvo(req.query.aulas, aulas.length);
    const refazer = req.query.refazer === '1';
    // Restaura estadoAulas do projeto.json após restart do servidor (sessão em memória vazia).
    if (!preview && !refazer && (!sess.estadoAulas || !Object.keys(sess.estadoAulas).length) && sess.config?.nome) {
      try {
        const proj = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'projeto.json'), 'utf-8'));
        if (proj.estadoAulas) sess.estadoAulas = proj.estadoAulas;
      } catch {}
    }
    if (!preview && alvo) restoreConteudoPorAula(sess); // preserva o conteúdo já gravado das demais aulas
    if (preview) {
      // Índice fora do intervalo nunca vira aula 1 em silêncio: significa que a lista
      // mudou desde que o modal a exibiu, e o usuário precisa escolher de novo.
      const bruto = req.query.aulaIdx;
      let aulaIdx = 0;
      if (bruto !== undefined && bruto !== '') {
        aulaIdx = parseInt(bruto, 10);
        if (!Number.isInteger(aulaIdx) || aulaIdx < 0 || aulaIdx >= aulas.length) {
          send(res, {
            type: 'error',
            message: `A aula escolhida não existe mais no plano (${aulas.length} aula(s) disponível(is)). Abra a seleção de novo e escolha outra aula.`
          });
          return;
        }
      }
      alvo = new Set([aulaIdx]); // preview: apenas a aula escolhida, sem persistência
    }
    if (refazer) sess.estadoAulas = {};
    sess.estadoAulas = sess.estadoAulas || {};
    // Dimensionado POR OBJETIVO, não pela duração: o roteiro cria uma seção por
    // objetivo de aprendizagem. Teto, piso e fator de nível são aplicados por
    // `metaDeProsa()` (`orcamento-etapa5.js`), que é onde a invariante do
    // orçamento vive e pode ser executada por teste. A meta é só da PROSA.
    const exemplos = exemplosDaConfig(sess);
    const metaPalavrasObjetivo = metaDeProsa({ nivel, exemplos: exemplos.quantidade });
    // Síntese e quadro sinótico não carregam artefato de exemplo, então o peso
    // delas se aplica à capacidade da chamada SEM a reserva dos artefatos —
    // senão os exemplos das seções de objetivo encurtariam as duas seções que
    // não têm exemplo nenhum.
    const metaPalavrasConsolidacao = metaDeProsa({ nivel, exemplos: 0 });
    send(res, {
      type: 'progress',
      message: alvo
        ? `Regenerando ${alvo.size} aula(s): ${[...alvo].map(n => n + 1).join(', ')}...`
        : `${aulas.length} aula(s) identificada(s). Gerando conteúdo técnico de cada uma...`
    });

    // Até 2 aulas ao mesmo tempo (CONTEUDO_PARALELISMO, padrão 1). Com 2 aulas em
    // paralelo os tokens delas se misturariam na tela: só o progresso é enviado e o
    // texto completo chega no evento `done`. O limite de taxa é tratado por
    // comRateLimit (espera adaptativa) e por CONTEUDO_PAUSA_MS (pausa fixa entre aulas).
    const paralelismo = Math.min(2, Math.max(1, parseInt(process.env.CONTEUDO_PARALELISMO, 10) || 1));
    const CONTEUDO_PAUSA_MS = Number(process.env.CONTEUDO_PAUSA_MS ?? 2000);
    const resAula = paralelismo > 1
      ? { write: (dados) => { if (!dados.includes('"type":"token"')) res.write(dados); } }
      : res;
    if (paralelismo > 1) send(res, { type: 'progress', message: `Gerando até ${paralelismo} aulas em paralelo (o texto aparece ao final).` });

    const resultados = new Array(aulas.length); // { heading, texto, entrada } por aula
    // Uma instância por geração: a meta é a mesma para todas as aulas, então o
    // aviso vale uma vez — repetido a cada aula, deixaria de ser lido.
    const avisarMetaDesalinhada = conteudoSecoes.criarAvisoDeMetaDesalinhada();
    const puladas = [];
    let proximo = 0;
    let falha = null;

    const processar = async (i) => {
      const aula = aulas[i];
      const titulo = aula.titulo || `Aula ${i + 1}`;
      const numero = String(i + 1).padStart(2, '0');
      const heading = `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${titulo}\n\n`;
      const entradaBase = { titulo, modulo: aula.modulo || '', objetivos: aula.objetivos || '' };

      if (alvo && !alvo.has(i)) {
        const existente = sess.conteudoPorAula?.[i] || { ...entradaBase, texto: readMemory(sess, `aula${numero}_conteudo`) };
        resultados[i] = { heading, texto: existente.texto || '', entrada: existente };
        return;
      }

      // Retomada: aula já completa (e com a mesma definição) não é refeita, a menos
      // que o usuário peça "refazer tudo" (?refazer=1).
      if (!preview && !alvo && !refazer && aulaJaCompleta(sess, aula, i)) {
        const texto = readMemory(sess, `aula${numero}_conteudo`);
        puladas.push(i + 1);
        send(res, { type: 'progress', message: `Aula ${i + 1} (${titulo}) já está completa — mantida. Use "Refazer tudo" para regenerar.` });
        resultados[i] = { heading, texto, entrada: { ...entradaBase, texto } };
        return;
      }

      if (client.disconnected) return;
      // A aula existe e não foi pulada: se a causa é o dimensionamento, diga em
      // números, antes de gastar a chamada.
      if (!preview && !refazer) {
        const motivo = motivoDeRefazerPorDimensionamento(sess, i);
        if (motivo) send(res, { type: 'warning', text: motivo });
      }
      observabilidade.definirContexto({ aula: i + 1 });
      governanca.aplicarDegradacao(sess); // perfil só muda entre aulas
      // Regenerar de propósito (aulas alvo ou "refazer") desfaz um "pular" anterior.
      if ((alvo && alvo.has(i)) || refazer) governanca.limparPulada(sess, `aula ${i + 1}`);
      if (governanca.unidadePulada(sess, `aula ${i + 1}`)) {
        if (!preview) sess.estadoAulas[numero] = sess.estadoAulas[numero] || { estado: 'incompleta', motivos: ['pulada por decisão do usuário após o disjuntor'], geradoEm: new Date().toISOString() };
        send(res, { type: 'warning', text: `Aula ${i + 1} pulada por decisão do usuário — continua INCOMPLETA. Regenere a aula para concluí-la.` });
        resultados[i] = { heading, texto: '', entrada: { ...entradaBase, texto: '' } };
        return;
      }

      send(res, { type: 'progress', message: `Gerando aula ${i + 1} de ${aulas.length}: ${titulo}` });
      send(resAula, { type: 'token', text: heading });

      // Ajuste 1 — referência ao trecho ESPECÍFICO desta aula no plano de aula
      // (nunca o início genérico do texto integral).
      const planoAulaTrecho = extractLessonBlock(planoAula, i);
      // Ajuste 3 — mapa enxuto (título + objetivos) das demais aulas.
      const lessonSummaries = skills.summarizeLessons(aulas, { excludeIndex: i });

      // Dossiê de fontes DESTA aula (achados do módulo + gerais mais próximos), com IDs [F#] locais.
      const dossie = dossieDaAula(sess, aula, aulas);
      const ctxSkill = {
        nome, duracao, nivel, publico, modalidade, aula, index: i, total: aulas.length,
        ementa, planoAulaTrecho, lessonSummaries, objetivosCurso: objetivos,
        metodologia: getMetodologia(sess), bnccContext: buildPedagogicalContext(sess),
        proporcaoTeoricoPratico: sess.config.proporcaoTeoricoPratico,
        preRequisitos: sess.config.preRequisitos,
        orientacoes: sess.config.orientacoes,
        pesquisaBloco: blocoPesquisa(dossie, true),
        pesquisaDossie: blocoPesquisa(dossie, false)
      };

      let resultado = null;
      try {
        // A unidade de trabalho mede o custo real da aula contra a estimativa (gatilho de custo do disjuntor).
        resultado = await governanca.emUnidade(sess, { etapa: 'conteudo', tipo: 'aula', numero: i + 1, estimativaBaseUsd: estimativaDaAula(sess) }, async () => {
          let r = null;
          if (conteudoModo() === 'secoes') {
            r = await gerarAulaPorSecoes({ res: resAula, sess, client, ctxSkill, aula, metaPalavrasObjetivo, metaPalavrasConsolidacao, exemplos, preview });
            // O aviso de desistência é emitido dentro de gerarAulaPorSecoes, que é
            // quem conhece a causa (JSON inválido x objetivos demais).
          }
          return r || gerarAulaPassadaUnica({ res: resAula, sess, client, ctxSkill, metaPalavrasObjetivo });
        });
      } catch (err) {
        if (!preview && err?.code === 'DISJUNTOR_DISPARADO') {
          sess.estadoAulas[numero] = { estado: 'incompleta', motivos: [`disjuntor: ${err.detalhes?.motivo}`], geradoEm: new Date().toISOString() };
          saveProject(sess);
        }
        if (client.disconnected) {
          // O tempo decorrido distingue queda por inatividade de queda imediata e é a
          // pista principal se o problema reaparecer apesar do heartbeat.
          logger.warn(`[sse] cliente desconectou durante a geração da aula ${i + 1} após ${Math.round((Date.now() - abertaEm) / 1000)}s de rota aberta — interrompendo /api/conteudo`);
          return;
        }
        if (err instanceof OpenAI.APIUserAbortError) {
          send(res, { type: 'error', message: `Tempo limite excedido ao gerar a aula ${i + 1}: ${titulo}. Tente novamente.` });
          err.alreadyReported = true;
        }
        throw err;
      }
      if (client.disconnected) return;

      let { texto } = resultado;
      const { estado } = resultado;
      // Fundamentação: verificação mecânica das citações e referências autoritativas
      // (URL e título do dossiê, só das fontes citadas). Sem pesquisa: sem [F#] nem referências.
      let citacoes = null;
      if (estado !== 'incompleta') {
        if (dossie.modo === 'web') {
          citacoes = fundamentacao.verificarCitacoes(texto, dossie.fontes);
          texto = fundamentacao.substituirReferencias(texto, dossie.fontes, citacoes.usadas);
        } else if (dossie.modo === 'sem_web') {
          texto = fundamentacao.limparParaMidia(texto);
        }
      }
      if (!preview) {
        sess.estadoAulas[numero] = {
          estado, modo: resultado.modo, palavras: resultado.palavras, finishReason: resultado.finishReason,
          completionTokens: resultado.completionTokens, continuacoes: resultado.continuacoes, motivos: resultado.motivos,
          secoes: resultado.secoes?.map(s => ({ titulo: s.titulo, palavras: conteudoSecoes.contarPalavras(s.texto), meta: s.meta })),
          dossie: dossie.modo === 'nenhum' ? undefined : { modo: dossie.modo, fontes: dossie.fontes },
          citacoes: citacoes || undefined,
          assinatura: assinaturaAula(sess, aula),
          dimensionamento: dimensionamentoAula(sess),
          geradoEm: new Date().toISOString()
        };
        const partialPath = path.join(courseScrDir(sess), `aula${numero}_conteudo.partial.txt`);

        if (estado === 'incompleta') {
          // Nunca vai para o .txt/.docx oficial: só para o arquivo parcial.
          fs.writeFileSync(partialPath, texto, 'utf-8');
          saveProject(sess);
          send(res, { type: 'warning', text: `Aula ${i + 1} INCOMPLETA (${resultado.motivos.join('; ')}). O texto parcial foi salvo em aula${numero}_conteudo.partial.txt — regenere a aula para avançar.` });
        } else {
          fs.rmSync(partialPath, { force: true });
          // Persiste o conteúdo desta aula como arquivo independente.
          const fontesCitadas = citacoes ? dossie.fontes.filter(f => citacoes.usadas.includes(f.id)).map(f => ({ url: f.url, title: `${f.id} — ${f.titulo}` })) : [];
          await persistStage(sess, `aula${numero}_conteudo`, `Conteúdo — Aula ${i + 1}: ${titulo}`, texto, fontesCitadas);
          saveProject(sess); // persiste estadoAulas incrementalmente para sobreviver a restarts
          if (citacoes) {
            // Falhas de citação vão para o relatório/aviso, sem bloquear a gravação.
            if (citacoes.idsInvalidos.length) send(res, { type: 'warning', text: `Aula ${i + 1} cita fonte(s) inexistente(s) no dossiê: ${citacoes.idsInvalidos.map(id => `[${id}]`).join(', ')}.` });
            if (!citacoes.minimoAtingido) send(res, { type: 'warning', text: `Aula ${i + 1} cita ${citacoes.distintas} fonte(s) distinta(s) — o esperado é ao menos 2.` });
            if (citacoes.numerosSemCitacao) send(res, { type: 'warning', text: `Aula ${i + 1}: ${citacoes.numerosSemCitacao} trecho(s) com dado numérico sem citação [F#].` });
          }
          if (estado === 'curta') {
            send(res, { type: 'warning', text: `Aula ${i + 1} ficou curta (${resultado.palavras} palavras; seções abaixo da meta: ${resultado.curtas.join(', ')}).` });
          }
          // Maioria das seções curta não é azar de redação: é meta fora de alcance.
          const avisoMeta = avisarMetaDesalinhada({
            totalSecoes: resultado.secoes?.length || 0, curtas: resultado.curtas?.length || 0, aula: i + 1
          });
          if (avisoMeta) {
            logger.warn(`[conteudo] ${avisoMeta}`);
            send(res, { type: 'warning', text: avisoMeta });
          }
        }
        registrarGeracaoAula(sess, {
          aula: i + 1, estado, modo: resultado.modo, finishReason: resultado.finishReason,
          completionTokens: resultado.completionTokens, palavras: resultado.palavras, continuacoes: resultado.continuacoes,
          citacoes: citacoes ? { distintas: citacoes.distintas, idsInvalidos: citacoes.idsInvalidos.length, numerosSemCitacao: citacoes.numerosSemCitacao } : undefined
        });
      }

      resultados[i] = { heading, texto, entrada: { ...entradaBase, texto } };
    };

    const trabalhador = async () => {
      while (!falha && !client.disconnected) {
        const i = proximo++;
        if (i >= aulas.length) return;
        try {
          await processar(i);
          if (CONTEUDO_PAUSA_MS > 0 && !client.disconnected && proximo < aulas.length)
            await new Promise(r => setTimeout(r, CONTEUDO_PAUSA_MS));
        } catch (err) {
          falha = falha || err;
          return;
        }
      }
    };
    await Promise.all(Array.from({ length: paralelismo }, trabalhador));
    if (client.disconnected) return;
    if (falha) throw falha;

    if (preview) {
      const previewIdx = [...alvo][0] ?? 0;
      // Libera o disjuntor como no fim da geração completa: o preview atingiu o objetivo
      // da rodada e não deve bloquear a geração seguinte.
      if (sess.uso?.disjuntor) { sess.uso.disjuntor = null; governanca.gravarUso(sess); }
      governanca.limparLiberadas(sess); // a liberação por unidade vale só para a rodada
      send(res, { type: 'done', preview: true, fullText: resultados[previewIdx]?.texto ?? '' });
      return;
    }

    let fullText = '';
    const conteudoPorAula = []; // { titulo, modulo, objetivos, texto }
    aulas.forEach((_, i) => {
      fullText += resultados[i].heading + resultados[i].texto;
      conteudoPorAula.push(resultados[i].entrada);
    });

    sess.conteudo = fullText;
    sess.conteudoPorAula = conteudoPorAula;
    saveProject(sess);
    // Libera disjuntor ao concluir geração: o objetivo foi atingido; não deve bloquear rodadas futuras.
    if (sess.uso?.disjuntor) { sess.uso.disjuntor = null; governanca.gravarUso(sess); }
    governanca.limparLiberadas(sess); // a liberação por unidade vale só para a rodada

    const incompletas = aulasIncompletas(sess);
    const estadoAulas = Object.fromEntries(Object.entries(sess.estadoAulas).map(([k, v]) => [k, { estado: v.estado, palavras: v.palavras }]));
    send(res, { type: 'progress', message: 'Concluído' });
    send(res, { type: 'done', fullText, estadoAulas, incompletas, puladas });
  } catch (err) {
    logger.error(err);
    if (!err.alreadyReported) {
      send(res, { type: 'error', message: err.message || 'Erro ao gerar conteúdo' });
    }
  } finally {
    pararPing();
    res.end();
  }
});

// ── POST /api/conteudo/preview/aprovar ──────────────────────────────────────
// Registra a aprovação de uma pré-visualização de aula pelo usuário:
// grava o texto de exemplo em scr/preview_aprovado.txt e persiste o estado em projeto.json.
app.post('/api/conteudo/preview/aprovar', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSemProjetoJson(sess, res)) return;
  const { textoPreview = '' } = req.body;
  sess.previewAprovado = {
    aprovadoEm: new Date().toISOString(),
    orientacoes: sess.config.orientacoes || ''
  };
  try {
    fs.writeFileSync(path.join(courseScrDir(sess), 'preview_aprovado.txt'), textoPreview, 'utf-8');
  } catch (err) {
    logger.error('[preview/aprovar] Erro ao gravar preview_aprovado.txt:', err.message);
  }
  saveProject(sess);
  res.json({ ok: true });
});

// ── GET /api/sessao — há projeto nesta sessão do servidor? ─────────────────
// A sessão vive só em memória: reiniciar o servidor a esvazia, e a página aberta
// continua mostrando o formulário preenchido. Sem esta consulta o usuário só
// descobre ao ver o resultado — um curso inventado pelo modelo.
app.get('/api/sessao', (req, res) => {
  const sess = getSession(req, res);
  res.json({
    configurado: temProjeto(sess),
    nome: sess.config?.nome || null,
    pastaProjeto: sess.config?.pastaProjeto || null
  });
});

// ── GET /api/tokens — contador global + histórico persistido do projeto ────
app.get('/api/tokens', (req, res) => {
  const sess = getSession(req, res);
  const projeto = (sess.config?.nome || sess.config?.pastaProjeto) ? readTokenUsage(sess) : null;
  res.json({ ...tokenUsage, ...(projeto ? { projeto } : {}) });
});

// ── GET /api/consumo — tokens por modelo e valor em US$ pela tabela de preços ─
// Valor recalculado na hora com config/precos-modelos.json, conciliado com o gasto registrado.
app.get('/api/consumo', (req, res) => {
  const sess = getSession(req, res);
  res.json(custo.relatorioDeConsumo(governanca.consumoDe(sess), undefined, custo.carregarCambio()));
});

/**
 * Migra projetos legados (arquivos planos em saídas/{slug}/) para saídas/{slug}/scr/
 * @param {string} slug - Pasta do curso em `saídas/`.
 */
function migrarSeNecessario(slug) {
  const legacyDir = path.join(SAIDAS_ROOT, slug);
  const scrDir = path.join(SAIDAS_ROOT, slug, 'scr');
  const legacyProjetoPath = path.join(legacyDir, 'projeto.json');
  if (!fs.existsSync(legacyProjetoPath)) return;
  if (fs.existsSync(path.join(scrDir, 'projeto.json'))) return; // já migrado
  try {
    fs.mkdirSync(scrDir, { recursive: true });
    const files = fs.readdirSync(legacyDir);
    for (const file of files) {
      if (file.endsWith('.txt') || file === 'projeto.json') {
        fs.renameSync(path.join(legacyDir, file), path.join(scrDir, file));
      }
    }
    logger.info(`[migração] Projeto "${slug}" migrado para estrutura /scr`);
  } catch (err) {
    logger.error(`[migração] Erro ao migrar "${slug}":`, err.message);
  }
}

// Rótulos conhecidos para os arquivos gerados pelo pipeline (ver persistStage).
const ARQUIVO_LABELS = {
  ementa: 'Ementa',
  pesquisa: 'Pesquisa Web',
  pesquisa_modulos: 'Pesquisa por Módulo',
  plano_de_ensino: 'Plano de Ensino',
  plano_de_aula: 'Plano de Aula',
  revisao_qualidade: 'Revisão de Qualidade',
  relatorio_qualidade: 'Relatório Técnico-Pedagógico',
  ppc_completo: 'Projeto Pedagógico de Curso',
  conteudo_final: 'Conteúdo Final',
};

/**
 * Escaneia de verdade os arquivos presentes na pasta do projeto (raiz + /scr),
 * em vez de confiar no campo "stages" do projeto.json, que pode estar
 * desatualizado em relação ao que realmente existe em disco.
 * @param {string} baseDir - Pasta raiz do projeto.
 * @returns {string[]} Nomes dos arquivos encontrados.
 */
function listarArquivosDoProjeto(baseDir) {
  const vistos = new Set();
  const arquivos = [];

  const addFromDir = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (ext !== '.docx' && ext !== '.txt') continue;
      const baseName = path.basename(entry.name, ext);
      if (vistos.has(baseName)) continue;

      const aulaMatch = baseName.match(/^aula(\d{2})_conteudo$/);
      const rotulo = aulaMatch ? `Aula ${Number(aulaMatch[1])}` : ARQUIVO_LABELS[baseName];
      if (!rotulo) continue; // ignora arquivos não reconhecidos (ex.: exports avulsos)

      vistos.add(baseName);
      arquivos.push({ baseName, rotulo });
    }
  };

  addFromDir(baseDir);
  addFromDir(path.join(baseDir, 'scr'));
  arquivos.sort((a, b) => a.baseName.localeCompare(b.baseName));
  return arquivos;
}

// ── POST /api/carregar-projeto — reconstrói sessão a partir do disco ─────────
app.post('/api/carregar-projeto', (req, res) => {
  const sess = getSession(req, res);
  const { pasta } = req.body || {};
  if (!pasta?.trim()) return res.status(400).json({ error: 'pasta obrigatória' });

  const baseDir = path.resolve(pasta.trim());
  if (!fs.existsSync(baseDir)) return res.status(404).json({ error: 'Pasta não encontrada' });
  {
    const v = validarPastaProjeto(baseDir);
    if (!v.ok) return res.status(400).json({ error: v.erro });
    logger.info(`[carregar-projeto] pasta aceita: ${baseDir}`);
  }

  // Migração legada apenas para projetos dentro de saídas/ (estrutura antiga
  // sem /scr, anterior à introdução de pastaProjeto).
  const slugLegado = path.basename(baseDir);
  if (path.dirname(baseDir) === SAIDAS_ROOT) migrarSeNecessario(slugLegado);

  const camposFaltantes = [];
  const etapasCarregadas = [];
  let stages = {};

  const projetoPath = path.join(baseDir, 'scr', 'projeto.json');
  let projetoJson = null;
  let avisoCorrompido = null;
  let backupCorrompido = null;
  if (fs.existsSync(projetoPath)) {
    try {
      projetoJson = JSON.parse(fs.readFileSync(projetoPath, 'utf-8'));
    } catch {
      // projeto.json inválido: trata como ausente (fluxo legado, lê os .txt),
      // preservando o arquivo ruim como .bak para não perder nada.
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const bakPath = `${projetoPath}.corrompido-${ts}.bak`;
      try {
        fs.renameSync(projetoPath, bakPath);
        backupCorrompido = path.basename(bakPath);
      } catch (err) {
        logger.warn(`[carregar-projeto] Não foi possível preservar o projeto.json corrompido: ${err.message}`);
      }
      avisoCorrompido = backupCorrompido
        ? `projeto.json corrompido — preservado como ${backupCorrompido}; campos estruturados (BNCC, metodologia) precisam ser revistos`
        : 'projeto.json corrompido — campos estruturados (BNCC, metodologia) precisam ser revistos';
    }
  }
  if (projetoJson) {
    const p = projetoJson;
    sess.config = p.config || {};
    sess.bncc = p.bncc || { ativo: false, publico: null, nivel: null, itens: [] };
    sess.metodologia = p.metodologia || '';
    sess.aulas = p.aulas || [];
    sess.inputs = p.inputs || {};
    sess.estadoAulas = p.estadoAulas || {};
    sess.previewAprovado = p.previewAprovado || null;
    sess.custoProjetoUsd = p.custoProjetoUsd || 0;
    sess.uso = null; // não herda o gasto/perfil de outro projeto da mesma sessão
    // Corrige pastaProjeto ANTES de carregarUso — que chama courseScrDir e
    // precisa do caminho atual, não do caminho gravado em outro ambiente.
    sess.config.pastaProjeto = baseDir;
    governanca.carregarUso(sess);
    stages = p.stages || {};
  } else {
    // legado (ou projeto.json corrompido, já preservado como .bak acima):
    // infere config pelo nome da pasta
    sess.config = { nome: slugLegado.replace(/_/g, ' ') };
    camposFaltantes.push('bncc', 'metodologia', 'aulas');
  }

  // A pasta que o usuário acabou de selecionar É a pastaProjeto a partir de
  // agora, independentemente do que estava (ou não) gravado no projeto.json —
  // torna o carregamento autocurativo para projetos afetados por pastaProjeto
  // vazia (ver fix-pastaprojeto-persist-on-config).
  sess.config.pastaProjeto = baseDir;

  // Carrega campos textuais via readMemory
  const textuais = [
    ['ementa', 'ementa'],
    ['pesquisa', 'pesquisa'],
    ['planoEnsino', 'plano_de_ensino'],
    ['planoAula', 'plano_de_aula'],
    ['revisaoQualidade', 'revisao_qualidade'],
    ['relatorioQualidade', 'relatorio_qualidade'],
  ];
  for (const [sessField, baseName] of textuais) {
    const txt = readMemory(sess, baseName);
    if (txt) { sess[sessField] = txt; etapasCarregadas.push(baseName); }
  }

  // pesquisa.json (resultado estruturado da Etapa 2); ausente em projetos
  // antigos → status 'legado' (fluxo antigo continua funcionando).
  sess.pesquisaMeta = lerPesquisaMeta(sess);

  // tasks 8.1-8.3: catalogo_temas.json (Etapa 2.5); ausente = null, sem erro.
  try {
    const catalogoPath = path.join(scrPath(sess), 'catalogo_temas.json');
    if (fs.existsSync(catalogoPath)) {
      sess.catalogoTemas = JSON.parse(fs.readFileSync(catalogoPath, 'utf-8'));
    } else {
      sess.catalogoTemas = null;
    }
  } catch {
    sess.catalogoTemas = null;
  }

  // Autocura: projeto.json com "aulas": [] mas conteúdo já gerado em disco —
  // reconstrói sess.aulas a partir dos próprios arquivos aula{NN}_conteudo.txt.
  if (!sess.aulas?.length) {
    const reconstruidas = reconstruirAulasApartirDosArquivos(sess);
    if (reconstruidas.length) {
      logger.warn(`[carregar-projeto] "aulas" vazio em projeto.json para "${sess.config?.nome}" — reconstruído a partir de ${reconstruidas.length} arquivo(s) em disco.`);
      sess.aulas = reconstruidas;
      saveProject(sess);
    }
  }

  // Carrega conteudo por aula
  if (sess.aulas?.length) {
    sess.conteudoPorAula = sess.aulas.map((aula, i) => {
      const idx = String(i + 1).padStart(2, '0');
      const texto = readMemory(sess, `aula${idx}_conteudo`);
      if (texto) etapasCarregadas.push(`aula${idx}_conteudo`);
      return { ...aula, texto };
    });
  }

  // Reconstrói sess.conteudo a partir dos arquivos individuais de aula (conteudo.txt não é mais gerado)
  if (!sess.conteudo && sess.conteudoPorAula?.length) {
    sess.conteudo = consolidarConteudoDasAulas(sess.conteudoPorAula);
  }

  const arquivos = listarArquivosDoProjeto(baseDir);

  res.json({ ok: true, ...(avisoCorrompido ? { aviso: avisoCorrompido, ...(backupCorrompido ? { backup: backupCorrompido } : {}) } : {}), etapasCarregadas, camposFaltantes, stages, pesquisaMeta: sess.pesquisaMeta || null, estadoAulas: sess.estadoAulas || {}, arquivos, nome: sess.config?.nome, config: sess.config, metodologia: getMetodologia(sess), inputs: sess.inputs || {}, catalogoTemas: sess.catalogoTemas || null, previewAprovado: sess.previewAprovado || null });
});

// ── POST /api/importar — detecta stage de um .docx enviado pelo usuário ──────
const STAGES_FIXOS = {
  'metodologia': { sessField: 'metodologia', label: 'Metodologia Pedagógica' },
  'ementa': { sessField: 'ementa', label: 'Ementa do Curso' },
  'pesquisa': { sessField: 'pesquisa', label: 'Pesquisa Web' },
  'plano_de_ensino': { sessField: 'planoEnsino', label: 'Plano de Ensino' },
  'plano_de_aula': { sessField: 'planoAula', label: 'Plano de Aula' },
  'revisao_qualidade': { sessField: 'revisaoQualidade', label: 'Revisão de Qualidade' },
  'relatorio_qualidade': { sessField: 'relatorioQualidade', label: 'Análise de Qualidade' },
  'ppc_completo': { sessField: null, label: 'PPC Completo' },
};

/**
 * Identifica a que etapa pertence um .docx importado, pelo nome do arquivo ou pelo
 * primeiro título (H1) do documento.
 * @param {string} filename
 * @param {string} firstH1
 * @param {Object} sess
 * @returns {?{stage: string, titulo: (string|undefined), detectadoPor: string}} Etapa detectada, ou `null`.
 */
function detectStage(filename, firstH1, sess) {
  // 1. Pelo nome do arquivo
  const base = path.basename(filename, '.docx');
  if (STAGES_FIXOS[base]) return { stage: base, detectadoPor: 'nome' };
  // aula03_conteudo → aula03_conteudo
  if (/^aula\d{2}_conteudo$/.test(base)) return { stage: base, detectadoPor: 'nome' };
  // roteiro03 → roteiro03 (Etapa 9 — Roteiros de vídeo)
  if (/^roteiro\d{2}$/.test(base)) return { stage: base, detectadoPor: 'nome' };
  // roteiroAvatar03 → roteiroAvatar03 (Etapa 10 — Vídeo com avatar)
  if (/^roteiroAvatar\d{2}$/.test(base)) return { stage: base, detectadoPor: 'nome' };
  // O export gera "<nome_do_curso>_<stage>.docx" — casa pelo sufixo _<stage>
  const baseLower = base.toLowerCase();
  for (const key of Object.keys(STAGES_FIXOS)) {
    if (baseLower.endsWith('_' + key)) return { stage: key, detectadoPor: 'nome' };
  }
  const mAula = baseLower.match(/_(aula\d{2}_conteudo)$/);
  if (mAula) return { stage: mAula[1], detectadoPor: 'nome' };

  // 2. Pelo título H1
  if (firstH1 && sess.aulas?.length) {
    const titulo = firstH1.replace(/^#+\s*/, '').replace(/^Aula\s+\d+\s*[—\-:]\s*/i, '').trim().toLowerCase();
    const match = sess.aulas.findIndex(a => a.titulo.toLowerCase().includes(titulo) || titulo.includes(a.titulo.toLowerCase()));
    if (match !== -1) {
      const idx = String(match + 1).padStart(2, '0');
      return { stage: `aula${idx}_conteudo`, titulo: sess.aulas[match].titulo, detectadoPor: 'titulo' };
    }
  }
  return null;
}

app.post('/api/importar', upload.single('arquivo'), async (req, res) => {
  const sess = getSession(req, res);
  if (!req.file) return res.status(400).json({ error: 'Arquivo ausente' });
  if (!req.file.originalname.toLowerCase().endsWith('.docx'))
    return res.status(400).json({ error: 'Apenas arquivos .docx são aceitos' });

  let texto = '';
  try {
    const result = await mammoth.extractRawText({ buffer: req.file.buffer });
    texto = result.value.trim();
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao processar .docx: ' + err.message });
  }

  const firstH1 = texto.split('\n').find(l => l.trim());
  const detected = detectStage(req.file.originalname, firstH1, sess);

  if (!detected) {
    // Retorna candidatos para seleção manual
    const candidatos = Object.entries(STAGES_FIXOS).map(([s, v]) => ({ stage: s, titulo: v.label }));
    if (sess.aulas?.length) {
      sess.aulas.forEach((a, i) => {
        const idx = String(i + 1).padStart(2, '0');
        candidatos.push({ stage: `aula${idx}_conteudo`, titulo: `Aula ${i + 1}: ${a.titulo}` });
      });
    }
    return res.json({ ok: true, stagioDetectado: null, detectadoPor: 'ambiguo', candidatos, texto, chars: texto.length, requerConfirmacao: true });
  }

  res.json({ ok: true, stagioDetectado: detected.stage, titulo: detected.titulo || detected.stage, chars: texto.length, detectadoPor: detected.detectadoPor, texto, requerConfirmacao: true });
});

// ── POST /api/importar/confirmar — sobrescreve .txt com versão do usuário ────
app.post('/api/importar/confirmar', async (req, res) => {
  const sess = getSession(req, res);
  const { stage, texto } = req.body || {};
  if (!stage || !texto) return res.status(400).json({ error: 'stage e texto são obrigatórios' });

  const allStages = { ...STAGES_FIXOS };
  if (sess.aulas?.length) {
    sess.aulas.forEach((_, i) => {
      const idx = String(i + 1).padStart(2, '0');
      allStages[`aula${idx}_conteudo`] = { sessField: null, label: `Aula ${i + 1}` };
      // roteiro{NN} (Etapa 9 — Roteiro de Aula) — .txt em disco é a fonte; sem espelho em sess.
      allStages[`roteiro${idx}`] = { sessField: null, label: `Roteiro de Aula — Aula ${i + 1}` };
      // roteiroAvatar{NN} (Etapa 10) — sem espelho em sess (o .txt em disco é
      // a fonte lida na hora de gerar o vídeo), só precisa existir aqui para
      // não cair no guard "Stage desconhecido" abaixo.
      allStages[`roteiroAvatar${idx}`] = { sessField: null, label: `Roteiro de Avatar — Aula ${i + 1}` };
    });
  }
  if (!allStages[stage]) return res.status(400).json({ error: 'Stage desconhecido' });

  try {
    const scrDir = courseScrDir(sess);
    fs.writeFileSync(path.join(scrDir, `${stage}.txt`), texto, 'utf-8');

    // Sincroniza .docx com o .txt importado (Gap A fix).
    // Exceto stages sem .docx individual: aula{NN}_conteudo (já gerado por persistStage)
    // e roteiroAvatar{NN} (texto intermediário, não entregável).
    if (!/^(aula\d{2}_conteudo|roteiroAvatar\d{2})$/.test(stage)) {
      try {
        const { label } = allStages[stage];
        const doc = buildDocx(sess.config, label, texto, []);
        const buf = await Packer.toBuffer(doc);
        fs.writeFileSync(path.join(courseRootDir(sess), `${stage}.docx`), buf);
      } catch (docxErr) {
        logger.warn('Falha ao sincronizar .docx no import (não bloqueia):', docxErr.message);
      }
    }

    // Atualiza sessão
    const { sessField } = allStages[stage];
    if (sessField) {
      sess[sessField] = texto;
    } else if (/^aula(\d{2})_conteudo$/.test(stage)) {
      const idx = parseInt(stage.match(/^aula(\d{2})/)[1], 10) - 1;
      if (sess.conteudoPorAula?.[idx]) {
        sess.conteudoPorAula[idx].texto = texto;
        // O consolidado é derivado das aulas, e é dele que saem o
        // conteudo_final.docx e o export da Etapa 5. Sem reconstruí-lo aqui, o
        // usuário editava uma aula, via a versão nova na tela, gerava o
        // entregável final e recebia a antiga.
        sess.conteudo = consolidarConteudoDasAulas(sess.conteudoPorAula);
      }
    }

    saveProject(sess, { baseName: stage, fonte: 'usuario' });
    if (stage === 'pesquisa') {
      // Versão do usuário: mantém consultas/fontes/achados originais.
      const base = lerPesquisaMeta(sess) || { status: 'legado', modelo: null, geradoEm: null, consultas: [], fontes: [], achados: [] };
      escreverPesquisaMeta(sess, { ...base, fonte: 'usuario', editadoEm: new Date().toISOString() });
    }
    res.json({ ok: true, stage });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao salvar: ' + err.message });
  }
});

// ── POST /api/export/:step ──────────────────────────────────────────────────
app.post('/api/export/:step', async (req, res) => {
  const sess = getSession(req, res);
  const { step } = req.params;
  const { sites = [] } = req.body;

  const stepLabels = {
    metodologia: 'Metodologia Pedagógica',
    pesquisa: 'Pesquisa Web',
    'plano-ensino': 'Plano de Ensino',
    'plano-aula': 'Plano de Aula',
    conteudo: 'Conteúdo da Aula',
    'revisao-qualidade': 'Revisão de Qualidade',
    qualidade: 'Relatório Técnico-Pedagógico',
    ppc: 'Projeto Pedagógico de Curso'
  };

  const textMap = {
    metodologia: getMetodologia(sess),
    pesquisa: sess.pesquisa,
    'plano-ensino': sess.planoEnsino,
    'plano-aula': sess.planoAula,
    conteudo: sess.conteudo,
    'revisao-qualidade': sess.revisaoQualidade || readMemory(sess, 'revisao_qualidade'),
    qualidade: sess.relatorioQualidade,
    ppc: readMemory(sess, 'ppc_completo')
  };

  const content = textMap[step];
  if (!content) {
    return res.status(400).json({ error: 'Conteúdo não encontrado para esta etapa' });
  }

  try {
    const doc = buildDocx(sess.config, stepLabels[step] || step, content, sites);
    const buffer = await Packer.toBuffer(doc);
    const filename = `${(sess.config.nome || 'curso').replace(/\s+/g, '_')}_${step}.docx`;

    const fullPath = path.join(courseRootDir(sess), filename);
    fs.writeFileSync(fullPath, buffer);
    res.json({ ok: true, saved: true, path: fullPath });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── DOCX builder ────────────────────────────────────────────────────────────
/**
 * Monta o .docx de uma etapa: cabeçalho com o curso, título, corpo convertido do Markdown
 * (`docx-markdown.js`), lista de fontes consultadas e rodapé com número de página.
 * @param {Object} config - `CourseConfig`.
 * @param {string} stepLabel - Título do documento.
 * @param {string} content - Markdown.
 * @param {Object[]} [sites=[]] - Fontes citadas.
 * @returns {Document} Documento do pacote `docx` (gravar com `Packer.toBuffer`).
 */
function buildDocx(config, stepLabel, content, sites = []) {
  const now = new Date();
  const datePart = now.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  const timePart = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const children = [];

  // Capa
  children.push(
    new Paragraph({
      text: config.nome || 'Curso',
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { before: 2000, after: 400 }
    }),
    new Paragraph({
      children: [new TextRun({ text: stepLabel, bold: true, size: 32 })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 }
    }),
    new Paragraph({
      children: [new TextRun({ text: `Gerado em: ${datePart} às ${timePart}`, color: '666666', size: 22 })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 800 }
    }),
    new Paragraph({ text: '', pageBreakBefore: true })
  );

  // Markdown → elementos docx (títulos, listas, tabelas, código, itálico, links)
  children.push(...docxMarkdown.blocosParaDocx(content));

  // Sites consultados (etapa pesquisa), com a URL como hiperlink
  if (sites.length > 0) {
    children.push(
      new Paragraph({ text: '' }),
      new Paragraph({ text: 'Fontes Consultadas', heading: HeadingLevel.HEADING_2 }),
      ...docxMarkdown.fontesParaDocx(sites)
    );
  }

  const header = new Header({
    children: [
      new Paragraph({
        children: [
          new TextRun({ text: `${config.nome || 'Curso'} — ${stepLabel}`, color: '4A3B8C', size: 18 })
        ],
        alignment: AlignmentType.RIGHT
      })
    ]
  });

  const footer = new Footer({
    children: [
      new Paragraph({
        children: [
          new TextRun({ text: 'Página ', size: 18, color: '666666' }),
          new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '666666' }),
          new TextRun({ text: ' de ', size: 18, color: '666666' }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, color: '666666' })
        ],
        alignment: AlignmentType.CENTER
      })
    ]
  });

  return new Document({
    numbering: docxMarkdown.configNumeracao(),
    sections: [{
      headers: { default: header },
      footers: { default: footer },
      children
    }]
  });
}

// ── GET /api/revisao-qualidade (SSE) — Etapa 5★ ─────────────────────────────
// Analisa cada aula contra os documentos de referência, Jaccard como reporte
// informativo e gera relatório com espaço para observações do revisor humano.
app.get('/api/revisao-qualidade', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'revisão de qualidade')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'revisão de qualidade')) return;
  restoreConteudoPorAula(sess);
  if (!sess.conteudoPorAula?.length) {
    return sseError(res, 'Conclua a Etapa 5 antes de gerar a revisão de qualidade.');
  }
  sseHeaders(res);
  const client = clientAbort(res);
  send(res, { type: 'progress', message: 'Calculando sobreposições entre aulas (Jaccard)...' });

  const aulas = sess.conteudoPorAula;
  const sobreposicoesPorAula = aulas.map((aula, i) => {
    const overlaps = [];
    for (let j = 0; j < aulas.length; j++) {
      if (i === j) continue;
      const sim = textSimilarity(aula.texto, aulas[j].texto);
      if (sim >= 0.55) {
        overlaps.push({ indice: j + 1, titulo: aulas[j].titulo, similaridade: Math.round(sim * 100) });
      }
    }
    return overlaps;
  });

  const ementa = sess.ementa || readMemory(sess, 'ementa');
  const planoEnsino = sess.planoEnsino || readMemory(sess, 'plano_de_ensino');
  const planoAula = sess.planoAula || readMemory(sess, 'plano_de_aula');
  const bnccContext = buildPedagogicalContext(sess);
  let fullText = '';
  const notasPorAula = [];
  const resumosMelhoriasPorAula = [];
  const logRevisao = []; // registro de leitura: todas as seções de cada aula

  const heartbeat = heartbeatSSE(res);
  try {
    for (let i = 0; i < aulas.length; i++) {
      if (client.disconnected) break;
      governanca.aplicarDegradacao(sess); // perfil só muda entre aulas

      const aula = aulas[i];
      send(res, {
        type: 'progress',
        message: `Revisando aula ${i + 1} de ${aulas.length}: ${aula.titulo}`
      });

      const heading = `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${aula.titulo}\n\n`;
      send(res, { type: 'token', text: heading });
      fullText += heading;

      // Aula e documentos de referência INTEIROS (sem cortes por caracteres): cabendo na janela,
      // chamada única; senão, map-reduce por seção (ver revisarAula).
      const ctxRev = {
        config: sess.config,
        ementa,
        planoEnsino,
        planoAulaTrecho: extractLessonBlock(planoAula, i),
        aulaIndex: i,
        aulaTitulo: aula.titulo,
        aulaObjetivos: aula.objetivos,
        sobreposicoes: sobreposicoesPorAula[i],
        metodologia: getMetodologia(sess),
        bnccContext,
        pesquisaBloco: blocoPesquisa(dossieDaAula(sess, aula, aulas), false)
      };
      const revisao = await revisarAula({ res, sess, client, aula, i, ctxRev });
      const texto = revisao.texto;
      fullText += texto;
      logRevisao.push({
        aula: i + 1, titulo: aula.titulo, modo: revisao.modo, tokensEstimados: revisao.tokensEstimados,
        partesAvaliadas: revisao.partes, secoes: revisao.secoes,
        secoesLidas: revisao.secoes.filter(x => x.lida).length, totalSecoes: revisao.secoes.length
      });

      // Nota calculada pela fórmula de score (quality-scoring): rubrica de 5
      // critérios (LLM) + determinístico (cobertura/sobreposição/estrutura).
      // Fallback para o formato antigo de nota holística "Nota: X.XX" se o
      // modelo não seguir o formato de rubrica pedido.
      // Em map-reduce, as notas consolidadas (média ponderada das seções) são a fonte
      // autoritativa; o texto do reduce só vale se elas estiverem incompletas.
      const rubrica = (revisao.notasConsolidadas && Object.values(revisao.notasConsolidadas).every(v => v !== null)
        ? { criterios: revisao.notasConsolidadas } : null) || parseRubricaCriterios(texto);
      let nota = null;
      if (rubrica) {
        const sobreposicaoMaxima = (sobreposicoesPorAula[i] || [])
          .reduce((max, o) => Math.max(max, o.similaridade / 100), 0);
        const { determ } = computeScoreDeterministico(aula.texto, aula, sobreposicaoMaxima, fundamentacaoDaAula(sess, aula, aulas, aula.texto));
        nota = computeScoreComposto(rubrica.criterios, determ).score;
        observabilidade.registrarScore('nota_aula', nota, { comentario: `Aula ${i + 1}` });
        observabilidade.registrarScore('determinístico', determ, { comentario: `Aula ${i + 1}` });
        for (const [criterio, valor] of Object.entries(rubrica.criterios)) {
          observabilidade.registrarScore(`criterio_${criterio}`, valor, { comentario: `Aula ${i + 1}` });
        }

        // Âncora mecânica do nivelamento: aponta o critério de menor nota,
        // independente de o modelo ter respeitado a priorização pedida no
        // Resumo de Melhorias Propostas.
        const focoLinha = buildFocoSugerido(rubrica.criterios);
        if (focoLinha) {
          send(res, { type: 'token', text: focoLinha });
          fullText += focoLinha;
        }
      } else {
        const notaMatch = texto.match(/Nota:\s*([01](?:\.\d+)?)/i);
        nota = notaMatch ? Math.max(0, Math.min(1, parseFloat(notaMatch[1]))) : null;
      }
      notasPorAula.push({ numero: i + 1, titulo: aula.titulo, nota, criterios: rubrica?.criterios || null });
      resumosMelhoriasPorAula.push(extractResumoMelhorias(texto));
    }
    if (client.disconnected) return;

    notasPorAula.sort((a, b) => a.numero - b.numero);
    registrarRevisaoLog(sess, logRevisao, notasPorAula);
    let resumoNotas = '\n\n<!--PAGEBREAK-->\n\n# Notas de Qualidade por Aula\n\n';
    for (const n of notasPorAula) {
      resumoNotas += `- Aula ${n.numero}: ${n.titulo} — Nota: ${n.nota !== null ? n.nota.toFixed(2) : 'N/A'}\n`;
    }
    send(res, { type: 'token', text: resumoNotas });
    fullText += resumoNotas;

    // Seção estruturada — única zona do documento lida pelo upload de melhorias.
    // Pré-preenchida com o resumo emitido pela revisão de cada aula; o revisor
    // humano faz curadoria (apaga, edita, acrescenta itens).
    let secaoMelhorias =
      '\n\n<!--PAGEBREAK-->\n\n' +
      'Edite apenas os itens abaixo — uma melhoria por linha. O sistema aplicará ' +
      'exclusivamente o que estiver nesta seção. As seções "Observações do Revisor" ' +
      'e demais análises anteriores servem como referência e NÃO são processadas. ' +
      'Itens escritos abaixo da linha "[user]" de cada aula serão aplicados mesmo ' +
      'que a avaliação automática de qualidade não aponte melhora.\n\n' +
      '## Melhorias a serem Aplicadas\n\n';
    resumosMelhoriasPorAula.forEach((itens, i) => {
      secaoMelhorias += `Aula ${String(i + 1).padStart(2, '0')}\n`;
      secaoMelhorias += itens.length ? itens.map(t => `- ${t}`).join('\n') + '\n' : '';
      secaoMelhorias += '[user]\n';
      secaoMelhorias += '\n\n';
    });
    send(res, { type: 'token', text: secaoMelhorias });
    fullText += secaoMelhorias;

    sess.revisaoQualidade = fullText;
    await persistStage(sess, 'revisao_qualidade', 'Revisão de Qualidade', fullText);
    send(res, { type: 'progress', message: 'Concluído' });
    send(res, { type: 'done', fullText });
  } catch (err) {
    if (client.disconnected) {
      logger.warn('[sse] cliente desconectou durante a revisão de qualidade — interrompendo /api/revisao-qualidade');
      return;
    }
    logger.error(err);
    send(res, { type: 'error', message: err.message || 'Erro ao gerar revisão de qualidade' });
  } finally {
    heartbeat();
    res.end();
  }
});

// ── POST /api/aplicar-melhorias — Etapa 6 (upload do .docx anotado) ──────────
// Extrai texto do .docx, identifica "Observações do Revisor" por aula e retorna
// resumo para confirmação antes de aplicar qualquer alteração.
const DUPLICATE_OBS_THRESHOLD = 0.85;
app.post('/api/aplicar-melhorias', upload.single('arquivo'), async (req, res) => {
  const sess = getSession(req, res);

  if (!req.file) {
    return res.status(400).json({ error: 'Arquivo .docx inválido ou não enviado.' });
  }
  if (!req.file.originalname.toLowerCase().endsWith('.docx')) {
    return res.status(400).json({ error: 'O arquivo deve ter extensão .docx.' });
  }

  restoreConteudoPorAula(sess);
  if (!sess.conteudoPorAula?.length) {
    return res.status(400).json({ error: 'Carregue o projeto antes de aplicar melhorias.' });
  }

  try {
    const { value: textoExtraido } = await mammoth.extractRawText({ buffer: req.file.buffer });

    const aulas = sess.conteudoPorAula || [];

    // Preferência: seção estruturada "Melhorias a serem Aplicadas" (única zona
    // lida quando presente — o corpo do documento é livre para o revisor).
    const estruturado = parseMelhoriasEstruturadas(textoExtraido, aulas.length);
    const modoLegado = !estruturado;
    let observacoesPorAula;

    if (estruturado) {
      observacoesPorAula = aulas.map((aula, i) => {
        const melhorias = estruturado.porAula[i] || [];
        return { titulo: aula.titulo, observacoes: melhorias.join('\n'), melhorias, forcado: estruturado.forcadoPorAula[i] };
      });
    } else {
      // Fallback legado: parser de "Observações do Revisor" por aula
      observacoesPorAula = aulas.map((aula, i) => {
        const aulaIndex = i + 1;
        const nextAulaIndex = i + 2;

        const aulaStart = textoExtraido.search(new RegExp(`Aula ${aulaIndex}[:\\s—]`, 'i'));
        let aulaEnd = textoExtraido.length;
        if (nextAulaIndex <= aulas.length) {
          const m = textoExtraido.search(new RegExp(`Aula ${nextAulaIndex}[:\\s—]`, 'i'));
          if (m > aulaStart) aulaEnd = m;
        }

        const aulaTexto = aulaStart !== -1 ? textoExtraido.slice(aulaStart, aulaEnd) : '';
        const obsStart = aulaTexto.search(/Observa[çc][oõ]es\s+do\s+Revisor/i);
        let observacoes = '';

        if (obsStart !== -1) {
          const afterHeading = aulaTexto.indexOf('\n', obsStart);
          const rawObs = afterHeading !== -1 ? aulaTexto.slice(afterHeading + 1) : '';
          const nextSection = rawObs.search(/\n[A-ZÁÉÍÓÚÀÂÊÔÃÕÇ][a-záéíóúàâêôãõç\s]{3,}\n/);
          observacoes = (nextSection !== -1 ? rawObs.slice(0, nextSection) : rawObs).trim();
        }

        return { titulo: aula.titulo, observacoes, melhorias: [], forcado: false };
      });
    }

    sess.observacoesMelhorias = observacoesPorAula;
    sess.modoLegadoMelhorias = modoLegado;

    // ── Check de duplicata: comparar observações novas com o último upload ────
    let avisoResposta = null;
    const juntarObs = lista => lista.map(o => o.observacoes || '').join(' ');
    const novasObsText = juntarObs(observacoesPorAula);
    if (novasObsText.length > 50) {
      try {
        const obsAnteriorPath = path.join(scrPath(sess), 'observacoes_pendentes.json');
        if (fs.existsSync(obsAnteriorPath)) {
          const obsAnteriores = JSON.parse(fs.readFileSync(obsAnteriorPath, 'utf-8'));
          const obsAntText = juntarObs(obsAnteriores.aulas || []);
          if (obsAntText.length > 50) {
            const simObs = textSimilarity(novasObsText, obsAntText);
            if (simObs > DUPLICATE_OBS_THRESHOLD) {
              avisoResposta = {
                aviso: 'possivel_duplicata',
                similaridadeObservacoes: Math.round(simObs * 100) / 100,
                dataUltimoUpload: obsAnteriores.dataUpload || null
              };
            }
          }
        }
      } catch (e) { logger.error('Erro ao verificar duplicata de upload:', e.message); }
    }

    try {
      fs.writeFileSync(
        path.join(courseScrDir(sess), 'observacoes_pendentes.json'),
        JSON.stringify({ dataUpload: new Date().toISOString(), aulas: observacoesPorAula }, null, 2),
        'utf-8'
      );
    } catch (e) { logger.error('Erro ao gravar observacoes_pendentes.json:', e.message); }
    const comObservacoes = observacoesPorAula.filter(o => o.observacoes.length > 0);
    const totalMelhorias = observacoesPorAula.reduce((s, o) => s + (o.melhorias?.length || 0), 0);

    // Aviso de convergência (early stopping): se o último ciclo elevou pouco
    // o score médio, avisa antes de rodar mais um ciclo de ganho marginal.
    let avisoConvergencia = null;
    const historico = readScoreHistorico(sess);
    // Ciclos de versões diferentes da fórmula de score não são comparáveis.
    const ciclosComparaveis = historico.ciclos.filter(c => (c.formulaVersao || '1') === avaliacao.FORMULA_VERSAO);
    const ultimoCiclo = ciclosComparaveis[ciclosComparaveis.length - 1];
    if (ultimoCiclo && ultimoCiclo.ganhoMedio < EPSILON_CONVERGENCIA) {
      avisoConvergencia = {
        ciclo: ultimoCiclo.ciclo,
        ganhoMedio: ultimoCiclo.ganhoMedio,
        porAula: ultimoCiclo.porAula
      };
    }

    res.json({
      ok: true,
      aulas: observacoesPorAula,
      totalComObservacoes: comObservacoes.length,
      totalMelhorias,
      modoLegado,
      avisosParser: estruturado?.avisos || [],
      ...(avisoConvergencia ? { avisoConvergencia } : {}),
      ...avisoResposta
    });
  } catch (err) {
    logger.error('Erro ao processar .docx:', err.message);
    res.status(500).json({ error: 'Erro ao processar o arquivo .docx: ' + err.message });
  }
});

/**
 * Monta a seção de auditoria do relatório de melhorias (métricas por aula do ciclo).
 * @param {Object[]} metricasPorAula
 * @returns {string} Markdown da seção.
 */
function buildAuditSection(metricasPorAula) {
  const afetadas = metricasPorAula.filter(m => m.similaridade > 0.90);
  if (afetadas.length === 0) return '';
  const todasAfetadas = afetadas.length === metricasPorAula.length;
  const simMedia = Math.round(
    metricasPorAula.reduce((s, m) => s + m.similaridade, 0) / metricasPorAula.length * 100
  );
  let txt = '\n\n---\n\n## Auditoria do Ciclo\n\n';
  if (todasAfetadas) {
    txt += `**Nenhuma nova implementação detectada neste ciclo** (similaridade média: ${simMedia}%).\n\n`;
  } else {
    txt += `As seguintes aulas tiveram pouca alteração (similaridade > 90%):\n\n`;
  }
  afetadas.forEach(a => {
    txt += `- **Aula ${a.aulaIndex} — ${a.titulo}**: ${Math.round(a.similaridade * 100)}% similar ao ciclo anterior\n`;
  });
  return txt;
}

// ── GET /api/aplicar-melhorias/confirmar (SSE) — Etapa 6 ─────────────────────
// Aplica as melhorias por aula (aplicarMelhoriasSkill, sem busca web).
app.get('/api/aplicar-melhorias/confirmar', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSobWatch(res, 'aplicação de melhorias')) return;
  if (barrarSemProjeto(sess, res)) return;
  if (barrarEtapaEmCurso(sess, res, 'aplicação de melhorias')) return;

  restoreConteudoPorAula(sess);
  if (!sess.conteudoPorAula?.length) {
    return sseError(res, 'Sem conteúdo para melhorar. Conclua a Etapa 5.');
  }

  sseHeaders(res);
  const client = clientAbort(res);
  const pararPing = heartbeatSSE(res); // rota longa: reescreve o curso inteiro aula a aula
  send(res, { type: 'progress', message: 'Iniciando aplicação de melhorias...' });

  // Governança (antes de criar o snapshot do ciclo e de gastar): disparo anterior sem decisão,
  // limite de ciclos do perfil e ciclo anterior sem o ganho mínimo.
  try {
    const pendente = governanca.bloqueioPendente(sess);
    if (pendente) throw pendente;
    const ciclosGov = readScoreHistorico(sess).ciclos.filter(c => (c.formulaVersao || '1') === avaliacao.FORMULA_VERSAO);
    const limiteCiclos = governanca.gatilhoLimiteCiclos(sess, ciclosGov.length);
    if (limiteCiclos) throw limiteCiclos;
    const ultimoGov = ciclosGov[ciclosGov.length - 1];
    if (ultimoGov && typeof ultimoGov.ganhoMedio === 'number') {
      if (governanca.unidadePulada(sess, 'ciclo de melhoria')) {
        governanca.limparPulada(sess, 'ciclo de melhoria'); // decisão de pular vale uma vez
      } else {
        const g = governanca.gatilhoSemGanho(sess, ultimoGov.ganhoMedio);
        if (g.aviso) send(res, { type: 'warning', text: `O último ciclo elevou a nota em apenas ${g.ganhoMedio} (mínimo ${g.ganhoMin}); no perfil Premium o ciclo segue, mas o ganho é pequeno.` });
        if (g.interrompe) throw g.erro;
      }
    }
  } catch (err) {
    send(res, { type: 'error', message: err.message });
    pararPing();
    return res.end();
  }

  const observacoes = sess.observacoesMelhorias ||
    sess.conteudoPorAula.map(a => ({ titulo: a.titulo, observacoes: '' }));
  const aulas = sess.conteudoPorAula;
  const novasPorAula = [];
  let fullText = '';
  const bnccContext = buildPedagogicalContext(sess);

  // Referências para o gate de score (julgamento pareado) — hoistadas para
  // antes do loop principal; antes só eram lidas na fase de realinhamento,
  // mais tarde no fluxo.
  const ementaScoreRef = sess.ementa || readMemory(sess, 'ementa');
  const planoEnsinoScoreRef = sess.planoEnsino || readMemory(sess, 'plano_de_ensino');
  const planoAulaScoreRef = sess.planoAula || readMemory(sess, 'plano_de_aula');
  const scoresPorAula = [];

  // ── Snapshot do ciclo: preserva estado anterior antes de sobrescrever ────────
  const scrDir = courseScrDir(sess);
  let cicloDir = null;
  let numeroCiclo = '001';
  try {
    const existentes = fs.readdirSync(scrDir).filter(n => /^ciclo_\d{3}$/.test(n)).length;
    numeroCiclo = String(existentes + 1).padStart(3, '0');
    cicloDir = path.join(scrDir, `ciclo_${numeroCiclo}`);
    fs.mkdirSync(cicloDir, { recursive: true });
    aulas.forEach((_, i) => {
      const num = String(i + 1).padStart(2, '0');
      const src = path.join(scrDir, `aula${num}_conteudo.txt`);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(cicloDir, `aula${num}_conteudo.txt`));
    });
    fs.writeFileSync(
      path.join(cicloDir, 'observacoes.json'),
      JSON.stringify({ aulas: observacoes }, null, 2), 'utf-8'
    );
  } catch (e) { logger.error(`Erro ao criar snapshot ciclo_${numeroCiclo}:`, e.message); }

  const metricasPorAula = [];
  const reportSections = [];
  // Verificação mecânica e independente da autoavaliação do modelo — nunca
  // bloqueia persistência, só torna visível ao revisor humano. Ver design.md
  // do change verificacao-mecanica-melhorias.
  const inconsistenciasVerificacao = [];

  try {
    for (let i = 0; i < aulas.length; i++) {
      if (client.disconnected) break;
      governanca.aplicarDegradacao(sess); // perfil só muda entre aulas

      const aula = aulas[i];
      const obs = observacoes[i]?.observacoes || '';

      // Restrição à seção estruturada: aula sem nenhuma melhoria listada
      // (bloco ausente, vazio, ou "Nenhuma") não é tocada — sem chamada de
      // API, sem pausa de rate-limit, conteúdo mantido byte a byte. Só se
      // aplica quando um upload real populou `sess.observacoesMelhorias` em
      // modo estruturado — sem upload (sessão nunca passou por
      // /api/aplicar-melhorias), todas as aulas continuam sendo processadas.
      const semMelhoriasNaSecao = !!sess.observacoesMelhorias && !sess.modoLegadoMelhorias &&
        (observacoes[i]?.melhorias?.length || 0) === 0;
      if (semMelhoriasNaSecao) {
        send(res, {
          type: 'progress',
          message: `Aula ${i + 1} de ${aulas.length}: sem melhorias na seção — mantida sem alteração`
        });
        const headingSemMelhorias = `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${aula.titulo}\n\n`;
        send(res, { type: 'token', text: headingSemMelhorias });
        fullText += headingSemMelhorias + (aula.texto || '');
        reportSections.push(`## Aula ${i + 1}: ${aula.titulo}\n\n_(Sem melhorias listadas na seção "Melhorias a serem Aplicadas" — aula mantida sem alteração.)_`);
        metricasPorAula.push({ aulaIndex: i + 1, titulo: aula.titulo, similaridade: 1, semMelhorias: true });
        novasPorAula.push({ ...aula });
        continue;
      }

      if (client.disconnected) break;

      send(res, {
        type: 'progress',
        message: `Aplicando melhorias na aula ${i + 1} de ${aulas.length}: ${aula.titulo}`
      });

      const heading = `${i === 0 ? '' : '\n\n'}# Aula ${i + 1}: ${aula.titulo}\n\n`;
      send(res, { type: 'token', text: heading });
      fullText += heading;

      const skill = skills.aplicarMelhoriasSkill({
        config: sess.config,
        aulaIndex: i,
        aulaTitulo: aula.titulo,
        aulaObjetivos: aula.objetivos,
        conteudoAtual: aula.texto,
        observacoesRevisor: obs,
        melhorias: observacoes[i]?.melhorias,
        metodologia: getMetodologia(sess),
        bnccContext,
        // A escapatória de reescrever a aula inteira só é oferecida quando ela
        // cabe no orçamento. Uma aula longa reescrita com expansão passa do teto
        // do modelo, e o prompt estaria autorizando o que não cabe — decidido
        // aqui, antes da chamada, de forma determinística.
        permiteReescritaIntegral: conteudoSecoes.cabeNoTeto(
          Math.ceil(conteudoSecoes.contarPalavras(aula.texto) * FATOR_EXPANSAO_REESCRITA),
          ORCAMENTO.teto, ORCAMENTO
        )
      });

      const textoAntigo = aula.texto;
      const meta = { nome: 'aplicar-melhorias.aula' };
      let texto;
      try {
        texto = await streamSkillToClient(res, skill, sess, meta, client);
      } catch (err) {
        if (client.disconnected) {
          logger.warn(`[sse] cliente desconectou durante melhorias da aula ${i + 1} — interrompendo /api/aplicar-melhorias/confirmar`);
          return;
        }
        throw err;
      }
      logger.info(`[melhorias] aula ${i + 1}: finish=${meta.finishReason || '?'} tokens=${meta.completionTokens ?? '?'}`);

      // ── Guarda de integridade: resposta cortada por limite de tokens ───────
      // Até MAX_CONTINUACOES_MELHORIA tentativas de continuação; se ainda
      // incompleta, preserva o conteúdo anterior da aula (nunca sobrescrever
      // versão íntegra com truncada).
      for (
        let tentativa = 1;
        tentativa <= MAX_CONTINUACOES_MELHORIA && !isRespostaMelhoriasCompleta(texto, meta.finishReason);
        tentativa++
      ) {
        send(res, { type: 'progress', message: `Aula ${i + 1}: resposta cortada — solicitando continuação (tentativa ${tentativa}/${MAX_CONTINUACOES_MELHORIA})...` });
        try {
          const cont = await chamarOpenAI('chat', 
            {
              model: skill.model,
              max_tokens: MAX_TOKENS_AULA,
              messages: [
                { role: 'system', content: skill.system },
                { role: 'user', content: skill.user },
                { role: 'assistant', content: texto },
                {
                  role: 'user',
                  content:
                    `Sua resposta anterior foi CORTADA no meio. Continue EXATAMENTE de onde parou ` +
                    `(o final do que você escreveu foi: "${texto.slice(-200)}"). NÃO repita nada do que ` +
                    `já escreveu — em especial, se algum bloco <<<SECAO:>>>...<<<FIM_SECAO>>> já foi ` +
                    `FECHADO na parte anterior, não o reescreva; continue apenas o bloco que ficou ` +
                    `incompleto ou comece os que ainda faltam. Conclua garantindo a seção ` +
                    `"### Melhorias Aplicadas" completa ao final.`
                }
              ]
            },
            { signal: combineSignals(client.signal, makeAbortSignal(CONTEUDO_SEARCH_TIMEOUT_MS)) },
            { nome: 'aplicar-melhorias.continuar' }
          );
          addUsage(cont.usage, sess);
          const contTexto = cont.choices[0]?.message?.content?.trim() || '';
          if (contTexto) {
            send(res, { type: 'token', text: '\n' + contTexto });
            texto += '\n' + contTexto;
          }
          meta.finishReason = cont.choices[0]?.finish_reason;
          logger.info(`[melhorias] aula ${i + 1}: continuação ${tentativa}/${MAX_CONTINUACOES_MELHORIA} finish=${meta.finishReason || '?'}`);
        } catch (e) {
          if (ehErroDeGovernanca(e)) throw e;
          logger.error(`[melhorias] aula ${i + 1}: falha na continuação ${tentativa}/${MAX_CONTINUACOES_MELHORIA}:`, e.message);
          break;
        }
      }

      if (!isRespostaMelhoriasCompleta(texto, meta.finishReason)) {
        send(res, { type: 'warning', text: `Aula ${i + 1}: resposta truncada mesmo após continuação — o conteúdo anterior da aula foi preservado (melhorias NÃO aplicadas nesta aula).` });
        reportSections.push(`## Aula ${i + 1}: ${aula.titulo}\n\n_(Resposta truncada pelo limite de tokens — conteúdo anterior preservado; melhorias NÃO aplicadas nesta aula.)_`);
        metricasPorAula.push({ aulaIndex: i + 1, titulo: aula.titulo, similaridade: 1, truncada: true });
        fullText += textoAntigo || '';
        novasPorAula.push({ ...aula });
        continue;
      }

      // Funde o patch por seção no conteúdo anterior (fallback: se a resposta
      // não usou o formato <<<SECAO:>>>, é tratada como reescrita integral —
      // mergeSecoesConteudo devolve o texto sem alteração nesse caso).
      const { texto: textoMesclado, substituidas, novas, suspeitas } = mergeSecoesConteudo(textoAntigo, texto);
      suspeitas.forEach(s => {
        if (s.motivo === 'duplicado_no_patch') {
          inconsistenciasVerificacao.push(`Aula ${i + 1} (${aula.titulo}) — seção "${s.titulo}": a resposta continha mais de um bloco para o mesmo título; apenas o último foi aplicado.`);
        } else if (s.motivo === 'titulo_ambiguo') {
          inconsistenciasVerificacao.push(`Aula ${i + 1} (${aula.titulo}) — título "${s.titulo}" aparece ${s.ocorrencias}x no conteúdo original; apenas a primeira ocorrência foi atualizada.`);
        } else if (s.motivo === 'merge_rejeitado_duplicacao') {
          inconsistenciasVerificacao.push(`Aula ${i + 1} (${aula.titulo}) — fusão do patch rejeitada: o resultado duplicaria a seção "${s.titulo}". Conteúdo anterior preservado.`);
        } else {
          inconsistenciasVerificacao.push(`Aula ${i + 1} (${aula.titulo}) — seção "${s.titulo}" do conteúdo: substituída, mas ${Math.round(s.similaridade * 100)}% similar ao texto anterior — possivelmente sem mudança real.`);
        }
      });

      // Merge rejeitado pela rede de segurança (produziria duplicação de
      // cabeçalho): trata como as demais falhas de guarda — preserva o
      // conteúdo anterior e segue para a próxima aula, sem pagar o custo do
      // julgamento de score sobre um candidato que já sabemos ser inválido.
      const rejeicaoDuplicacao = suspeitas.find(s => s.motivo === 'merge_rejeitado_duplicacao');
      if (rejeicaoDuplicacao) {
        logger.info(`[melhorias] aula ${i + 1}: merge rejeitado — duplicaria a seção "${rejeicaoDuplicacao.titulo}"`);
        send(res, { type: 'progress', message: `Aula ${i + 1}: melhorias descartadas — a fusão duplicaria a seção "${rejeicaoDuplicacao.titulo}" — conteúdo anterior preservado` });
        reportSections.push(`## Aula ${i + 1}: ${aula.titulo}\n\n_(Fusão do patch rejeitada — duplicaria a seção "${rejeicaoDuplicacao.titulo}"; conteúdo anterior preservado; melhorias NÃO aplicadas nesta aula.)_`);
        metricasPorAula.push({ aulaIndex: i + 1, titulo: aula.titulo, similaridade: 1, mergeRejeitado: true });
        fullText += textoAntigo || '';
        novasPorAula.push({ ...aula });
        continue;
      }

      // ── Gate de aceite por score: julgamento pareado original × candidato ──
      // Só persiste o candidato se ele elevar o score o suficiente (ver
      // capability quality-scoring). Nunca persiste uma "melhoria" que piora
      // ou não muda de fato a qualidade da aula.
      const outrasAulasOriginais = aulas.filter((_, idx) => idx !== i).map(a => a.texto);
      const maiorSobreposicao = (texto1) => outrasAulasOriginais.reduce(
        (max, outro) => Math.max(max, textSimilarity(texto1, outro)), 0
      );

      let aceita = true;
      let scoreOriginal = null;
      let scoreCandidato = null;
      let modoJulgamento = null; // 'unica' | 'por-secao' — como o juiz leu as versões
      let secoesVistas = null;   // seções efetivamente vistas pelo juiz (auditoria)
      // No modo estruturado (revisor curou a seção "Melhorias a serem Aplicadas"),
      // o gate de score é desativado para todas as aulas: o revisor já escolheu
      // quais itens manter. No modoLegado (texto livre de "Observações do Revisor"),
      // o gate permanece ativo como salvaguarda.
      const forcadaPorUser = !sess.modoLegadoMelhorias;
      if (forcadaPorUser) {
        aceita = true;
        logger.info(`[melhorias] aula ${i + 1}: modo estruturado — gate de score desativado, candidato aceito incondicionalmente`);
      } else {
        try {
          // Juiz pareado com a aula INTEIRA: as duas versões completas quando cabem; senão
          // por seção alterada + checagem global de coerência (nada é cortado).
          const argsJulgar = {
            sess, aula, aulas, textoAntigo, textoMesclado,
            planoAulaTrecho: extractLessonBlock(planoAulaScoreRef, i),
            ementa: ementaScoreRef, planoEnsino: planoEnsinoScoreRef, client
          };
          let julgado = await julgarVersoes(argsJulgar);

          const determOriginal = computeScoreDeterministico(textoAntigo, aula, maiorSobreposicao(textoAntigo), fundamentacaoDaAula(sess, aula, aulas, textoAntigo)).determ;
          const determCandidato = computeScoreDeterministico(textoMesclado, aula, maiorSobreposicao(textoMesclado), fundamentacaoDaAula(sess, aula, aulas, textoMesclado)).determ;
          let compOriginal = computeScoreComposto(julgado.julgamento.original, determOriginal);
          let compCandidato = computeScoreComposto(julgado.julgamento.candidato, determCandidato);

          // Juiz final em cascata (governança de custo): o modelo forte só reavalia os casos duvidosos —
          // ganho perto do limiar de aceite ou rubrica e determinístico divergentes. Sem um modelo forte
          // distinto do da primeira passada (OPENAI_JUDGE_MODEL) a reavaliação não traria nada.
          if (modelosConfig.modeloJuiz() !== modelosConfig.modeloAvaliacao()
              && governanca.decidirJuizForte(sess, { ganho: compCandidato.score - compOriginal.score, divergencia: Math.abs(compCandidato.rubricaLLM - determCandidato) })) {
            send(res, { type: 'progress', message: `Aula ${i + 1}: caso duvidoso — consultando o juiz final...` });
            julgado = await julgarVersoes({ ...argsJulgar, prefixo: 'score.juiz-final' });
            compOriginal = computeScoreComposto(julgado.julgamento.original, determOriginal);
            compCandidato = computeScoreComposto(julgado.julgamento.candidato, determCandidato);
          }
          modoJulgamento = julgado.modo;
          secoesVistas = julgado.secoesVistas;
          scoreOriginal = compOriginal.score;
          scoreCandidato = compCandidato.score;
          aceita = scoreCandidato >= scoreOriginal + EPSILON_ACEITE;
          observabilidade.registrarScore('score_original', scoreOriginal, { comentario: `Aula ${i + 1}` });
          observabilidade.registrarScore('score_candidato', scoreCandidato, { comentario: `Aula ${i + 1}` });
          logger.info(`[melhorias] aula ${i + 1}: score original=${scoreOriginal} candidato=${scoreCandidato} aceita=${aceita}`);
        } catch (e) {
          if (ehErroDeGovernanca(e)) throw e;
          logger.error(`[melhorias] aula ${i + 1}: falha no julgamento de score:`, e.message);
          aceita = false; // não avaliada — mesma política de preservação do conteúdo anterior
        }
      }
      scoresPorAula.push({ aula: i + 1, titulo: aula.titulo, scoreOriginal, scoreCandidato, aceita, forcada: forcadaPorUser, modoJulgamento, secoesVistas });

      if (!aceita) {
        const motivoScore = scoreOriginal === null
          ? 'não foi possível avaliar o score (falha técnica no julgamento) — conteúdo anterior preservado por segurança'
          : `score não melhorou (antes ${scoreOriginal.toFixed(2)} → depois ${scoreCandidato.toFixed(2)})`;
        send(res, { type: 'progress', message: `Aula ${i + 1}: melhorias descartadas — ${motivoScore}` });
        reportSections.push(`## Aula ${i + 1}: ${aula.titulo}\n\n_(Melhorias descartadas pelo gate de score — ${motivoScore}.)_`);
        metricasPorAula.push({ aulaIndex: i + 1, titulo: aula.titulo, similaridade: 1, rejeitadaPorScore: true });
        fullText += textoAntigo || '';
        novasPorAula.push({ ...aula });
        continue;
      }

      // Métrica do ciclo: é ela que decide o aviso de "conteúdo pouco alterado"
      // e a seção "Auditoria do Ciclo" do relatório. Precisa medir a aula
      // inteira — foi aqui que uma aula reescrita por completo, com a
      // introdução intacta, era relatada como inalterada.
      const similaridade = textSimilarity(textoAntigo || '', textoMesclado, { limitePalavras: Infinity });
      metricasPorAula.push({ aulaIndex: i + 1, titulo: aula.titulo, similaridade });

      if (similaridade > 0.90) {
        send(res, { type: 'progress', message: `Aula ${i + 1}: conteúdo pouco alterado (${Math.round(similaridade * 100)}% similar ao original) — verifique se as observações foram aplicadas` });
      }

      const melhoriasMatch = texto.match(/###\s*Melhorias Aplicadas[\s\S]*/i);
      const melhoriasSection = melhoriasMatch ? melhoriasMatch[0].trim() : '_(seção não gerada)_';
      const secoesTocadas = [];
      if (substituidas.length) secoesTocadas.push(`Seções revisadas: ${substituidas.join(', ')}`);
      if (novas.length) secoesTocadas.push(`Seções novas: ${novas.join(', ')}`);
      reportSections.push(
        `## Aula ${i + 1}: ${aula.titulo}\n\n` +
        (secoesTocadas.length ? secoesTocadas.join('\n') + '\n\n' : '') +
        melhoriasSection
      );

      fullText += textoMesclado;
      novasPorAula.push({ ...aula, texto: textoMesclado });

      const numero = String(i + 1).padStart(2, '0');
      await persistStage(sess, `aula${numero}_conteudo`, `Conteúdo — Aula ${i + 1}: ${aula.titulo}`, textoMesclado);
    }

    // Desconexão no meio do laço: `novasPorAula` e `fullText` só têm as aulas
    // que deram tempo de rodar. Sobrescrever aqui reduziria o curso em memória
    // a esse subconjunto — fechar a aba na aula 3 de 10 deixava `sess.conteudo`
    // com 3 aulas, e nada reparava depois (`restoreConteudoPorAula` retorna cedo
    // porque o campo já está preenchido). As aulas não alcançadas continuam
    // intactas em disco; o consolidado em memória não pode divergir delas.
    if (client.disconnected) {
      logger.warn(`[melhorias] cliente desconectou após ${novasPorAula.length} de ${aulas.length} aula(s) — consolidado em memória preservado`);
      return;
    }

    sess.conteudoPorAula = novasPorAula;
    sess.conteudo = fullText;

    // ── Fase de realinhamento: sincroniza o plano de aula com o conteúdo ─────
    // melhorado (somente aulas efetivamente alteradas). Ementa e plano de
    // ensino NUNCA são alterados — extrapolações viram alertas no relatório.
    // Falha aqui não desfaz as melhorias já persistidas acima.
    let planoAulaAtualizado = null;
    const realinhamentoLog = [];
    try {
      let fontePlano = 'ia';
      try {
        const p = JSON.parse(fs.readFileSync(path.join(scrPath(sess), 'projeto.json'), 'utf-8'));
        fontePlano = p.stages?.['plano_de_aula']?.fonte || 'ia';
      } catch { /* sem projeto.json — trata como ia */ }

      // Elegibilidade depende exclusivamente de mudança real de conteúdo
      // detectada (similaridade <= 0.90) — ter melhorias pendentes na lista
      // NÃO basta. Uma versão anterior incluía aulas sem mudança de conteúdo
      // só por terem melhorias pendentes (pensando em melhorias só-do-plano),
      // mas isso fazia o plano ser realinhado mesmo quando toda melhoria de
      // conteúdo foi rejeitada (truncamento, gate de score, rede de segurança
      // de duplicação) — sem mudança real de conteúdo, o plano deve permanecer
      // intocado para aquela aula.
      const alteradas = metricasPorAula.filter(m => m.similaridade <= 0.90);
      const planoAulaBase = sess.planoAula || readMemory(sess, 'plano_de_aula');

      if (fontePlano === 'usuario') {
        realinhamentoLog.push('Plano de aula é versão do usuário — realinhamento automático pulado. Regenere o plano manualmente se quiser absorver as melhorias.');
        send(res, { type: 'progress', message: 'Plano de aula do usuário — realinhamento automático pulado' });
      } else if (!alteradas.length) {
        realinhamentoLog.push('Nenhuma aula com alteração de conteúdo ou melhorias pendentes de plano — plano de aula mantido.');
      } else if (!planoAulaBase) {
        realinhamentoLog.push('Plano de aula não encontrado (sessão e disco) — realinhamento pulado.');
      } else {
        let planoAula = planoAulaBase;
        const ementaRef = sess.ementa || readMemory(sess, 'ementa');
        const planoEnsinoRef = sess.planoEnsino || readMemory(sess, 'plano_de_ensino');
        const alertasEscopo = [];

        for (const m of alteradas) {
          const i = m.aulaIndex - 1;
          const aula = novasPorAula[i];
          if (!aula) continue;
          send(res, { type: 'progress', message: `Realinhando plano da aula ${i + 1} de ${novasPorAula.length}: ${aula.titulo}` });
          try {
            const planoAulaTrechoAtual = extractLessonBlock(planoAula, i);
            const skill = skills.realinharPlanoAulaSkill({
              nome: sess.config.nome, duracao: sess.config.duracao,
              nivel: sess.config.nivel, publico: sess.config.publico,
              aula, index: i, total: novasPorAula.length,
              planoAulaTrechoAtual,
              conteudoMelhorado: aula.texto,
              ementa: ementaRef, planoEnsinoResumo: planoEnsinoRef,
              melhorias: observacoes[i]?.melhorias,
              metodologia: getMetodologia(sess), bnccContext
            });
            const completion = await chamarOpenAI('chat', {
              model: skill.model,
              messages: [
                { role: 'system', content: skill.system },
                { role: 'user', content: skill.user }
              ]
            }, { signal: client.signal }, { nome: 'aplicar-melhorias.realinhar' });
            addUsage(completion.usage, sess);
            const bruto = completion.choices[0]?.message?.content?.trim() || '';
            if (!bruto) {
              realinhamentoLog.push(`Aula ${i + 1} (${aula.titulo}): resposta vazia — seção do plano mantida.`);
              continue;
            }
            const { secao, alertas } = extractScopeAlerts(bruto);
            alertas.forEach(a => alertasEscopo.push(`Aula ${i + 1} (${aula.titulo}): ${a}`));
            // Remove heading redundante caso o modelo o tenha incluído
            const corpo = secao.replace(/^#\s*Aula\s+\d+:[^\n]*\n+/i, '');
            const planoAntigoSemHeading = planoAulaTrechoAtual.replace(/^#\s*Aula\s+\d+:[^\n]*\n+/i, '');
            // Detector de mudança do plano realinhado: texto inteiro, mesma
            // razão da métrica do ciclo.
            const similaridadePlano = textSimilarity(planoAntigoSemHeading, corpo, { limitePalavras: Infinity });
            if (similaridadePlano >= LIMIAR_SECAO_SUSPEITA) {
              inconsistenciasVerificacao.push(
                `Aula ${i + 1} (${aula.titulo}) — seção do PLANO DE AULA: realinhada, mas ${Math.round(similaridadePlano * 100)}% similar à anterior — possivelmente sem mudança real.`
              );
            }
            planoAula = replaceLessonBlock(planoAula, i, corpo);
            realinhamentoLog.push(`Aula ${i + 1} (${aula.titulo}): seção do plano realinhada.`);
          } catch (e) {
            if (ehErroDeGovernanca(e)) throw e;
            logger.error(`Erro ao realinhar plano da aula ${i + 1}:`, e.message);
            realinhamentoLog.push(`Aula ${i + 1} (${aula.titulo}): falha no realinhamento (${e.message}) — seção mantida.`);
          }
        }

        sess.planoAula = planoAula;
        planoAulaAtualizado = planoAula;
        await persistStage(sess, 'plano_de_aula', 'Plano de Aula', planoAula);
        if (alertasEscopo.length) {
          realinhamentoLog.push('**Alertas de escopo — ementa/plano de ensino NÃO foram alterados; avalie manualmente:**');
          alertasEscopo.forEach(a => realinhamentoLog.push(`- ${a}`));
        }
        send(res, { type: 'progress', message: 'Plano de aula realinhado com o conteúdo melhorado' });
      }
    } catch (e) {
      if (ehErroDeGovernanca(e)) throw e;
      logger.error('Erro na fase de realinhamento:', e.message);
      realinhamentoLog.push(`Falha geral no realinhamento: ${e.message} — melhorias já aplicadas foram preservadas.`);
    }
    if (realinhamentoLog.length) {
      reportSections.push(
        `## Realinhamento de Planos\n\n` +
        realinhamentoLog.map(l => (l.startsWith('-') || l.startsWith('**')) ? l : `- ${l}`).join('\n')
      );
    }

    // Checagem de termo-chave — roda uma única vez, com conteúdo e plano já
    // finalizados: um termo pedido numa melhoria pode legitimamente ter sido
    // endereçado em qualquer um dos dois documentos.
    const planoFinalParaChecagem = planoAulaAtualizado || sess.planoAula || readMemory(sess, 'plano_de_aula') || '';
    observacoes.forEach((obs, idx) => {
      const conteudoFinal = novasPorAula[idx]?.texto || '';
      (obs?.melhorias || []).forEach((melhoria, n) => {
        const termosVistos = new Set();
        extrairTermosEsperados(melhoria).forEach(termo => {
          const chave = normalizeTitulo(termo);
          if (!chave || termosVistos.has(chave)) return;
          termosVistos.add(chave);
          if (termoAusente(termo, conteudoFinal, planoFinalParaChecagem)) {
            inconsistenciasVerificacao.push(
              `Aula ${idx + 1} (${obs.titulo}) — melhoria ${n + 1} ("${melhoria}"): termo esperado ausente: "${termo}" (não encontrado no conteúdo nem no plano de aula).`
            );
          }
        });
      });
    });
    if (inconsistenciasVerificacao.length) {
      reportSections.push(
        `## Verificação Automática — Possíveis Inconsistências\n\n` +
        `_Checagem mecânica e independente da autoavaliação do modelo acima — não bloqueia a persistência, é só um sinal para revisão humana._\n\n` +
        inconsistenciasVerificacao.map(l => `- ${l}`).join('\n')
      );
    }

    // Gravar meta.json com métricas do ciclo
    if (cicloDir && metricasPorAula.length > 0) {
      try {
        const simMedia = metricasPorAula.reduce((s, m) => s + m.similaridade, 0) / metricasPorAula.length;
        fs.writeFileSync(path.join(cicloDir, 'meta.json'), JSON.stringify({
          ciclo: Number(numeroCiclo),
          dataHora: new Date().toISOString(),
          totalAulas: aulas.length,
          totalComObservacoes: observacoes.filter(o => o.observacoes?.length > 0).length,
          similaridadeMedia: Math.round(simMedia * 100) / 100,
          similaridadePorAula: metricasPorAula,
          scoresPorAula
        }, null, 2), 'utf-8');
      } catch (e) { logger.error('Erro ao gravar meta.json:', e.message); }
    }

    // Histórico de scores (gate/convergência) — só considera aulas com score
    // válido nos dois lados (exclui não avaliadas por falha técnica e aulas
    // aceitas por força do marcador [user], que não têm score computado).
    const avaliadas = scoresPorAula.filter(s => s.scoreOriginal !== null && s.scoreCandidato !== null);
    if (avaliadas.length) {
      const ganhoMedio = Math.round(
        (avaliadas.reduce((s, a) => s + (a.scoreCandidato - a.scoreOriginal), 0) / avaliadas.length) * 100
      ) / 100;
      persistScoreHistorico(sess, {
        ciclo: Number(numeroCiclo),
        dataHora: new Date().toISOString(),
        formulaVersao: avaliacao.FORMULA_VERSAO,
        porAula: scoresPorAula,
        ganhoMedio
      });
    }
    if (scoresPorAula.length) {
      reportSections.push(
        `## Scores do Ciclo\n\n` +
        scoresPorAula.map(s => {
          if (s.forcada) return `- Aula ${s.aula} (${s.titulo}): aceita (modo estruturado — gate de score desativado)`;
          if (s.scoreOriginal === null) return `- Aula ${s.aula} (${s.titulo}): não avaliada (falha técnica no julgamento)`;
          return `- Aula ${s.aula} (${s.titulo}): ${s.scoreOriginal.toFixed(2)} → ${s.scoreCandidato.toFixed(2)} — ${s.aceita ? '✅ aceita' : '❌ rejeitada'}`;
        }).join('\n')
      );
    }

    try {
      const now = new Date();
      const ts = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0')
      ].join('') + '_' + [
        String(now.getHours()).padStart(2, '0'),
        String(now.getMinutes()).padStart(2, '0'),
        String(now.getSeconds()).padStart(2, '0')
      ].join('');
      const auditSection = buildAuditSection(metricasPorAula);
      const reportText = reportSections.join('\n\n---\n\n') + auditSection;
      const reportDoc = buildDocx(sess.config, 'Relatório de Melhorias Aplicadas', reportText, []);
      const reportBuffer = await Packer.toBuffer(reportDoc);
      fs.writeFileSync(path.join(courseRootDir(sess), `melhorias_aplicadas_${ts}.docx`), reportBuffer);
    } catch (e) { logger.error('Erro ao gerar relatório timestampado:', e.message); }

    send(res, { type: 'progress', message: 'Concluído' });
    send(res, { type: 'done', fullText, ...(planoAulaAtualizado ? { planoAula: planoAulaAtualizado } : {}) });
  } catch (err) {
    logger.error(err);
    send(res, { type: 'error', message: err.message || 'Erro ao aplicar melhorias' });
  } finally {
    pararPing();
    res.end();
  }
});

// ── POST /api/finalizar-conteudo — Etapa 6 (gera documento final) ────────────
app.post('/api/finalizar-conteudo', async (req, res) => {
  const sess = getSession(req, res);
  if (barrarSemProjetoJson(sess, res)) return;

  const conteudo = sess.conteudo || readMemory(sess, 'conteudo');
  if (!conteudo) {
    return res.status(400).json({ error: 'Sem conteúdo para finalizar. Conclua a Etapa 5.' });
  }

  try {
    sess.conteudoFinal = conteudo;
    const nomeSlug = (sess.config.nome || 'curso').replace(/\s+/g, '_');
    const filename = `${nomeSlug}_conteudo_final.docx`;
    const scrDir = courseScrDir(sess);
    const rootDir = courseRootDir(sess);

    fs.writeFileSync(path.join(scrDir, 'conteudo_final.txt'), conteudo, 'utf-8');
    const doc = buildDocx(sess.config, 'Conteúdo Final do Curso', conteudo, []);
    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(path.join(rootDir, 'conteudo_final.docx'), buffer);
    saveProject(sess, { baseName: 'conteudo_final', fonte: 'ia' });

    // Sempre retorna JSON com o caminho salvo — o arquivo já está em disco
    // (em pastaProjeto se configurado, ou em saídas/{slug}/).
    res.json({ ok: true, saved: true, path: path.join(rootDir, 'conteudo_final.docx') });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── Dev seed (apenas fora de produção) ──────────────────────────────────────
if (process.env.ENABLE_DEV_SEED === 'true') {
  app.get('/api/dev/seed', (req, res) => {
    const sess = getSession(req, res);

    const comBncc = req.query.bncc === 'true';
    const publico = req.query.publico || 'adultos'; // 'adultos' | 'basica'

    sess.config = {
      nome: 'Python para Iniciantes',
      publico: 'Estudantes sem experiência em programação',
      carga: 4,
      duracao: 60,
      nivel: 'básico',
      objetivos: 'Compreender lógica de programação, variáveis, funções e manipulação de listas em Python.',
      modalidade: 'presencial',
      preRequisitos: 'Nenhum pré-requisito técnico necessário.',
      proporcaoTeoricoPratico: '40% teoria / 60% prática'
    };

    sess.metodologia = comBncc
      ? 'Aprendizagem Baseada em Projetos (ABP) com integração de competências digitais da BNCC. Cada módulo culmina em um mini-projeto aplicado, estimulando pensamento computacional e resolução de problemas reais.'
      : 'Metodologia ativa com demonstração ao vivo e coding junto (live coding). O instrutor programa ao vivo enquanto os alunos reproduzem, favorecendo aprendizado por imitação e correção imediata de erros.';

    if (comBncc) {
      if (publico === 'basica') {
        sess.bncc = {
          ativo: true,
          publico: 'basica',
          nivel: 'ef2',
          itens: [
            { id: 'ef2-co5a06', codigo: 'EF06CO05', descricao: 'Identificar as etapas para a resolução de um problema, fazendo analogia ao princípio de funcionamento de um algoritmo.' },
            { id: 'ef2-co5a07', codigo: 'EF07CO04', descricao: 'Criar e testar algoritmos para resolução de problemas com estruturas de repetição e decisão.' },
            { id: 'ef2-co5a09', codigo: 'EF09CO03', descricao: 'Produzir soluções computacionais para problemas do cotidiano, usando linguagem de programação em bloco ou textual.' }
          ]
        };
      } else {
        sess.bncc = {
          ativo: true,
          publico: 'adultos',
          nivel: 'competencias',
          itens: [
            { id: 'cg2', titulo: 'Competência 2 — Pensamento Científico, Crítico e Criativo', descricao: 'Exercitar a curiosidade intelectual e recorrer à ciência, à tecnologia para investigar causas, elaborar e testar hipóteses.' },
            { id: 'cg5', titulo: 'Competência 5 — Cultura Digital', descricao: 'Compreender, utilizar e criar tecnologias digitais de informação e comunicação de forma crítica, significativa e ética.' }
          ]
        };
      }
    } else {
      sess.bncc = { ativo: false, publico: null, nivel: null, itens: [] };
    }

    sess.ementa = `**Python para Iniciantes** é um curso introdutório de 4 horas voltado a estudantes sem experiência em programação.
O curso aborda desde a instalação do ambiente até a criação de pequenos scripts com funções e listas, desenvolvendo raciocínio lógico e familiaridade com a sintaxe Python de forma gradual e prática.`;

    sess.pesquisa = `## Pesquisa de Mercado — Python para Iniciantes

Python é consistentemente listado como a linguagem mais popular para iniciantes (Stack Overflow Developer Survey 2024).
Certificações relevantes: PCEP (Python Certified Entry-Level Programmer) — Python Institute.
Ferramentas do ecossistema: VS Code, Jupyter Notebook, Google Colab (sem instalação local).
Tendência: cursos com foco em projetos mínimos (mini-projetos) têm maior taxa de conclusão.

**Fontes:** python.org, tiobe.com, stackoverflow.com/survey/2024`;

    sess.planoEnsino = `## Plano de Ensino — Python para Iniciantes

**Módulo 1 – Fundamentos**
Carga: 2h | Ambientação com Python, variáveis e tipos de dados.

**Módulo 2 – Estruturas de Dados**
Carga: 2h | Listas, iteração e funções.

**Metodologia:** Aulas expositivas com exemplos ao vivo e exercícios práticos no Jupyter Notebook.
**Avaliação:** Mini-projeto final (calculadora simples em Python).
**Bibliografia:** "Automate the Boring Stuff with Python" — Al Sweigart (gratuito online).`;

    sess.planoAula = `## Planos de Aula

### Aula 1 — Introdução ao Python e Ambiente
**Duração:** 60 min | **Módulo:** Módulo 1 – Fundamentos
- 0–10 min: Apresentação e motivação
- 10–30 min: Instalação do VS Code e primeira linha de código
- 30–50 min: Variáveis e tipos (int, str, float)
- 50–60 min: Exercício: calcular área de um retângulo

### Aula 2 — Condicionais e Entrada do Usuário
**Duração:** 60 min | **Módulo:** Módulo 1 – Fundamentos
- 0–10 min: Revisão da aula anterior
- 10–35 min: if/elif/else com exemplos
- 35–55 min: input() e conversão de tipos
- 55–60 min: Exercício: verificador de idade

### Aula 3 — Listas e Laços
**Duração:** 60 min | **Módulo:** Módulo 2 – Estruturas de Dados
- 0–10 min: O que é uma lista?
- 10–35 min: for, while, range()
- 35–55 min: Métodos de lista: append, remove, sort
- 55–60 min: Exercício: calcular média de notas

### Aula 4 — Funções e Mini-Projeto
**Duração:** 60 min | **Módulo:** Módulo 2 – Estruturas de Dados
- 0–10 min: O que são funções e por que usá-las?
- 10–35 min: def, parâmetros, return
- 35–60 min: Mini-projeto: calculadora com menu interativo`;

    sess.aulas = [
      { titulo: 'Introdução ao Python e Ambiente', modulo: 'Módulo 1 – Fundamentos', objetivos: 'Instalar o ambiente; escrever o primeiro script; trabalhar com variáveis e tipos básicos' },
      { titulo: 'Condicionais e Entrada do Usuário', modulo: 'Módulo 1 – Fundamentos', objetivos: 'Usar if/elif/else; capturar entrada do usuário com input(); converter tipos de dados' },
      { titulo: 'Listas e Laços', modulo: 'Módulo 2 – Estruturas de Dados', objetivos: 'Criar e manipular listas; usar for e while; aplicar métodos append, remove e sort' },
      { titulo: 'Funções e Mini-Projeto', modulo: 'Módulo 2 – Estruturas de Dados', objetivos: 'Definir funções com def/return; organizar código; construir uma calculadora interativa' }
    ];

    const aulaTextos = [
      `# Aula 1 — Introdução ao Python e Ambiente

## Por que Python?
Python é uma das linguagens mais populares do mundo (TIOBE Index 2024). Sua sintaxe é próxima do inglês simples, o que reduz a carga cognitiva para iniciantes.

## Instalação
1. Acesse python.org/downloads e baixe a versão mais recente.
2. Durante a instalação no Windows, marque **"Add Python to PATH"**.
3. Instale o VS Code (code.visualstudio.com) e a extensão Python.

## Variáveis e Tipos
\`\`\`python
nome = "Ana"          # str
idade = 22            # int
altura = 1.68         # float
ativo = True          # bool
\`\`\`

Python é dinamicamente tipado: o tipo é inferido automaticamente.

## Exercício
Calcule a área de um retângulo lido do usuário:
\`\`\`python
base = float(input("Base: "))
altura = float(input("Altura: "))
print("Área:", base * altura)
\`\`\``,

      `# Aula 2 — Condicionais e Entrada do Usuário

## Estrutura if/elif/else
Permite executar blocos de código condicionalmente.

\`\`\`python
nota = float(input("Digite sua nota: "))
if nota >= 7:
    print("Aprovado")
elif nota >= 5:
    print("Recuperação")
else:
    print("Reprovado")
\`\`\`

## Função input()
Sempre retorna uma string — use int() ou float() para converter.

\`\`\`python
ano = int(input("Ano de nascimento: "))
idade = 2024 - ano
print(f"Você tem {idade} anos.")
\`\`\`

## Exercício
Verificador de categoria de IMC com if/elif/else.`,

      `# Aula 3 — Listas e Laços

## Listas
Coleção ordenada e mutável de valores.

\`\`\`python
notas = [8.5, 7.0, 9.2, 6.8]
notas.append(7.5)   # adiciona ao final
notas.sort()         # ordena
\`\`\`

## Laço for
\`\`\`python
for nota in notas:
    print(nota)
\`\`\`

## range()
\`\`\`python
for i in range(5):   # 0, 1, 2, 3, 4
    print(i)
\`\`\`

## Exercício
Calcule a média de uma lista de notas digitadas pelo usuário.`,

      `# Aula 4 — Funções e Mini-Projeto

## Definindo Funções
\`\`\`python
def saudacao(nome):
    return f"Olá, {nome}!"

print(saudacao("Maria"))
\`\`\`

## Parâmetros e Retorno
Funções podem receber múltiplos parâmetros e retornar qualquer valor.

\`\`\`python
def media(valores):
    return sum(valores) / len(valores)
\`\`\`

## Mini-Projeto: Calculadora
\`\`\`python
def soma(a, b): return a + b
def subtracao(a, b): return a - b

opcao = input("Operação (s/m): ")
a, b = float(input("a: ")), float(input("b: "))
if opcao == "s":
    print(soma(a, b))
else:
    print(subtracao(a, b))
\`\`\``
    ];

    sess.conteudoPorAula = sess.aulas.map((aula, i) => ({
      titulo: aula.titulo,
      modulo: aula.modulo,
      objetivos: aula.objetivos,
      texto: aulaTextos[i]
    }));

    sess.conteudo = aulaTextos.join('\n\n---\n\n');

    // Persiste projeto.json para que o seed seja detectável por GET /api/projetos
    ['ementa','pesquisa','plano_de_ensino','plano_de_aula'].forEach((baseName, i) => {
      const conteudos = [sess.ementa, sess.pesquisa, sess.planoEnsino, sess.planoAula];
      try {
        const scrDir = courseScrDir(sess);
        fs.writeFileSync(path.join(scrDir, `${baseName}.txt`), conteudos[i] || '', 'utf-8');
      } catch {}
      saveProject(sess, { baseName, fonte: 'ia' });
    });

    res.json({
      ok: true,
      message: `Sessão populada com curso "Python para Iniciantes" (4 aulas). BNCC: ${comBncc ? `ativo (${sess.bncc.nivel})` : 'desativado'}. Acesse http://localhost:3000 e vá para a Etapa 5★, Agente de Qualidade ou PPC.`,
      config: { nome: sess.config.nome },
      bncc: sess.bncc.ativo ? { nivel: sess.bncc.nivel, itens: sess.bncc.itens.length } : 'desativado',
      metodologia: getMetodologia(sess).substring(0, 60) + '...',
      aulas: sess.aulas.map(a => a.titulo)
    });
  });
}

// ── Último recurso: erro que nenhuma rota tratou ───────────────────────────
/**
 * Transforma em resposta o erro que escapou de uma rota, em vez de deixar o
 * processo morrer. Registrado por último, depois de todas as rotas.
 * @param {Error} err
 * @param {express.Request} req
 * @param {express.Response} res
 * @param {express.NextFunction} _next - Exigido pelo Express para reconhecer o tratador.
 * @returns {void}
 */
function erroNaoTratado(err, req, res, _next) {
  logger.error(`[erro-nao-tratado] ${req.method} ${req.originalUrl}: ${err?.stack || err?.message || err}`);
  if (res.headersSent) {
    // SSE já em curso: o cliente espera eventos, não JSON — avisa pelo próprio
    // stream, que é o contrato das rotas SSE (ver spec sse-error-contract).
    if (String(res.getHeader('Content-Type') || '').includes('text/event-stream')) {
      try { send(res, { type: 'error', message: 'Erro interno do servidor.' }); } catch { /* stream já fechado */ }
    }
    try { res.end(); } catch { /* stream já fechado */ }
    return;
  }
  res.status(500).json({ error: 'Erro interno do servidor.' });
}
app.use(erroNaoTratado);

/**
 * Arquivo onde as falhas fatais ficam gravadas, para que o rastro sobreviva à
 * rolagem do terminal.
 *
 * Lido a cada chamada, e não fixado na carga do módulo, para o teste poder
 * apontá-lo ao diretório temporário sem sujar o repositório.
 * @returns {string} Caminho de `ARQUIVO_FALHAS` ou `falhas.log` na raiz do projeto.
 */
function arquivoDeFalhas() {
  return process.env.ARQUIVO_FALHAS || path.join(__dirname, 'falhas.log');
}

/**
 * Registra uma falha que não nasceu dentro de uma rota — rejeição de promessa
 * em callback de timer, exceção síncrona em handler de stream — **sem derrubar
 * o processo**.
 *
 * As sessões vivem só em memória: encerrar aqui apaga a geração em curso de
 * todos os projetos abertos, que é um preço alto demais para um defeito que
 * costuma atingir uma requisição só. O Node adverte que seguir depois de uma
 * exceção não tratada deixa o processo em estado indefinido — vale a advertência,
 * mas para uma ferramenta local de um usuário só o estrago de cair é maior e certo.
 *
 * O rastro vai para o console E para `arquivoDeFalhas()`, porque a queda que
 * motivou isto só aparecia na rolagem do terminal, que se perde. A máscara de
 * segredos do logger é aplicada ao texto gravado: o console já a recebe por
 * dentro do próprio logger.
 * @param {string} rotulo - Origem da falha (ex.: `excecao-nao-tratada`).
 * @param {*} erro - Erro, valor rejeitado ou qualquer coisa que o Node entregue.
 * @returns {void}
 * @example
 * registrarFalhaFatal('excecao-nao-tratada', new Error('boom'));
 * // console: {"nivel":"error","mensagem":"[excecao-nao-tratada] Error: boom
 at …"}
 * // falhas.log: [2026-12-08T23:14:18.000Z] excecao-nao-tratada ↵ Error: boom ↵ at …
 */
function registrarFalhaFatal(rotulo, erro) {
  const rastro = erro?.stack || erro?.message || String(erro);
  logger.error(`[${rotulo}] ${rastro}`);
  anexarAoArquivoDeFalhas(`[${new Date().toISOString()}] ${rotulo}
${logger.ocultar(rastro)}

`);
}

/**
 * Anexa um bloco ao arquivo de falhas sem deixar o erro de escrita escapar.
 *
 * Um disco cheio ou uma permissão negada não podem derrubar o processo **pelo
 * caminho da própria rede de segurança** — seria o defeito que ela existe para
 * evitar. Quem chama já mandou o essencial ao console.
 * @param {string} bloco - Texto já formatado e já com a máscara de segredos aplicada.
 * @returns {void}
 */
function anexarAoArquivoDeFalhas(bloco) {
  try {
    fs.appendFileSync(arquivoDeFalhas(), bloco);
  } catch { /* disco cheio ou sem permissão: o console já levou o rastro */ }
}

/**
 * Marca no arquivo de falhas que um processo do servidor subiu.
 *
 * A marca é na SUBIDA, e não no encerramento, porque o encerramento é
 * justamente o que não se consegue observar: medido neste projeto (Windows,
 * Node 22), um processo morto por supervisor — `node --watch` reiniciando por
 * mudança de arquivo, inclusive mudança feita pelo OneDrive ao sincronizar a
 * pasta — não recebe `SIGTERM`, `SIGINT`, `SIGHUP`, `SIGBREAK` nem evento
 * `exit`. Não existe instante em que ele possa escrever.
 *
 * O fim de um processo passa então a ser inferido pelo começo do seguinte:
 * duas subidas consecutivas **sem exceção entre elas** significam morte vinda
 * de fora; subida precedida de rastro significa que ele quebrou sozinho. Sem
 * esta linha, um `falhas.log` vazio depois de um sumiço é ambíguo — e foi essa
 * ambiguidade que fez a investigação de 08/12/2026 apontar para a causa errada.
 * @returns {void}
 * @example
 * registrarSubida();
 * // falhas.log: [2026-12-09T19:27:11.000Z] === subida pid=19060 sob=watch ===
 */
function registrarSubida() {
  // A marca do supervisor vai NA LINHA da subida porque é ela que uma
  // investigação futura lê: 47 subidas num dia só contam a história toda se
  // disserem que vinham de recarga automática, e não de quedas próprias.
  const sup = sobSupervisorDeRecarga() ? ' sob=watch' : '';
  anexarAoArquivoDeFalhas(`[${new Date().toISOString()}] === subida pid=${process.pid}${sup} ===\n`);
}

process.on('unhandledRejection', (motivo) => registrarFalhaFatal('rejeicao-nao-tratada', motivo));
process.on('uncaughtException', (erro) => registrarFalhaFatal('excecao-nao-tratada', erro));

// ── Start ───────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
if (require.main === module) {
  const avisoModelo = validarModeloPesquisa();
  if (avisoModelo) logger.warn(`[pesquisa] ${avisoModelo}`);
  for (const aviso of orcamento.validarModelos()) logger.warn(`[modelos] ${aviso.mensagem}`);
  const HOST = hostDeBind();
  setInterval(limparSessoesInativas, 30 * 60 * 1000).unref();
  // Antes de ouvir a porta: assim uma subida que morra em EADDRINUSE também
  // deixa marca. Sem isso "subiu e morreu na hora" ficaria igual a "não subiu".
  registrarSubida();
  if (sobSupervisorDeRecarga()) {
    logger.warn(geracaoSobWatchPermitida()
      ? '[watch] Recarga automática ligada E PERMITIR_GERACAO_SOB_WATCH definido: uma geração pode morrer no meio sem deixar rastro.'
      : '[watch] Recarga automática ligada (node --watch): as etapas geradoras vão RECUSAR iniciar. Use `npm run dev` para gerar curso.');
  }
  const servidor = app.listen(PORT, HOST, () => {
    logger.info(`Servidor rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (bind ${HOST})`);
  });
  // A falha ao abrir a porta PRECISA derrubar o processo: sem este handler ela
  // viraria `uncaughtException`, que agora é engolida, e o servidor ficaria de pé
  // sem atender ninguém — pior que cair, porque não se vê.
  servidor.on('error', (err) => {
    if (err?.code === 'EADDRINUSE') {
      logger.error(`[porta] A porta ${PORT} já está em uso — outro servidor está rodando. Feche-o ou suba este com outra PORT.`);
    } else {
      logger.error(`[porta] Falha ao abrir ${HOST}:${PORT}: ${err?.message || err}`);
    }
    process.exit(1);
  });
  // Timeouts explícitos: as rotas SSE da geração ficam abertas por horas, e os padrões
  // do Node (requestTimeout 300 s) podem encerrar a resposta em silêncio no meio de um
  // curso longo. 0 desliga o limite; o encerramento fica a cargo do abort do cliente e
  // dos timeouts por chamada (STALL_TIMEOUT_MS e makeAbortSignal).
  servidor.requestTimeout = 0;
  servidor.headersTimeout = 120_000;
  servidor.keepAliveTimeout = 120_000;
  servidor.timeout = 0;
}

module.exports = app;
module.exports.slugify = slugify;
module.exports.envolverAsync = envolverAsync;
module.exports.lerLogCuradoria = lerLogCuradoria;
module.exports.hostDeBind = hostDeBind;
module.exports.buildDocx = buildDocx;
module.exports.limparSessoesInativas = limparSessoesInativas;
module.exports.validarPastaProjeto = validarPastaProjeto;
module.exports.temasNaoCobertos = temasNaoCobertos;
module.exports.registrarFalhaFatal = registrarFalhaFatal;
module.exports.registrarSubida = registrarSubida;
module.exports.barrarEtapaEmCurso = barrarEtapaEmCurso;
module.exports.sobSupervisorDeRecarga = sobSupervisorDeRecarga;
module.exports.geracaoSobWatchPermitida = geracaoSobWatchPermitida;
module.exports.barrarSobWatch = barrarSobWatch;
module.exports.anexarGeracaoLog = anexarGeracaoLog;
module.exports.lerGeracaoLog = lerGeracaoLog;
module.exports.caminhoGeracaoLog = caminhoGeracaoLog;
module.exports.podarGeracaoLog = podarGeracaoLog;
module.exports.MAX_ENTRADAS_GERACAO_LOG = MAX_ENTRADAS_GERACAO_LOG;
module.exports.PODA_GERACAO_LOG_BYTES = PODA_GERACAO_LOG_BYTES;
module.exports.arquivoDeFalhas = arquivoDeFalhas;
// Expostos para os testes checarem a fronteira entre ler (não cria) e gravar (cria).
module.exports.scrPath = scrPath;
module.exports.courseScrDir = courseScrDir;
module.exports.sessions = sessions;
module.exports.clientAbort = clientAbort;
module.exports.combineSignals = combineSignals;
module.exports.streamSkillToClient = streamSkillToClient;
module.exports.detectStage = detectStage;
module.exports.buildPedagogicalContext = buildPedagogicalContext;
module.exports.replaceLessonBlock = replaceLessonBlock;
module.exports.extractLessonBlock = extractLessonBlock;
module.exports.extractScopeAlerts = extractScopeAlerts;
module.exports.extractResumoMelhorias = extractResumoMelhorias;
module.exports.parseMelhoriasEstruturadas = parseMelhoriasEstruturadas;
module.exports.isRespostaMelhoriasCompleta = isRespostaMelhoriasCompleta;
module.exports.acumulaTokenUsage = acumulaTokenUsage;
module.exports.mergeSecoesConteudo = mergeSecoesConteudo;
module.exports.parseSecoesFixas = parseSecoesFixas;
module.exports.removerEcoTitulo = removerEcoTitulo;
module.exports.buildDocx = buildDocx;
module.exports.limparUrlFonte = limparUrlFonte;
module.exports.comRateLimit = comRateLimit;
module.exports.isRetriable = isRetriable;
module.exports.baixarParaArquivo = baixarParaArquivo;
module.exports.fundamentacaoDaAula = fundamentacaoDaAula;
module.exports.obs = observabilidade;
module.exports.validarModeloPesquisa = validarModeloPesquisa;
module.exports.lerPesquisaMeta = lerPesquisaMeta;
module.exports.avaliarFontesPesquisa = avaliarFontesPesquisa;
module.exports.Packer = Packer;
module.exports.textSimilarity = textSimilarity;
module.exports.extrairTermosEsperados = extrairTermosEsperados;
module.exports.termoAusente = termoAusente;
module.exports.LIMIAR_SECAO_SUSPEITA = LIMIAR_SECAO_SUSPEITA;
module.exports.computeScoreDeterministico = computeScoreDeterministico;
module.exports.computeScoreComposto = computeScoreComposto;
module.exports.parseRubricaCriterios = parseRubricaCriterios;
module.exports.buildFocoSugerido = buildFocoSugerido;
module.exports.PESOS_RUBRICA = PESOS_RUBRICA;
module.exports.EPSILON_ACEITE = EPSILON_ACEITE;
module.exports.EPSILON_CONVERGENCIA = EPSILON_CONVERGENCIA;
module.exports.readScoreHistorico = readScoreHistorico;
module.exports.persistScoreHistorico = persistScoreHistorico;
module.exports.fundirAulasExcedentes = fundirAulasExcedentes;
module.exports.toleranciaFusaoAulas = toleranciaFusaoAulas;
module.exports.assinaturaAula = assinaturaAula;
module.exports.aulaJaCompleta = aulaJaCompleta;
module.exports.dimensionamentoAula = dimensionamentoAula;
module.exports.motivoDeRefazerPorDimensionamento = motivoDeRefazerPorDimensionamento;