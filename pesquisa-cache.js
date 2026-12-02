/**
 * @module pesquisa-cache
 * @description Cache em disco das consultas de pesquisa web. A chave é o hash do
 * prompt final + modelo + parâmetros, de modo que qualquer mudança na entrada gera
 * outra chave. Só respostas bem-sucedidas (texto + ao menos uma citação) são gravadas.
 * Variáveis: `PESQUISA_CACHE`, `PESQUISA_CACHE_TTL_DIAS`, `PESQUISA_CACHE_DIR`.
 */
'use strict';

// Cache local das consultas de pesquisa web (change otimizacao-de-tokens).
// A pesquisa é a etapa mais cara (cerca de 86% do custo na linha de base), então
// repetir a MESMA consulta com a MESMA entrada não chama a OpenAI de novo.
//
// A chave é o hash do prompt final + modelo + parâmetros da ferramenta: qualquer
// mudança em ementa, nível, público, modalidade, metodologia, consulta ou ano gera
// outra chave sozinha. Só respostas bem-sucedidas (texto + ao menos uma citação)
// entram; falha, resposta de memória e o fallback "sem pesquisa web" nunca são
// guardados. Arquivo corrompido ou de outra versão é ignorado, sem derrubar nada.
//
//   PESQUISA_CACHE=false          desliga leitura e gravação
//   PESQUISA_CACHE_TTL_DIAS=30    validade (0 desliga a leitura, mantendo a gravação)
//   PESQUISA_CACHE_DIR            pasta (padrão: .cache-pesquisa na raiz do app)

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSAO_FORMATO = 1;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Lê a configuração do cache a partir das variáveis de ambiente.
 * @param {Object<string, string>} [env=process.env]
 * @returns {{ligado: boolean, ttlDias: number, dir: string}} Cache ligado
 *   (`PESQUISA_CACHE` ≠ "false"), validade em dias (padrão 30; 0 desliga a leitura)
 *   e pasta (padrão `.cache-pesquisa` na raiz do app).
 */
function lerConfig(env = process.env) {
  const ligado = String(env.PESQUISA_CACHE ?? '').trim().toLowerCase() !== 'false';
  const bruto = String(env.PESQUISA_CACHE_TTL_DIAS ?? '').trim();
  const n = Number(bruto);
  const ttlDias = bruto !== '' && Number.isFinite(n) && n >= 0 ? n : 30;
  const dir = String(env.PESQUISA_CACHE_DIR ?? '').trim() || path.join(__dirname, '.cache-pesquisa');
  return { ligado, ttlDias, dir };
}

/**
 * Cria o cache de pesquisa web.
 * @param {Object} [opcoes]
 * @param {Object<string, string>} [opcoes.env=process.env] - Variáveis de configuração.
 * @param {function(): number} [opcoes.agora=Date.now] - Relógio (injetável nos testes).
 * @param {?{warn: Function}} [opcoes.logger=null] - Logger para avisos de entradas ignoradas.
 * @returns {{chave: Function, ler: Function, gravar: Function, lerConfig: Function}}
 * @example
 * const cache = criarCachePesquisa();
 * const k = cache.chave(skill, 4000);
 * const hit = cache.ler(k) ?? (await pesquisar(skill));
 */
function criarCachePesquisa({ env = process.env, agora = () => Date.now(), logger = null } = {}) {
  const aviso = (msg) => { try { logger?.warn?.(msg); } catch { /* log é opcional */ } };

  /**
   * Calcula a chave (SHA-256) de uma consulta a partir de versão do formato, modelo,
   * tamanho do contexto de busca, instruções, entrada e teto de saída.
   * @param {{model: (string|undefined), searchContextSize: (string|undefined), system: (string|undefined), user: (string|undefined)}} skill - Skill de pesquisa.
   * @param {?number} [maxOutputTokens=null] - Teto de tokens de saída da chamada.
   * @returns {string} Hash hexadecimal usado como nome do arquivo.
   */
  function chave(skill, maxOutputTokens = null) {
    const base = JSON.stringify([
      VERSAO_FORMATO, skill?.model || '', skill?.searchContextSize || 'medium',
      skill?.system || '', skill?.user || '', maxOutputTokens
    ]);
    return crypto.createHash('sha256').update(base).digest('hex');
  }

  const arquivo = (cfg, k) => path.join(cfg.dir, `${k}.json`);

  /**
   * Lê uma entrada do cache.
   * @param {string} k - Chave gerada por `chave()`.
   * @returns {?{texto: string, annotations: Object[], modelo: string, geradoEm: string, idadeDias: number}}
   *   A entrada válida, ou `null` se o cache estiver desligado ou a entrada estiver ausente, expirada ou corrompida.
   */
  function ler(k) {
    const cfg = lerConfig(env);
    if (!cfg.ligado || cfg.ttlDias === 0) return null;
    let bruto;
    try { bruto = fs.readFileSync(arquivo(cfg, k), 'utf-8'); } catch { return null; }
    let e;
    try { e = JSON.parse(bruto); } catch { aviso(`[pesquisa-cache] entrada ilegível ignorada (${k.slice(0, 12)})`); return null; }
    const geradoEm = Date.parse(e?.geradoEm);
    if (e?.versao !== VERSAO_FORMATO || typeof e.texto !== 'string' || !e.texto.trim()
      || !Array.isArray(e.annotations) || !e.annotations.length || !Number.isFinite(geradoEm)) {
      aviso(`[pesquisa-cache] entrada de outro formato ignorada (${k.slice(0, 12)})`);
      return null;
    }
    const idadeMs = agora() - geradoEm;
    if (idadeMs > cfg.ttlDias * DIA_MS) return null;
    return { texto: e.texto, annotations: e.annotations, modelo: e.modelo, geradoEm: e.geradoEm, idadeDias: Math.max(0, Math.floor(idadeMs / DIA_MS)) };
  }

  /**
   * Grava uma resposta bem-sucedida no cache (gravação atômica via arquivo temporário + rename).
   * Respostas sem texto ou sem citações não são gravadas.
   * @param {string} k - Chave gerada por `chave()`.
   * @param {{texto: string, annotations: Object[], modelo: string}} resposta - Resposta da pesquisa.
   * @returns {boolean} `true` se a entrada foi gravada.
   */
  function gravar(k, { texto, annotations, modelo }) {
    const cfg = lerConfig(env);
    if (!cfg.ligado) return false;
    if (!String(texto || '').trim() || !Array.isArray(annotations) || !annotations.length) return false;
    try {
      fs.mkdirSync(cfg.dir, { recursive: true });
      const destino = arquivo(cfg, k);
      const tmp = `${destino}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify({ versao: VERSAO_FORMATO, modelo, geradoEm: new Date(agora()).toISOString(), texto, annotations }), 'utf-8');
      fs.renameSync(tmp, destino);
      return true;
    } catch (err) {
      aviso(`[pesquisa-cache] não foi possível gravar a entrada: ${err.message}`);
      return false;
    }
  }

  return { chave, ler, gravar, lerConfig: () => lerConfig(env) };
}

module.exports = { criarCachePesquisa, lerConfig, VERSAO_FORMATO };
