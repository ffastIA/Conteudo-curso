/**
 * @module orcamento
 * @description Governança de custo: tetos por escopo (projeto, dia e etapa) com
 * reserva antes da chamada e acerto depois, alertas, pausa, gasto persistido em
 * `scr/uso.json`, calibração da estimativa, perfis (Econômico/Padrão/Premium),
 * modelo por papel e gatilhos do disjuntor. Sem nenhum teto configurado, a
 * governança só contabiliza: nada é barrado, degradado ou reservado. O módulo não
 * conhece o Express; o servidor injeta a pasta do projeto e como emitir eventos SSE.
 * Ver `docs/governanca-de-custo.md`.
 */
'use strict';

// Governança de custo (change governanca-de-custo): tetos por escopo com reserva
// antes da chamada e acerto depois, alerta, pausa, gasto persistido em
// scr/uso.json, calibração da estimativa, perfis, roteamento de modelos por papel
// e gatilhos do disjuntor. Sem nenhum teto configurado, a governança só contabiliza
// (nada é barrado, degradado ou reservado). O módulo não conhece o Express: o
// servidor injeta onde fica a pasta do projeto e como emitir um evento SSE.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const custo = require('./custo');
const modelos = require('./config/modelos');

const FATOR_MIN = 0.5;
const FATOR_MAX = 3;
const ALFA_CALIBRACAO = 0.3;
const RESERVA_TTL_MS = 15 * 60_000;
const MAX_DISPAROS_GUARDADOS = 100;
/**
 * Ganho mínimo de nota para um ciclo de melhoria contar como ganho (mesmo limiar do gate de score).
 * @type {number}
 */
const EPSILON_GANHO_PADRAO = 0.02; // mesmo limiar do gate de ganho de nota (EPSILON_CONVERGENCIA)

/**
 * Perfis de custo embutidos, usados quando `config/perfis-custo.json` não existe ou é inválido.
 * Cada perfil define consultas de pesquisa, contexto de busca, modelo de redação,
 * limite de ciclos de melhoria, achados por dossiê e política do juiz forte.
 * @type {{padrao: string, ordem: string[], perfis: Object<string, Object>}}
 */
const PERFIS_PADRAO = {
  padrao: 'padrao',
  ordem: ['economico', 'padrao', 'premium'],
  perfis: {
    economico: { rotulo: 'Econômico', consultasPesquisa: 2, contextoBusca: 'low', modeloRedacao: 'economia', ciclosMelhoriaMax: 1, achadosDossie: 3, juizForte: 'nunca', disjuntorSemGanho: 'interrompe' },
    padrao: { rotulo: 'Padrão', consultasPesquisa: 4, contextoBusca: 'medium', modeloRedacao: 'conteudo', ciclosMelhoriaMax: 2, achadosDossie: 6, juizForte: 'duvidoso', disjuntorSemGanho: 'interrompe' },
    premium: { rotulo: 'Premium', consultasPesquisa: 5, contextoBusca: 'high', modeloRedacao: 'juiz', ciclosMelhoriaMax: 3, achadosDossie: 8, juizForte: 'sempre', disjuntorSemGanho: 'avisa' }
  }
};

/**
 * Converte em número positivo.
 * @param {*} v
 * @returns {?number} O número, ou `null` se não for finito e maior que zero.
 */
const numPositivo = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const arred = (n, casas = 6) => Number(Number(n).toFixed(casas));
const pad = (n) => String(n).padStart(2, '0');
/**
 * Data local no formato `AAAA-MM-DD`.
 * @param {Date} [d=new Date()]
 * @returns {string}
 */
const hojeLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * Estrutura inicial de `scr/uso.json`: gasto por dia/etapa/modelo, calibração, tetos,
 * perfil, alertas, pausa, disjuntor, unidades puladas e liberadas, modelos escolhidos e consumo bruto.
 * @returns {Object}
 */
function usoVazio() {
  return {
    versao: 1,
    dias: {}, etapas: {}, modelos: {}, calibracao: {},
    tetos: {}, limites: {}, perfil: null, degradarPendente: false,
    // `puladas`: unidades que o usuário mandou não gerar; `liberadas`: unidades que ele
    // mandou terminar apesar do disjuntor (vale só para a rodada em curso).
    alertas: {}, pausa: null, disjuntor: null, disparos: [], puladas: {}, liberadas: {},
    modelosEscolhidos: {}, // escolha do usuário por papel (change selecao-de-modelo-na-tela); `modelos` acima é o gasto por modelo
    consumo: { porEtapa: {}, porDia: {} } // tokens brutos por etapa/dia × modelo (change consumo-de-tokens-com-valor); o US$ é calculado na leitura
  };
}

const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Garante a forma de `uso.consumo`: arquivo antigo, sem o campo ou com tipo inválido vira consumo vazio.
 * @param {Object} uso
 * @returns {Object} O próprio `uso`, corrigido.
 */
function garantirConsumo(uso) {
  if (!ehObjeto(uso.consumo)) uso.consumo = {};
  if (!ehObjeto(uso.consumo.porEtapa)) uso.consumo.porEtapa = {};
  if (!ehObjeto(uso.consumo.porDia)) uso.consumo.porDia = {};
  return uso.consumo;
}

/**
 * Lê os perfis de custo de `config/perfis-custo.json` (ou de `PERFIS_CUSTO_PATH`).
 * @returns {{padrao: string, ordem: string[], perfis: Object<string, Object>}} Perfis do arquivo ou {@link PERFIS_PADRAO}.
 */
function lerPerfisConfig() {
  try {
    const filePath = process.env.PERFIS_CUSTO_PATH || path.join(__dirname, 'config', 'perfis-custo.json');
    const cfg = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (cfg && cfg.perfis && Array.isArray(cfg.ordem)) return cfg;
  } catch { /* usa o padrão embutido */ }
  return PERFIS_PADRAO;
}

/**
 * Lê a tabela de capacidades dos modelos (`config/modelos-capacidades.json`).
 * @returns {{modelos: Object, exigencias: Object<string, string[]>}}
 */
function lerCapacidades() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'config', 'modelos-capacidades.json'), 'utf-8'));
  } catch {
    return { modelos: {}, exigencias: {} };
  }
}

/**
 * Confere o modelo de cada papel com a tabela de capacidades (inclusive o modelo de
 * pesquisa definido pelos perfis). Só devolve avisos, nunca erro.
 * @param {Object<string, string>} [porPapel=modelos.modelosPorPapel()]
 * @param {Object} [tabela=lerCapacidades()]
 * @param {Object} [perfis=lerPerfisConfig().perfis]
 * @returns {string[]} Avisos para o log.
 */
function validarModelos(porPapel = modelos.modelosPorPapel(), tabela = lerCapacidades(), perfis = lerPerfisConfig().perfis) {
  const avisos = [];
  // O modelo de pesquisa que um perfil define (modeloPesquisa) também é conferido, como papel "pesquisa".
  const conferencias = Object.entries(porPapel).map(([papel, modelo]) => ({ papel, modelo, rotulo: papel }));
  for (const [id, p] of Object.entries(perfis || {})) {
    if (p?.modeloPesquisa) conferencias.push({ papel: 'pesquisa', modelo: p.modeloPesquisa, rotulo: `pesquisa, perfil ${p.rotulo || id}` });
  }
  for (const { papel, modelo, rotulo } of conferencias) {
    const conhecido = (tabela.modelos || {})[modelo];
    const exigidas = (tabela.exigencias || {})[papel] || [];
    if (!conhecido) {
      avisos.push({ papel, modelo, tipo: 'nao_conferido', mensagem: `O modelo "${modelo}" (papel ${rotulo}) não está na tabela de capacidades — a capacidade não pôde ser conferida.` });
      continue;
    }
    for (const cap of exigidas) {
      if (conhecido[cap] !== true) {
        avisos.push({ papel, modelo, tipo: 'sem_capacidade', capacidade: cap, mensagem: `O modelo "${modelo}" (papel ${rotulo}) está marcado sem "${cap}", que o papel exige.` });
      }
    }
  }
  return avisos;
}

/**
 * Modelos que o usuário pode escolher na tela para um papel: com preço na tabela
 * (senão o custo ficaria cego) e capacidades conhecidas que cumprem as exigências do papel.
 * @param {string} papel - `pesquisa`, `resumos`, `redacao`, `avaliacao` ou `juiz`.
 * @param {Object} [precos] - Tabela de preços.
 * @param {Object} [tabela=lerCapacidades()]
 * @returns {string[]}
 */
function modelosPermitidos(papel, precos = require('./observabilidade').carregarPrecos(), tabela = lerCapacidades()) {
  const exigidas = (tabela.exigencias || {})[papel] || [];
  return Object.keys(precos.porMilhaoDeTokens || {}).filter(m => {
    const c = (tabela.modelos || {})[m];
    return !!c && exigidas.every(cap => c[cap] === true);
  });
}

/**
 * Cria a governança de custo usada pelo servidor em cada chamada ao LLM.
 * @param {Object} [opcoes]
 * @param {function(Object): ?string} [opcoes.courseScrDir] - Pasta `scr/` do projeto da sessão.
 * @param {function(Object): void} [opcoes.emitir] - Emite um evento SSE (alerta, pausa, disjuntor, troca de perfil).
 * @param {{warn: Function}} [opcoes.logger=console]
 * @param {Object<string, string>} [opcoes.env=process.env] - Tetos (`ORCAMENTO_*`), `CUSTO_PERFIL` etc.
 * @param {function(): Date} [opcoes.agora] - Relógio (injetável nos testes).
 * @param {string} [opcoes.arquivoDiarioPadrao] - Arquivo global do gasto diário (`.uso-diario.json`).
 * @returns {Object} API da governança: estado e persistência (`usoDe`, `carregarUso`, `gravarUso`,
 *   `estado`, `saldoRestante`, `ajustar`, `consumoDe`), fluxo de cada chamada (`antes`, `depois`,
 *   `registrarErro`, `emUnidade`), perfis e papéis (`perfil`, `modeloPara`, `modeloDoPapel`…)
 *   e disjuntor (`gatilhoContinuacoes`, `gatilhoSemGanho`, `gatilhoLimiteCiclos`, `disparar`…).
 * @example
 * const reserva = governanca.antes(sess, 'conteudo', params);   // pode lançar (pausa/disjuntor)
 * const resp = await openai.chat.completions.create(params);
 * governanca.depois(sess, 'conteudo', reserva, { modelo, custoUsd, usage: resp.usage });
 */
function criarGovernanca({
  courseScrDir = () => null,
  emitir = () => {},
  logger = console,
  env = process.env,
  agora = () => new Date(),
  arquivoDiarioPadrao = path.join(__dirname, '.uso-diario.json')
} = {}) {
  const avisados = new Set();
  const avisarUma = (chave, msg) => {
    if (avisados.has(chave)) return;
    avisados.add(chave);
    logger.warn(msg);
  };
  const reservas = new Set();
  const unidadeAls = new AsyncLocalStorage();
  const errosSeguidos = new Map(); // etapa -> { codigo, n }

  // ── Estado de uso por projeto ───────────────────────────────────────────────
  /**
   * Chave do projeto da sessão: a pasta `scr/` do projeto ou, sem projeto, um ID aleatório fixado na sessão.
   * @param {Object} sess
   * @returns {string}
   */
  function chaveProjeto(sess) {
    const dir = courseScrDir(sess);
    if (dir) return dir;
    if (!sess.__orcId) Object.defineProperty(sess, '__orcId', { value: crypto.randomUUID(), enumerable: false });
    return sess.__orcId;
  }

  function arquivoUso(sess) {
    const dir = courseScrDir(sess);
    return dir ? path.join(dir, 'uso.json') : null;
  }

  /**
   * Lê `scr/uso.json` para a sessão (ao carregar, importar ou nomear um projeto).
   * @param {Object} sess
   * @returns {Object} Estado de uso.
   */
  function carregarUso(sess) {
    const arquivo = arquivoUso(sess);
    if (!arquivo || !fs.existsSync(arquivo)) return sess.uso || null;
    try {
      const lido = JSON.parse(fs.readFileSync(arquivo, 'utf-8'));
      if (!lido || typeof lido !== 'object' || Array.isArray(lido)) throw new Error('formato inválido');
      sess.uso = { ...usoVazio(), ...lido };
      garantirConsumo(sess.uso);
    } catch (err) {
      logger.warn(`[orcamento] uso.json ilegível (${err.message}) — iniciando com o gasto zerado nesse arquivo`);
      sess.uso = usoVazio();
    }
    return sess.uso;
  }

  /**
   * Estado de uso da sessão (carrega do disco na primeira vez).
   * @param {Object} sess
   * @returns {Object}
   */
  function usoDe(sess) {
    if (!sess.uso) sess.uso = usoVazio();
    return sess.uso;
  }

  /**
   * Grava `scr/uso.json` de forma atômica (arquivo temporário + rename).
   * @param {Object} sess
   */
  function gravarUso(sess) {
    const arquivo = arquivoUso(sess);
    if (!arquivo) return;
    // O temporário leva o PID no nome, então um resto de processo morto nunca é
    // reaproveitado: fica na pasta do curso para sempre. Em 10/12/2026 havia um
    // `uso.json.tmp-40868` órfão em disco, de uma escrita interrompida.
    const tmp = `${arquivo}.tmp-${process.pid}`;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(usoDe(sess), null, 2), 'utf-8');
      fs.renameSync(tmp, arquivo);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch { /* temporário ausente */ }
      avisarUma('gravar-uso', `[orcamento] não foi possível gravar uso.json: ${err.message}`);
    }
  }

  // ── Teto diário entre projetos (arquivo global) ─────────────────────────────
  // O arquivo é relido a cada uso (é minúsculo): assim o total reflete outros projetos e processos.
  let diarioDesligado = false;
  const arquivoDiario = () => (env.USO_DIARIO_FILE || arquivoDiarioPadrao);

  /**
   * Gasto do dia somando todos os projetos (arquivo global relido a cada uso).
   * @returns {number} Total em US$ (0 se for outro dia ou se o arquivo estiver inacessível,
   *   caso em que o teto diário é desligado com aviso).
   */
  function totalDiario() {
    if (diarioDesligado) return 0;
    const hoje = hojeLocal(agora());
    try {
      const j = JSON.parse(fs.readFileSync(arquivoDiario(), 'utf-8'));
      return j && j.data === hoje && Number.isFinite(j.totalUsd) ? j.totalUsd : 0; // outra data: o dia virou
    } catch (err) {
      if (err.code === 'ENOENT') return 0;
      diarioDesligado = true;
      avisarUma('diario', `[orcamento] o arquivo de gasto diário não pôde ser lido (${err.message}) — teto diário desligado`);
      return 0;
    }
  }

  /**
   * Soma um valor ao gasto diário global.
   * @param {number} usd
   */
  function somarDiario(usd) {
    const total = totalDiario();
    if (diarioDesligado) return;
    const tmp = `${arquivoDiario()}.tmp-${process.pid}`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ data: hojeLocal(agora()), totalUsd: arred(total + usd) }, null, 2), 'utf-8');
      fs.renameSync(tmp, arquivoDiario());
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch { /* temporário ausente */ }
      diarioDesligado = true;
      avisarUma('diario', `[orcamento] o arquivo de gasto diário não pôde ser gravado (${err.message}) — teto diário desligado`);
    }
  }

  // ── Tetos ───────────────────────────────────────────────────────────────────
  function lerTetoEnv(nome) {
    const bruto = env[nome];
    if (bruto === undefined || bruto === '') return null;
    const n = numPositivo(bruto);
    if (n === null) avisarUma(`env-${nome}`, `[orcamento] ${nome}="${bruto}" não é um número positivo — escopo sem teto`);
    return n;
  }

  /**
   * Tetos efetivos da sessão: ajustes feitos na tela vencem as variáveis de ambiente.
   * @param {Object} sess
   * @returns {{projeto: ?number, dia: ?number, etapa: ?number, alertaPct: number, margemPct: number}}
   *   Tetos em US$ (`null` = sem teto), percentual de alerta (padrão 80) e margem da reserva (padrão 15%).
   */
  function tetosDe(sess) {
    const ajustes = usoDe(sess).tetos || {};
    let projetoEnv = lerTetoEnv('ORCAMENTO_MAX_USD');
    if (projetoEnv === null && env.ORCAMENTO_USD !== undefined && env.ORCAMENTO_USD !== '') {
      projetoEnv = lerTetoEnv('ORCAMENTO_USD');
      avisarUma('depreciacao', '[orcamento] ORCAMENTO_USD foi substituída por ORCAMENTO_MAX_USD (continua aceita como sinônimo)');
    }
    const pct = Number(env.ORCAMENTO_ALERTA_PCT);
    const margem = Number(env.ORCAMENTO_MARGEM_PCT);
    return {
      projeto: numPositivo(ajustes.projeto) ?? projetoEnv,
      dia: numPositivo(ajustes.dia) ?? lerTetoEnv('ORCAMENTO_DIA_MAX_USD'),
      etapa: numPositivo(ajustes.etapa) ?? lerTetoEnv('ORCAMENTO_ETAPA_MAX_USD'),
      alertaPct: Number.isFinite(pct) && pct > 0 && pct <= 100 ? pct : 80,
      margemPct: Number.isFinite(margem) && margem >= 0 ? margem : 15
    };
  }

  const temTeto = (t) => t.projeto !== null || t.dia !== null || t.etapa !== null;

  /**
   * Escopos com teto que uma chamada da etapa consome (projeto, dia, etapa), com gasto e reservas.
   * @param {Object} sess
   * @param {string} etapa
   * @param {Object} [tetos=tetosDe(sess)]
   * @returns {Object[]}
   */
  function escoposDe(sess, etapa, tetos = tetosDe(sess)) {
    const uso = usoDe(sess);
    const proj = chaveProjeto(sess);
    const hoje = hojeLocal(agora());
    // O teto diário só é mantido quando configurado (evita criar o arquivo global sem necessidade);
    // se o arquivo global está inacessível, o escopo dia fica desligado.
    const gastoDia = tetos.dia !== null ? totalDiario() : 0;
    const tetoDia = tetos.dia !== null && !diarioDesligado ? tetos.dia : null;
    return [
      { nome: 'projeto', chave: `projeto:${proj}`, tetoUsd: tetos.projeto, gastoUsd: Number(sess.custoProjetoUsd || 0) },
      { nome: 'dia', chave: `dia:${hoje}`, tetoUsd: tetoDia, gastoUsd: gastoDia },
      { nome: 'etapa', chave: `etapa:${proj}:${etapa}`, tetoUsd: tetos.etapa, gastoUsd: Number(uso.etapas?.[etapa]?.usd || 0) }
    ];
  }

  // ── Reserva e acerto ────────────────────────────────────────────────────────
  function reservadoEm(chave) {
    const limite = Date.now() - RESERVA_TTL_MS;
    let soma = 0;
    for (const r of [...reservas]) {
      if (r.criadaEm < limite) { reservas.delete(r); continue; } // reserva esquecida (stream abandonado)
      if (r.chaves.includes(chave)) soma += r.valor;
    }
    return soma;
  }

  /**
   * Reserva um valor em todos os escopos, se couber em todos.
   * @param {Object[]} escopos
   * @param {number} valor - US$ estimados da chamada.
   * @returns {{ok: boolean, token: (string|undefined), escopo: (Object|undefined)}} Token da reserva ou o escopo que estourou.
   */
  function reservar(escopos, valor) {
    for (const e of escopos) {
      if (e.tetoUsd === null) continue;
      if (e.gastoUsd + reservadoEm(e.chave) + valor > e.tetoUsd + 1e-12) return { ok: false, escopo: e };
    }
    const token = { valor, chaves: escopos.filter(e => e.tetoUsd !== null).map(e => e.chave), criadaEm: Date.now() };
    reservas.add(token);
    return { ok: true, token };
  }

  const liberar = (token) => { if (token) reservas.delete(token); };

  /**
   * Fator de calibração de uma etapa, **só se tiver sido medido no escopo pedido**.
   *
   * Um fator medido por chamada não escala a estimativa de uma aula inteira, e
   * vice-versa: fora do seu escopo ele vale 1 (sem informação é melhor que
   * informação de outra base). Era o cruzamento dos dois que deflacionava a
   * estimativa por aula até o piso e fazia o disjuntor disparar sozinho.
   * @param {Object} uso - Estado de uso da sessão.
   * @param {string} etapa
   * @param {string} [escopo='chamada'] - `'chamada'` ou `'unidade'`.
   * @returns {number} Fator entre `FATOR_MIN` e `FATOR_MAX`, ou 1.
   */
  function fatorDe(uso, etapa, escopo = 'chamada') {
    const c = uso.calibracao?.[etapa];
    if (!c || (c.escopo || 'chamada') !== escopo) return 1;
    return limitar(Number(c.fator) || 1, FATOR_MIN, FATOR_MAX);
  }

  // ── Pausa ───────────────────────────────────────────────────────────────────
  /**
   * Pausa a geração porque um teto seria ultrapassado: grava a pausa, emite o evento SSE e lança o erro.
   * @param {Object} sess
   * @param {Object} escopo - Escopo que estourou.
   * @param {number} estimativaUsd
   * @throws {Error} Sempre, com a mensagem de teto atingido.
   */
  function pausar(sess, escopo, estimativaUsd) {
    const uso = usoDe(sess);
    const info = {
      escopo: escopo.nome,
      gastoUsd: arred(escopo.gastoUsd, 4),
      tetoUsd: arred(escopo.tetoUsd, 4),
      estimativaProximaUsd: arred(estimativaUsd, 4),
      opcoes: ['aumentar-teto', 'trocar-perfil', 'cancelar']
    };
    uso.pausa = { ...info, desde: agora().toISOString() };
    gravarUso(sess);
    emitir({ type: 'pausado_orcamento', ...info });
    const nomeEscopo = { projeto: 'do projeto', dia: 'diário', etapa: 'da etapa' }[escopo.nome];
    const varEnv = { projeto: env.ORCAMENTO_MAX_USD ? 'ORCAMENTO_MAX_USD' : (env.ORCAMENTO_USD ? 'ORCAMENTO_USD' : 'ORCAMENTO_MAX_USD'), dia: 'ORCAMENTO_DIA_MAX_USD', etapa: 'ORCAMENTO_ETAPA_MAX_USD' }[escopo.nome];
    const varTeto = numPositivo(uso.tetos?.[escopo.nome]) ? 'teto ajustado na tela' : varEnv;
    const usd = (n) => n.toFixed(n < 1 ? 4 : 2); // tetos pequenos precisam de mais casas para não aparecerem como 0,00
    const err = new Error(
      `Orçamento ${nomeEscopo} atingido: custo acumulado US$ ${usd(escopo.gastoUsd)} + próxima chamada ~US$ ${usd(estimativaUsd)} ` +
      `ultrapassa o teto de US$ ${usd(escopo.tetoUsd)} (${varTeto}). Aumente o teto ou troque o perfil e execute a etapa de novo para continuar de onde parou.`);
    err.code = 'ORCAMENTO_EXCEDIDO';
    err.detalhes = info;
    err.alreadyReported = false;
    throw err;
  }

  // ── Disjuntor: limites e disparo ────────────────────────────────────────────
  /**
   * Limites dos gatilhos do disjuntor (fator de custo, erros seguidos, continuações e ciclos extras liberados).
   * @param {Object} sess
   * @returns {Object}
   */
  function limitesDisjuntor(sess) {
    const l = usoDe(sess).limites || {};
    return {
      fatorCusto: numPositivo(l.fatorCusto) ?? numPositivo(env.DISJUNTOR_FATOR_CUSTO) ?? 2,
      errosSeguidos: Math.floor(numPositivo(l.errosSeguidos) ?? numPositivo(env.DISJUNTOR_ERROS_SEGUIDOS) ?? 3),
      ganhoMin: numPositivo(l.ganhoMin) ?? numPositivo(env.DISJUNTOR_GANHO_MIN) ?? EPSILON_GANHO_PADRAO,
      continuacoesExtra: Math.max(0, Math.floor(Number(l.continuacoesExtra) || 0)),
      ciclosExtra: Math.max(0, Math.floor(Number(l.ciclosExtra) || 0))
    };
  }

  /**
   * Dispara o disjuntor: registra o disparo, emite o evento SSE e devolve o erro para o chamador lançar.
   * @param {Object} sess
   * @param {('custo'|'erro_repetido'|'continuacoes'|'sem_ganho'|'limite_ciclos')} motivo
   * @param {Object} [opcoes]
   * @param {?string} [opcoes.unidade=null] - Aula ou módulo afetado.
   * @param {Object} [opcoes.valores={}] - Números exibidos na mensagem.
   * @returns {Error}
   */
  function disparar(sess, motivo, { unidade = null, valores = {} } = {}) {
    const uso = usoDe(sess);
    const registro = { motivo, unidade, valores, desde: agora().toISOString() };
    uso.disjuntor = { ...registro, resolvido: false };
    uso.disparos = [...(uso.disparos || []), registro].slice(-MAX_DISPAROS_GUARDADOS);
    gravarUso(sess);
    logger.warn(`[disjuntor] disparado: ${motivo}${unidade ? ` (${unidade})` : ''} ${JSON.stringify(valores)}`);
    emitir({ type: 'disjuntor', motivo, unidade, valores, opcoes: ['aumentar-limite', 'trocar-perfil', 'pular'] });
    const err = new Error(mensagemDisjuntor(motivo, unidade, valores));
    err.code = 'DISJUNTOR_DISPARADO';
    err.detalhes = registro;
    return err;
  }

  /**
   * Mensagem legível do disparo do disjuntor.
   * @param {string} motivo
   * @param {?string} unidade
   * @param {Object} valores
   * @param {Object} [opcoes]
   * @param {boolean} [opcoes.pendente=false] - A etapa foi BARRADA por um disparo
   *   anterior, em vez de disparar agora. Sem essa distinção, a tela repetia o
   *   rótulo da unidade antiga ("aula 2") no log de uma execução que estava na
   *   aula 1, e o disparo velho passava por novo.
   * @returns {string}
   */
  function mensagemDisjuntor(motivo, unidade, valores, { pendente = false } = {}) {
    const onde = unidade ? ` em ${unidade}` : '';
    const fim = pendente
      ? ' Esta etapa não começou: há um disparo ANTERIOR esperando sua decisão (aumentar o limite, trocar o perfil ou pular).'
      : ' Decida na tela (aumentar o limite, trocar o perfil ou pular) e execute a etapa de novo.';
    switch (motivo) {
      case 'custo': return `Disjuntor: o custo${onde} (US$ ${Number(valores.custoUsd || 0).toFixed(4)}) passou de ${valores.fator}× a estimativa (US$ ${Number(valores.estimativaUsd || 0).toFixed(4)}).${fim}`;
      case 'erro_repetido': return `Disjuntor: o mesmo erro (${valores.codigo}) se repetiu ${valores.vezes} vezes seguidas${onde}.${fim}`;
      case 'sem_ganho': return `Disjuntor: o último ciclo de melhoria elevou a nota em apenas ${valores.ganhoMedio} (mínimo ${valores.ganhoMin}).${fim}`;
      case 'limite_ciclos': return `Disjuntor: o perfil de custo permite ${valores.max} ciclo(s) de melhoria e este projeto já tem ${valores.ciclos}.${fim}`;
      case 'continuacoes': return `Disjuntor: as continuações${onde} chegaram ao limite sem terminar o texto.${fim}`;
      default: return `Disjuntor disparado (${motivo})${onde}.${fim}`;
    }
  }

  // ── Unidades de trabalho (aula/módulo) ──────────────────────────────────────
  /**
   * Executa `fn` como uma unidade de trabalho (aula ou módulo), acumulando o custo dela
   * para o gatilho de custo do disjuntor e calibrando a estimativa ao final.
   *
   * `estimativaBaseUsd` é a estimativa **sem** calibração: é ela que serve de
   * referência para medir o erro (custo real ÷ estimativa) no mesmo escopo em que
   * a estimativa é usada. O fator é aplicado aqui, uma vez, para o disjuntor —
   * quem chama não deve aplicá-lo de novo.
   * @param {Object} sess
   * @param {Object} [unidade]
   * @param {string} [unidade.etapa='conteudo'] - Etapa a que a unidade pertence.
   * @param {string} [unidade.tipo='aula']
   * @param {?number} [unidade.numero=null]
   * @param {number} [unidade.estimativaBaseUsd=0] - Custo esperado da unidade, sem calibração.
   * @param {function(): *} fn
   * @returns {Promise<*>} O retorno de `fn`.
   * @example
   * await governanca.emUnidade(sess, { numero: 2, estimativaBaseUsd: 0.0186 }, () => gerarAula());
   */
  function emUnidade(sess, { etapa = 'conteudo', tipo = 'aula', numero = null, estimativaBaseUsd = 0 } = {}, fn) {
    const base = Number(estimativaBaseUsd) || 0;
    const store = {
      etapa, tipo, numero, estimativaBaseUsd: base,
      estimativaUsd: arred(base * fatorDe(usoDe(sess), etapa, 'unidade'), 6),
      custo: 0, rotulo: numero !== null ? `${tipo} ${numero}` : tipo
    };
    return unidadeAls.run(store, async () => {
      const resultado = await fn();
      // Só o caminho de sucesso calibra: unidade interrompida (disjuntor, queda do
      // cliente) tem custo parcial, e aprender com ele empurraria a estimativa para
      // baixo justamente por causa da interrupção. Unidade liberada por decisão
      // `continuar` também não ensina: ela é uma exceção pontual autorizada, e
      // deixá-la subir o fator afrouxaria a proteção das demais — o oposto do que
      // essa decisão promete.
      if (base > 0 && store.custo > 0 && !unidadeLiberada(sess, store.rotulo)) {
        calibrarEscopo(usoDe(sess), etapa, store.custo / base, 'unidade');
        gravarUso(sess);
      }
      return resultado;
    });
  }

  /**
   * Dispara o disjuntor se a unidade atual já custou mais que `fatorCusto` × a estimativa.
   * Uma unidade liberada pelo usuário (decisão `continuar`) é ignorada: ele escolheu
   * terminar justamente aquela unidade sem afrouxar o limite das demais.
   * @param {Object} sess
   * @throws {Error} Erro do disjuntor.
   */
  function verificarUnidade(sess) {
    const u = unidadeAls.getStore();
    if (!u || !(u.estimativaUsd > 0)) return;
    if (unidadeLiberada(sess, u.rotulo)) return;
    const { fatorCusto } = limitesDisjuntor(sess);
    if (u.custo > fatorCusto * u.estimativaUsd) {
      throw disparar(sess, 'custo', {
        unidade: u.rotulo,
        valores: { custoUsd: arred(u.custo, 4), estimativaUsd: arred(u.estimativaUsd, 4), fator: fatorCusto }
      });
    }
  }

  // ── Perfis ──────────────────────────────────────────────────────────────────
  /**
   * Perfil padrão: `CUSTO_PERFIL`, se válido, ou o padrão da configuração.
   * @returns {string}
   */
  function perfilPadraoId() {
    const cfg = lerPerfisConfig();
    const pedido = (env.CUSTO_PERFIL || '').trim();
    if (!pedido) return cfg.padrao in cfg.perfis ? cfg.padrao : 'padrao';
    if (pedido in cfg.perfis) return pedido;
    avisarUma('perfil-env', `[orcamento] CUSTO_PERFIL="${pedido}" é desconhecido — usando "padrao"`);
    return 'padrao' in cfg.perfis ? 'padrao' : cfg.ordem[0];
  }

  /**
   * Perfil de custo ativo da sessão.
   * @param {Object} sess
   * @returns {Object} Configuração do perfil (ver {@link PERFIS_PADRAO}) acrescida do `id`.
   */
  function perfil(sess) {
    const cfg = lerPerfisConfig();
    const id = usoDe(sess).perfil && usoDe(sess).perfil in cfg.perfis ? usoDe(sess).perfil : perfilPadraoId();
    return { id, ...cfg.perfis[id] };
  }

  /**
   * Modelo escolhido pelo usuário para o papel, se ainda for permitido (senão é ignorado, com aviso).
   * @param {Object} sess
   * @param {string} papel
   * @returns {?string}
   */
  function escolhaDoPapel(sess, papel) {
    const escolhido = usoDe(sess).modelosEscolhidos?.[papel];
    if (!escolhido) return null;
    if (modelosPermitidos(papel).includes(escolhido)) return escolhido;
    avisarUma(`escolha-${papel}-${escolhido}`, `[orcamento] a escolha "${escolhido}" para o papel ${papel} não é mais permitida (sem preço ou capacidade) — usando o padrão do perfil`);
    return null;
  }

  /**
   * Modelo efetivo do papel: escolha do usuário > perfil e variáveis de ambiente > modelo original.
   * @param {Object} sess
   * @param {string} papel
   * @param {string} original
   * @returns {string}
   */
  function modeloDoPapel(sess, papel, original) {
    const escolhido = escolhaDoPapel(sess, papel);
    if (escolhido) return escolhido;
    const padrao = original ?? modelos.modelosPorPapel()[papel];
    if (papel === 'pesquisa') return perfil(sess).modeloPesquisa || padrao;
    return modelos.resolverModelo(papel, { modeloRedacao: perfil(sess).modeloRedacao, original: padrao });
  }

  /**
   * Desce um nível de perfil quando um alerta marcou a degradação. Só é aplicado entre unidades de trabalho.
   * Pode ser desligado com `CUSTO_DEGRADACAO_AUTOMATICA=false`.
   * @param {Object} sess
   * @returns {?string} ID do novo perfil, ou `null` se nada mudou.
   */
  function aplicarDegradacao(sess) {
    const uso = usoDe(sess);
    if (!uso.degradarPendente) return null;
    uso.degradarPendente = false;
    if (String(env.CUSTO_DEGRADACAO_AUTOMATICA || '').toLowerCase() === 'false') return null;
    const cfg = lerPerfisConfig();
    const atual = perfil(sess).id;
    const idx = cfg.ordem.indexOf(atual);
    if (idx <= 0) { gravarUso(sess); return null; }
    const novo = cfg.ordem[idx - 1];
    uso.perfil = novo;
    gravarUso(sess);
    emitir({ type: 'perfil_alterado', de: atual, para: novo, motivo: 'alerta de orçamento' });
    logger.warn(`[orcamento] perfil de custo reduzido de ${atual} para ${novo} (alerta de orçamento)`);
    return novo;
  }

  /**
   * Disparo do disjuntor ainda sem decisão do usuário: devolve o erro (e reemite o evento) em vez de gastar.
   * @param {Object} sess
   * @returns {?Error}
   */
  function bloqueioPendente(sess) {
    const uso = usoDe(sess);
    if (!uso.disjuntor || uso.disjuntor.resolvido) return null;
    emitir({ type: 'disjuntor', motivo: uso.disjuntor.motivo, unidade: uso.disjuntor.unidade, valores: uso.disjuntor.valores, pendente: true, opcoes: ['aumentar-limite', 'trocar-perfil', 'pular'] });
    const err = new Error(mensagemDisjuntor(uso.disjuntor.motivo, uso.disjuntor.unidade, uso.disjuntor.valores, { pendente: true }));
    err.code = 'DISJUNTOR_DISPARADO';
    err.detalhes = uso.disjuntor;
    return err;
  }

  /**
   * Chamado antes de cada chamada ao LLM: bloqueia se houver disjuntor pendente ou
   * unidade estourada, estima o custo e reserva o valor nos escopos com teto
   * (ou pausa a geração se não couber).
   * @param {Object} sess
   * @param {string} etapa
   * @param {Object} params - Parâmetros da chamada à OpenAI.
   * @returns {{token: ?string, base: number, valor: number}} Reserva, a passar para {@link depois}.
   * @throws {Error} Pausa por teto ou disjuntor.
   */
  function antes(sess, etapa, params) {
    const uso = usoDe(sess);
    const pendente = bloqueioPendente(sess);
    if (pendente) throw pendente;
    verificarUnidade(sess);

    const tetos = tetosDe(sess);
    const base = custo.estimarCustoChamada(params);
    if (!temTeto(tetos)) return { token: null, base, valor: 0 };

    const valor = base * fatorDe(uso, etapa) * (1 + tetos.margemPct / 100);
    const escopos = escoposDe(sess, etapa, tetos);
    const r = reservar(escopos, valor);
    if (!r.ok) pausar(sess, r.escopo, valor);
    return { token: r.token, base, valor };
  }

  /**
   * Soma o custo real ao gasto por dia, etapa e modelo e atualiza a calibração da estimativa.
   * @param {Object} sess
   * @param {string} etapa
   * @param {Object} dados
   * @param {string} dados.modelo
   * @param {number} dados.custoUsd - Custo real da chamada.
   * @param {Object} dados.usage - Usage normalizado.
   * @param {number} dados.base - Custo estimado (para a calibração).
   * @param {number} [dados.tarifaUsd=0] - Cobrança fixa por chamada.
   */
  function contabilizar(sess, etapa, { modelo, custoUsd, usage, base, tarifaUsd = 0 }) {
    const uso = usoDe(sess);
    const hoje = hojeLocal(agora());
    uso.dias[hoje] = { usd: arred((uso.dias[hoje]?.usd || 0) + custoUsd) };
    const e = uso.etapas[etapa] || { usd: 0, chamadas: 0 };
    uso.etapas[etapa] = { usd: arred(e.usd + custoUsd), chamadas: e.chamadas + 1 };
    if (modelo) {
      const m = uso.modelos[modelo] || { usd: 0, chamadas: 0, tokensEntrada: 0, tokensSaida: 0 };
      uso.modelos[modelo] = {
        usd: arred(m.usd + custoUsd), chamadas: m.chamadas + 1,
        tokensEntrada: m.tokensEntrada + (usage?.prompt_tokens || 0), tokensSaida: m.tokensSaida + (usage?.completion_tokens || 0)
      };
    }
    const real = custoUsd - tarifaUsd;
    const unidade = unidadeAls.getStore();
    if (unidade) unidade.custo += custoUsd;
    // Etapa dividida em unidades (aula) calibra no FIM da unidade, não aqui: o
    // fator aprendido por chamada não serve para escalar a estimativa de uma
    // unidade inteira, que soma várias chamadas. Misturar as duas bases foi o
    // que prendeu `conteudo` no piso 0,5 — metade da estimativa por aula — e
    // fez o disjuntor disparar em toda aula, por aritmética própria.
    if (unidade) return;
    if (base > 0 && real > 0) calibrarEscopo(uso, etapa, real / base, 'chamada');
  }

  /**
   * Atualiza o fator de calibração de uma etapa com uma razão real/estimado.
   *
   * O `escopo` diz contra o que a razão foi medida — `'chamada'` (uma chamada ao
   * modelo) ou `'unidade'` (uma aula inteira). Os dois não se misturam: ao mudar
   * de escopo o fator **recomeça do neutro** (1), em vez de puxar a média de
   * valores que mediam outra coisa. É isso que descarta, na primeira aula, o
   * fator por chamada gravado no `uso.json` de projetos anteriores a esta
   * separação — em um deles, `conteudo` estava preso no piso 0,5.
   * @param {Object} uso - Estado de uso da sessão.
   * @param {string} etapa
   * @param {number} razao - Custo real dividido pelo estimado, no mesmo escopo.
   * @param {string} escopo - `'chamada'` ou `'unidade'`.
   * @returns {void}
   * @example
   * calibrarEscopo(uso, 'conteudo', 0.0193 / 0.0186, 'unidade'); // fator ≈ 1,04
   */
  function calibrarEscopo(uso, etapa, razao, escopo) {
    if (!(razao > 0)) return;
    const anterior = uso.calibracao[etapa];
    const c = anterior && anterior.escopo === escopo ? anterior : { fator: 1, n: 0, escopo };
    c.fator = arred(limitar(c.fator * (1 - ALFA_CALIBRACAO) + razao * ALFA_CALIBRACAO, FATOR_MIN, FATOR_MAX), 4);
    c.n += 1;
    c.escopo = escopo;
    uso.calibracao[etapa] = c;
  }

  /**
   * Emite alerta ao passar de 80% de um teto e marca a degradação de perfil, se aplicável.
   * @param {Object} sess
   * @param {string} etapa
   */
  function verificarAlertas(sess, etapa) {
    const uso = usoDe(sess);
    const tetos = tetosDe(sess);
    if (!temTeto(tetos)) return;
    for (const e of escoposDe(sess, etapa, tetos)) {
      if (e.tetoUsd === null || e.tetoUsd <= 0) continue;
      const pct = (e.gastoUsd / e.tetoUsd) * 100;
      if (pct < tetos.alertaPct) continue;
      const chave = `${e.nome}:${e.nome === 'dia' ? hojeLocal(agora()) + ':' : ''}${e.tetoUsd}`;
      if (uso.alertas[chave]) continue;
      uso.alertas[chave] = agora().toISOString();
      emitir({ type: 'alerta_orcamento', escopo: e.nome, gastoUsd: arred(e.gastoUsd, 4), tetoUsd: arred(e.tetoUsd, 4), pct: Math.round(pct) });
      logger.warn(`[orcamento] alerta: escopo ${e.nome} em ${Math.round(pct)}% do teto (US$ ${e.gastoUsd.toFixed(4)} de US$ ${e.tetoUsd.toFixed(2)})`);
      uso.degradarPendente = true;
    }
  }

  /**
   * Soma os tokens da chamada em `uso.consumo` (por etapa e por dia, em cada modelo).
   * Vale também para modelo sem preço: os tokens entram no relatório, só o valor fica indisponível.
   * @param {Object} sess
   * @param {string} etapa
   * @param {string} modelo
   * @param {Object} usage
   * @param {number} buscasWeb
   */
  function registrarConsumo(sess, etapa, modelo, usage, buscasWeb) {
    const consumo = garantirConsumo(usoDe(sess));
    const dia = hojeLocal(agora());
    const entrada = Number(usage.prompt_tokens) || 0;
    const emCache = require('./observabilidade').tokensEmCache(usage);
    const saida = Number(usage.completion_tokens) || 0;
    for (const grupo of [consumo.porEtapa[etapa] ||= {}, consumo.porDia[dia] ||= {}]) {
      const c = grupo[modelo] ||= { chamadas: 0, tokensEntrada: 0, tokensEntradaEmCache: 0, tokensSaida: 0, buscasWeb: 0 };
      c.chamadas += 1;
      c.tokensEntrada += entrada;
      c.tokensEntradaEmCache += emCache;
      c.tokensSaida += saida;
      c.buscasWeb += buscasWeb;
    }
  }

  /**
   * Chamado depois de cada chamada ao LLM: libera a reserva, registra o consumo,
   * contabiliza o custo real, verifica alertas e grava `scr/uso.json`.
   * @param {Object} sess
   * @param {string} etapa
   * @param {?Object} reserva - Retorno de {@link antes}.
   * @param {Object} [resultado]
   * @param {string} [resultado.modelo]
   * @param {?number} [resultado.custoUsd] - Custo real (US$).
   * @param {Object} [resultado.usage]
   * @param {number} [resultado.tarifaUsd=0] - Cobrança fixa por chamada.
   * @param {number} [resultado.buscasWeb=0]
   * @param {boolean} [resultado.erro=false] - A chamada falhou (não zera a contagem de erros seguidos).
   * @param {boolean} [resultado.semCalibracao=false] - A chamada entra no gasto, mas NÃO
   *   calibra a estimativa da etapa. Para chamada auxiliar, de custo desprezível diante do
   *   da etapa: calibrar por ela ensinaria ao estimador que a etapa é barata (uma Etapa 2
   *   toda servida pelo cache deixaria só a auxiliar na amostra).
   */
  function depois(sess, etapa, reserva, { modelo, custoUsd, usage, tarifaUsd = 0, buscasWeb = 0, erro = false, semCalibracao = false } = {}) {
    if (reserva?.token) liberar(reserva.token);
    const ok = typeof custoUsd === 'number' && custoUsd >= 0 && !Number.isNaN(custoUsd);
    const temConsumo = !!modelo && !!usage && typeof usage === 'object';
    if (temConsumo) registrarConsumo(sess, etapa, modelo, usage, Number(buscasWeb) || 0);
    if (!ok && temConsumo) gravarUso(sess);
    if (ok) {
      const tetos = tetosDe(sess);
      if (tetos.dia !== null) somarDiario(custoUsd);
      contabilizar(sess, etapa, { modelo, custoUsd, usage, base: semCalibracao ? 0 : (reserva?.base || 0), tarifaUsd });
      verificarAlertas(sess, etapa);
      gravarUso(sess);
    }
    if (!erro) errosSeguidos.delete(`${chaveProjeto(sess)}:${etapa}`);
  }

  /**
   * Gatilho de erro repetido: o mesmo código de erro N vezes seguidas na mesma etapa.
   * @param {Object} sess
   * @param {string} etapa
   * @param {Error} err
   * @returns {?Error} Erro do disjuntor para o chamador lançar, ou `null`.
   */
  function registrarErro(sess, etapa, err) {
    if (!err || err.code === 'ORCAMENTO_EXCEDIDO' || err.code === 'DISJUNTOR_DISPARADO' || err.name === 'APIUserAbortError') return null;
    const codigo = String(err.status ?? err.code ?? err.name ?? 'erro');
    const chave = `${chaveProjeto(sess)}:${etapa}`;
    const atual = errosSeguidos.get(chave);
    const n = atual && atual.codigo === codigo ? atual.n + 1 : 1;
    errosSeguidos.set(chave, { codigo, n });
    const { errosSeguidos: limite } = limitesDisjuntor(sess);
    if (n >= limite) {
      errosSeguidos.delete(chave);
      return disparar(sess, 'erro_repetido', { unidade: etapa, valores: { codigo, vezes: n } });
    }
    return null;
  }

  // ── Política do juiz em cascata ─────────────────────────────────────────────
  /**
   * Política do juiz em cascata: decide se a comparação de versões usa o juiz forte.
   * Perfis "nunca"/"sempre" decidem direto; "duvidoso" usa o juiz forte quando o ganho
   * está perto do limiar ou quando as avaliações divergem muito.
   * @param {Object} sess
   * @param {{ganho: number, divergencia: number}} medidas
   * @returns {boolean}
   */
  function decidirJuizForte(sess, { ganho, divergencia }) {
    const politica = perfil(sess).juizForte;
    if (politica === 'nunca') return false;
    if (politica === 'sempre') return true;
    const margem = numPositivo(env.JUIZ_MARGEM_GANHO) ?? 0.05;
    const divMax = numPositivo(env.JUIZ_DIVERGENCIA_MAX) ?? 0.3;
    const limiar = EPSILON_GANHO_PADRAO;
    return (Number.isFinite(ganho) && Math.abs(ganho - limiar) <= margem) || (Number.isFinite(divergencia) && divergencia > divMax);
  }

  // ── Gatilhos explícitos (continuações, ciclo sem ganho) ─────────────────────
  /**
   * Gatilho de continuações: dispara o disjuntor quando uma unidade precisou de continuações demais.
   * @param {Object} sess
   * @param {string} unidade
   * @returns {Error}
   */
  function gatilhoContinuacoes(sess, unidade) {
    return disparar(sess, 'continuacoes', { unidade });
  }

  /**
   * Ciclo de melhoria sem ganho: interrompe nos perfis Econômico/Padrão e só avisa no Premium.
   * @param {Object} sess
   * @param {number} ganhoMedio
   * @returns {{interrompe: boolean, aviso: (boolean|undefined), erro: (Error|undefined), ganhoMedio: (number|undefined), ganhoMin: (number|undefined)}}
   */
  function gatilhoSemGanho(sess, ganhoMedio) {
    const { ganhoMin } = limitesDisjuntor(sess);
    if (!(ganhoMedio < ganhoMin)) return { interrompe: false };
    if (perfil(sess).disjuntorSemGanho === 'avisa') return { interrompe: false, aviso: true, ganhoMedio, ganhoMin };
    return { interrompe: true, erro: disparar(sess, 'sem_ganho', { unidade: 'ciclo de melhoria', valores: { ganhoMedio: arred(ganhoMedio, 4), ganhoMin } }) };
  }

  /**
   * Limite de ciclos de melhoria do perfil ativo (mais os liberados pelo usuário). Só vale
   * com algum teto configurado ou com um perfil escolhido de propósito; sem isso os ciclos
   * continuam ilimitados.
   * @param {Object} sess
   * @param {number} ciclos - Ciclos já executados.
   * @returns {?Error}
   */
  function gatilhoLimiteCiclos(sess, ciclos) {
    const explicito = !!usoDe(sess).perfil || !!(env.CUSTO_PERFIL || '').trim();
    if (!explicito && !temTeto(tetosDe(sess))) return null;
    const max = (Number(perfil(sess).ciclosMelhoriaMax) || 0) + limitesDisjuntor(sess).ciclosExtra;
    if (!(max > 0) || ciclos < max) return null;
    return disparar(sess, 'limite_ciclos', { unidade: 'ciclo de melhoria', valores: { ciclos, max } });
  }

  const limiteContinuacoes = (sess, base) => base + limitesDisjuntor(sess).continuacoesExtra;
  const unidadePulada = (sess, chave) => !!usoDe(sess).puladas?.[chave];
  const limparPulada = (sess, chave) => { const p = usoDe(sess).puladas; if (p && p[chave]) { delete p[chave]; gravarUso(sess); } };
  const unidadeLiberada = (sess, chave) => !!usoDe(sess).liberadas?.[chave];
  const limparLiberadas = (sess) => { const l = usoDe(sess).liberadas; if (l && Object.keys(l).length) { usoDe(sess).liberadas = {}; gravarUso(sess); } };
  const rotuloUnidade = () => unidadeAls.getStore()?.rotulo || null;

  // ── Consulta e ajuste (GET/POST /api/orcamento) ─────────────────────────────
  /**
   * Linha de um escopo para a tela de orçamento (teto, gasto, reservado e percentual).
   * @param {Object} e
   * @returns {Object}
   */
  function linhaEscopo(e) {
    return {
      tetoUsd: e.tetoUsd,
      gastoUsd: arred(e.gastoUsd, 4),
      restanteUsd: e.tetoUsd === null ? null : arred(Math.max(0, e.tetoUsd - e.gastoUsd - reservadoEm(e.chave)), 4)
    };
  }

  /**
   * Estado completo da governança para a tela (`GET /api/orcamento`): tetos, gasto,
   * perfil, modelos por papel, pausa, disjuntor e alertas.
   * @param {Object} sess
   * @param {?string} [etapaAtual=null]
   * @returns {Object}
   */
  function estado(sess, etapaAtual = null) {
    const uso = usoDe(sess);
    const tetos = tetosDe(sess);
    const escopos = escoposDe(sess, etapaAtual || '_', tetos);
    const porNome = Object.fromEntries(escopos.map(e => [e.nome, linhaEscopo(e)]));
    const etapas = Object.fromEntries(Object.entries(uso.etapas).map(([nome, v]) => [nome, {
      gastoUsd: v.usd, chamadas: v.chamadas,
      restanteUsd: tetos.etapa === null ? null : arred(Math.max(0, tetos.etapa - v.usd), 4)
    }]));
    const cfg = lerPerfisConfig();
    const p = perfil(sess);
    const precos = require('./observabilidade').carregarPrecos();
    return {
      ativo: temTeto(tetos),
      projeto: porNome.projeto,
      dia: porNome.dia,
      etapa: { tetoUsd: tetos.etapa, porEtapa: etapas },
      alertaPct: tetos.alertaPct,
      margemPct: tetos.margemPct,
      porModelo: uso.modelos,
      perfil: {
        id: p.id, rotulo: p.rotulo, parametros: { ...p, id: undefined, rotulo: undefined },
        modeloPesquisa: p.modeloPesquisa || modelos.modelosPorPapel().pesquisa
      },
      perfis: cfg.ordem.map(id => ({ id, rotulo: cfg.perfis[id]?.rotulo || id })),
      degradacaoAutomatica: String(env.CUSTO_DEGRADACAO_AUTOMATICA || '').toLowerCase() !== 'false',
      pausa: uso.pausa,
      disjuntor: uso.disjuntor && !uso.disjuntor.resolvido ? uso.disjuntor : null,
      limites: limitesDisjuntor(sess),
      calibracao: uso.calibracao,
      tarifaBuscaWebConfigurada: Number(precos.buscaWebPorChamadaUsd) > 0,
      modelos: Object.fromEntries(modelos.PAPEIS.map(papel => [papel, modeloDoPapel(sess, papel)])),
      modelosOrigem: Object.fromEntries(modelos.PAPEIS.map(papel => [papel, escolhaDoPapel(sess, papel) ? 'usuario' : 'perfil'])),
      modelosEscolhidos: Object.fromEntries(modelos.PAPEIS.filter(papel => escolhaDoPapel(sess, papel)).map(papel => [papel, uso.modelosEscolhidos[papel]])),
      modelosDisponiveis: Object.fromEntries(modelos.PAPEIS.map(papel => [papel, modelosPermitidos(papel, precos)])),
      avisosModelos: validarModelos()
    };
  }

  /**
   * Insumos do relatório de consumo (`GET /api/consumo`): contadores brutos e gasto registrado por modelo.
   * @param {Object} sess
   * @returns {{consumo: Object, registrado: Object}}
   */
  function consumoDe(sess) {
    const uso = usoDe(sess);
    return { consumo: garantirConsumo(uso), registrado: { modelos: uso.modelos } };
  }

  /**
   * Menor saldo restante entre os escopos com teto.
   * @param {Object} sess
   * @param {string} etapa
   * @returns {?number} US$, ou `null` sem nenhum teto.
   */
  function saldoRestante(sess, etapa) {
    const lista = escoposDe(sess, etapa).filter(e => e.tetoUsd !== null)
      .map(e => ({ escopo: e.nome, restanteUsd: Math.max(0, e.tetoUsd - e.gastoUsd - reservadoEm(e.chave)) }));
    if (!lista.length) return { restanteUsd: null, escopos: [] };
    return { restanteUsd: arred(Math.min(...lista.map(l => l.restanteUsd)), 4), escopos: lista.map(l => ({ ...l, restanteUsd: arred(l.restanteUsd, 4) })) };
  }

  const DECISOES = ['aumentar-limite', 'trocar-perfil', 'pular', 'continuar'];

  /**
   * Aplica os ajustes feitos na tela (`POST /api/orcamento`): tetos, perfil, modelos por
   * papel e decisões sobre pausa/disjuntor (`aumentar-limite`, `trocar-perfil`, `pular`,
   * `continuar`). `continuar` libera só a unidade que disparou, sem alterar os limites.
   * Valida tudo antes de alterar: se algo for inválido, nada muda.
   * @param {Object} sess
   * @param {Object} [corpo={}] - Corpo da requisição.
   * @returns {{ok: true, avisos: (string[]|undefined)}|{erro: string}} Sucesso (com avisos, se houver) ou a mensagem de validação.
   */
  function ajustar(sess, corpo = {}) {
    const uso = usoDe(sess);
    const cfg = lerPerfisConfig();
    const mudou = { tetos: false, perfil: false, modelos: false };
    const avisos = [];

    // Validação da escolha de modelos antes de qualquer alteração (nada muda se algo for inválido).
    if (corpo.modelos !== undefined) {
      if (typeof corpo.modelos !== 'object' || corpo.modelos === null || Array.isArray(corpo.modelos)) return { erro: 'modelos deve ser um objeto papel → modelo.' };
      for (const [papel, m] of Object.entries(corpo.modelos)) {
        if (!modelos.PAPEIS.includes(papel)) return { erro: `Papel de modelo desconhecido: ${papel}.` };
        if (m !== null && !modelosPermitidos(papel).includes(m)) return { erro: `O modelo "${m}" não é permitido para o papel ${papel}.` };
      }
    }

    if (corpo.tetos !== undefined) {
      if (typeof corpo.tetos !== 'object' || corpo.tetos === null) return { erro: 'tetos deve ser um objeto com projeto, dia e/ou etapa.' };
      for (const [k, v] of Object.entries(corpo.tetos)) {
        if (!['projeto', 'dia', 'etapa'].includes(k)) return { erro: `Escopo de teto desconhecido: ${k}.` };
        if (v !== null && numPositivo(v) === null) return { erro: `O teto "${k}" deve ser um número positivo (ou null para remover o ajuste).` };
      }
      for (const [k, v] of Object.entries(corpo.tetos)) {
        if (v === null) delete uso.tetos[k]; else uso.tetos[k] = Number(v);
      }
      mudou.tetos = true;
    }
    if (corpo.perfil !== undefined) {
      if (!(corpo.perfil in cfg.perfis)) return { erro: `Perfil desconhecido: ${corpo.perfil}.` };
      uso.perfil = corpo.perfil;
      uso.degradarPendente = false;
      mudou.perfil = true;
    }
    if (corpo.modelos !== undefined) {
      if (!uso.modelosEscolhidos || typeof uso.modelosEscolhidos !== 'object') uso.modelosEscolhidos = {};
      for (const [papel, m] of Object.entries(corpo.modelos)) {
        if ((uso.modelosEscolhidos[papel] || null) === m) continue;
        if (m === null) delete uso.modelosEscolhidos[papel]; else uso.modelosEscolhidos[papel] = m;
        mudou.modelos = true;
      }
      if (mudou.modelos && (Number(sess.custoProjetoUsd) || 0) > 0) {
        avisos.push('Este projeto já gerou conteúdo com outro modelo: o texto anterior não será refeito e a calibração da estimativa pode misturar modelos.');
      }
    }
    if (corpo.decisao !== undefined) {
      if (!DECISOES.includes(corpo.decisao)) return { erro: `Decisão desconhecida: ${corpo.decisao}.` };
      if (!uso.disjuntor || uso.disjuntor.resolvido) return { erro: 'Não há disparo do disjuntor aguardando decisão.' };
      const d = uso.disjuntor;
      if (corpo.decisao === 'trocar-perfil') {
        if (!(corpo.perfil in cfg.perfis)) return { erro: 'Informe o perfil para a decisão trocar-perfil.' };
      } else if (corpo.decisao === 'aumentar-limite') {
        const v = corpo.valor === undefined ? null : numPositivo(corpo.valor);
        if (corpo.valor !== undefined && v === null) return { erro: 'valor deve ser um número positivo.' };
        const l = limitesDisjuntor(sess);
        if (d.motivo === 'custo') uso.limites.fatorCusto = v ?? l.fatorCusto * 1.5;
        else if (d.motivo === 'erro_repetido') uso.limites.errosSeguidos = v ?? l.errosSeguidos + 2;
        else if (d.motivo === 'sem_ganho') uso.limites.ganhoMin = v ?? l.ganhoMin / 2;
        else if (d.motivo === 'continuacoes') uso.limites.continuacoesExtra = l.continuacoesExtra + (v ?? 1);
        else if (d.motivo === 'limite_ciclos') {
          const base = Number(perfil(sess).ciclosMelhoriaMax) || 0;
          uso.limites.ciclosExtra = v !== null ? l.ciclosExtra + Math.floor(v) : Math.max(l.ciclosExtra + 1, (Number(d.valores?.ciclos) || 0) + 1 - base);
        }
      } else if (corpo.decisao === 'pular') {
        if (d.unidade) uso.puladas[d.unidade] = true;
      } else if (corpo.decisao === 'continuar') {
        // Exceção pontual: termina esta unidade sem mexer nos limites do projeto.
        if (!uso.liberadas || typeof uso.liberadas !== 'object') uso.liberadas = {};
        if (d.unidade) uso.liberadas[d.unidade] = true;
      }
      uso.disjuntor = null;
      logger.info(`[disjuntor] decisão do usuário: ${corpo.decisao}`);
    }
    if (mudou.tetos || mudou.perfil || mudou.modelos) uso.pausa = null;
    gravarUso(sess);
    return avisos.length ? { ok: true, avisos } : { ok: true };
  }

  return {
    // estado e persistência
    usoDe, carregarUso, gravarUso, estado, saldoRestante, ajustar, consumoDe,
    ativo: (sess) => temTeto(tetosDe(sess)),
    // fluxo de cada chamada
    antes, depois, registrarErro, emUnidade, verificarUnidade,
    // perfis e papéis
    perfil, aplicarDegradacao, decidirJuizForte, limiteContinuacoes, unidadePulada, limparPulada, unidadeLiberada, limparLiberadas, rotuloUnidade,
    modeloPara(sess, nome, original) {
      const papel = modelos.papelDaChamada(nome);
      if (!papel) return original;
      const escolhido = escolhaDoPapel(sess, papel);
      if (escolhido) return escolhido;
      return modelos.resolverModelo(papel, { modeloRedacao: perfil(sess).modeloRedacao, original });
    },
    modeloDoPapel, modelosPermitidos,
    papelDe: (nome) => modelos.papelDaChamada(nome),
    // disjuntor
    gatilhoContinuacoes, gatilhoSemGanho, gatilhoLimiteCiclos, bloqueioPendente, limitesDisjuntor, disparar,
    disjuntorPendente: (sess) => !!(usoDe(sess).disjuntor && !usoDe(sess).disjuntor.resolvido),
    // internos expostos para testes
    // `estimarEtapa` estima UNIDADES: o padrão aqui é o fator medido por unidade.
    // Passe `'chamada'` para o fator que escala a reserva de UMA chamada.
    fatorCalibracao: (sess, etapa, escopo = 'unidade') => fatorDe(usoDe(sess), etapa, escopo),
    _tetosDe: tetosDe, _reservas: reservas
  };
}

module.exports = { criarGovernanca, validarModelos, modelosPermitidos, usoVazio, lerPerfisConfig, EPSILON_GANHO_PADRAO };
