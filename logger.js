/**
 * @module logger
 * @description Logger estruturado em JSON (uma linha por evento) com contexto da
 * requisição (etapa, aula, reqId) e máscara automática de segredos. Nível
 * controlado por `LOG_LEVEL` (debug | info | warn | error | silent).
 */
'use strict';

// Logger estruturado (change custo-e-logs): uma linha JSON por evento com
// nível, mensagem e contexto da requisição (etapa, aula, reqId). Sem
// dependência externa. Escreve via console.* (stdout para info, stderr para
// warn/error), então os testes continuam podendo silenciá-lo, e respeita
// LOG_LEVEL (debug | info | warn | error | silent; padrão info).
//
// Segredos nunca saem: chaves de API, cabeçalhos Authorization/Cookie e o
// valor literal de qualquer variável de ambiente com nome de segredo.

const NIVEIS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

const PADROES_SEGREDO = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [oculto]'],
  [/\b(?:pk|sk)-[A-Za-z0-9_-]{8,}/g, '[oculto]'],
  [/\b(authorization|cookie|set-cookie)\s*["']?\s*[:=]\s*[^\n"',}]+/gi, '$1=[oculto]'],
  [/\b(api[_-]?key|token|secret|password|senha|passphrase)\s*["']?\s*[:=]\s*[^\s"',;}]+/gi, '$1=[oculto]']
];

const NOME_SEGREDO = /(key|token|secret|password|senha|passphrase|authorization|cookie)/i;

/**
 * Lista os valores das variáveis de ambiente cujo nome indica segredo
 * (key, token, secret, password…), para que sejam ocultados nos logs.
 * Valores com menos de 8 caracteres são ignorados.
 * @param {Object<string, string>} env - Variáveis de ambiente (ex.: `process.env`).
 * @returns {string[]} Valores literais que nunca podem aparecer em um log.
 */
function valoresSecretosDoAmbiente(env) {
  return Object.entries(env)
    .filter(([nome, valor]) => NOME_SEGREDO.test(nome) && typeof valor === 'string' && valor.length >= 8)
    .map(([, valor]) => valor);
}

/**
 * Cria uma instância do logger estruturado.
 * @param {Object} [opcoes]
 * @param {Object<string, string>} [opcoes.env=process.env] - Fonte de `LOG_LEVEL` e dos segredos a ocultar.
 * @param {function(): ?{etapa: (string|undefined), meta: ({aula: (number|undefined)}|undefined), traceId: (string|undefined)}} [opcoes.contexto] -
 *   Devolve o contexto da requisição atual, incluído em cada linha.
 * @param {Console} [opcoes.saida=console] - Destino das linhas (stdout para info/debug, stderr para warn/error).
 * @returns {{debug: Function, info: Function, warn: Function, error: Function, log: Function, ocultar: function(string): string}}
 *   Métodos por nível; `log(nivel, msg, ...resto)` é o genérico e `ocultar` aplica a máscara de segredos.
 * @example
 * const logger = criarLogger({ contexto: () => ({ etapa: 'conteudo', traceId: 'abc' }) });
 * logger.info('Aula gerada', { palavras: 2300 });
 * // {"ts":"…","nivel":"info","etapa":"conteudo","reqId":"abc","mensagem":"Aula gerada","palavras":2300}
 */
function criarLogger({ env = process.env, contexto = () => null, saida = console } = {}) {
  const nivelAtual = () => NIVEIS[String(env.LOG_LEVEL || 'info').toLowerCase()] ?? NIVEIS.info;

  /**
   * Substitui segredos (valores do ambiente, tokens Bearer, chaves sk-/pk-, cookies) por `[oculto]`.
   * @param {*} texto - Texto a mascarar (convertido para string).
   * @returns {string} Texto sem segredos.
   */
  function ocultar(texto) {
    let t = String(texto);
    for (const v of valoresSecretosDoAmbiente(env)) t = t.split(v).join('[oculto]');
    for (const [re, sub] of PADROES_SEGREDO) t = t.replace(re, sub);
    return t;
  }

  /**
   * Converte um valor qualquer em texto para a mensagem do log.
   * @param {*} valor - Erro, string ou objeto.
   * @returns {string} Mensagem do erro, a própria string ou o JSON do valor.
   */
  function normalizar(valor) {
    if (valor instanceof Error) return valor.message;
    if (typeof valor === 'string') return valor;
    try { return JSON.stringify(valor); } catch { return String(valor); }
  }

  /**
   * Emite uma linha JSON no nível indicado, se o nível estiver habilitado.
   * Strings e erros em `resto` são juntados à mensagem (compatível com o antigo
   * `console.warn(msg, err.message)`); objetos simples viram campos extras do JSON.
   * @param {'debug'|'info'|'warn'|'error'} nivel - Nível do evento.
   * @param {*} mensagem - Mensagem principal.
   * @param {...*} resto - Complementos da mensagem ou campos extras.
   * @returns {void}
   */
  function emitir(nivel, mensagem, ...resto) {
    if (NIVEIS[nivel] < nivelAtual()) return;
    const extras = {};
    const partes = [normalizar(mensagem)];
    for (const r of resto) {
      if (r && typeof r === 'object' && !(r instanceof Error) && !Array.isArray(r)) Object.assign(extras, r);
      else partes.push(normalizar(r));
    }
    const ctx = contexto() || {};
    const linha = {
      ts: new Date().toISOString(),
      nivel,
      etapa: ctx.etapa,
      aula: ctx.meta?.aula,
      reqId: ctx.traceId,
      mensagem: partes.join(' '),
      ...extras
    };
    // Máscara aplicada a cada valor de texto (e por nome de campo), não à linha pronta: o JSON continua válido.
    const json = JSON.stringify(linha, (chave, valor) =>
      typeof valor !== 'string' ? valor : (chave && NOME_SEGREDO.test(chave) ? '[oculto]' : ocultar(valor)));
    if (nivel === 'error') saida.error(json);
    else if (nivel === 'warn') saida.warn(json);
    else saida.log(json);
  }

  return {
    debug: (...a) => emitir('debug', ...a),
    info: (...a) => emitir('info', ...a),
    warn: (...a) => emitir('warn', ...a),
    error: (...a) => emitir('error', ...a),
    log: emitir,
    ocultar
  };
}

module.exports = { criarLogger, NIVEIS };
