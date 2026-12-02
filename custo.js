/**
 * @module custo
 * @description Estimativa prévia de custo, trava de orçamento, relatório de consumo
 * e disjuntor. Usa a mesma tabela de preços e a mesma função de custo da
 * observabilidade (`config/precos-modelos.json`), então o painel e o app mostram
 * os mesmos números. Estimativas são sempre uma faixa (0,7× a 1,6×).
 */
'use strict';

// Estimativa prévia de custo, trava de orçamento e disjuntor (change
// custo-e-logs). Usa a mesma tabela de preços e a mesma função de custo da
// observabilidade (config/precos-modelos.json), então o painel e o app mostram
// os mesmos números. É estimativa: sempre uma faixa, rotulada como tal.

const fs = require('fs');
const path = require('path');
const { calcularCusto, carregarPrecos } = require('./observabilidade');

/**
 * Perfis de consumo por unidade (módulo, aula, consulta…), calibrados com a linha de
 * base real (`docs/baseline/capcut/geracao_log.json`): tokens de entrada e saída por
 * unidade e o papel do modelo usado.
 * @type {Object<string, {unidade: string, entrada: number, saida: number, modelo: string}>}
 */
const PERFIS = {
  'pesquisa-modulos': { unidade: 'módulo', entrada: 19_000, saida: 1_700, modelo: 'pesquisa' },
  conteudo: { unidade: 'aula', entrada: 108_000, saida: 4_100, modelo: 'economia' },
  revisao: { unidade: 'aula', entrada: 18_000, saida: 900, modelo: 'economia' },
  // Curadoria de temas (Etapa 2.5)
  'curadoria-extracao':    { unidade: 'consulta', entrada: 2_000, saida: 400, modelo: 'economia' },
  'curadoria-consolidacao':{ unidade: 'catálogo', entrada: 6_000, saida: 1_200, modelo: 'pesquisa' }
};
const FAIXA_MIN = 0.7;
const FAIXA_MAX = 1.6;

/**
 * Estimativa rápida de tokens por caracteres (≈ 4 por token em português).
 * @param {string} texto
 * @returns {number}
 */
const estimarTokens = (texto) => Math.ceil(String(texto || '').length / 4);

/**
 * Estima tokens e custo de uma etapa antes de executá-la (exibido em `GET /api/estimativa`).
 * @param {string} etapa - Chave de {@link PERFIS} (ex.: `conteudo`, `revisao`, `pesquisa-modulos`).
 * @param {Object} opcoes
 * @param {number} opcoes.unidades - Quantidade de unidades (aulas, módulos…).
 * @param {Object<string, string>} opcoes.modelos - Modelo por papel (`pesquisa`, `economia`…).
 * @param {Object} [opcoes.precos=carregarPrecos()] - Tabela de preços.
 * @param {number} [opcoes.fator=1] - Fator de calibração com o uso real (ver `orcamento.js`).
 * @returns {?{etapa: string, unidade: string, unidades: number, modelo: string,
 *   tokens: {entrada: number, saida: number, total: number, minimo: number, maximo: number},
 *   custoUsd: ?{minimo: number, esperado: number, maximo: number}, fatorCalibracao: number, estimativa: true}}
 *   `null` se a etapa não tiver perfil; `custoUsd` é `null` se o modelo não tiver preço.
 */
function estimarEtapa(etapa, { unidades, modelos, precos = carregarPrecos(), fator = 1 }) {
  const perfil = PERFIS[etapa];
  if (!perfil) return null;
  const n = Math.max(0, Math.floor(unidades) || 0);
  const modelo = modelos[perfil.modelo];
  const entrada = perfil.entrada * n;
  const saida = perfil.saida * n;
  const base = calcularCusto({ prompt_tokens: entrada, completion_tokens: saida }, modelo, precos);
  const k = Number.isFinite(fator) && fator > 0 ? fator : 1; // calibração com o uso real (orcamento.js)
  return {
    etapa,
    unidade: perfil.unidade,
    unidades: n,
    modelo,
    tokens: {
      entrada, saida, total: entrada + saida,
      minimo: Math.round((entrada + saida) * FAIXA_MIN),
      maximo: Math.round((entrada + saida) * FAIXA_MAX)
    },
    custoUsd: base === null ? null : {
      minimo: Number((base * k * FAIXA_MIN).toFixed(4)),
      esperado: Number((base * k).toFixed(4)),
      maximo: Number((base * k * FAIXA_MAX).toFixed(4))
    },
    fatorCalibracao: k,
    estimativa: true
  };
}

/**
 * Custo estimado de uma chamada, usado pela trava de orçamento: entrada medida pelo
 * tamanho do prompt e saída esperada igual à metade do teto de tokens pedido.
 * @param {Object} params - Parâmetros da chamada à OpenAI (`messages` ou `instructions`/`input`, `max_tokens`, `model`).
 * @param {Object} [precos=carregarPrecos()]
 * @returns {number} Custo em US$ (0 se o modelo não tiver preço).
 */
function estimarCustoChamada(params, precos = carregarPrecos()) {
  const texto = params?.messages ? JSON.stringify(params.messages)
    : `${params?.instructions || ''}${typeof params?.input === 'string' ? params.input : JSON.stringify(params?.input || '')}`;
  const teto = params?.max_tokens ?? params?.max_output_tokens ?? 2000;
  const custo = calcularCusto(
    { prompt_tokens: estimarTokens(texto), completion_tokens: Math.round(teto / 2) },
    params?.model, precos);
  return custo ?? 0;
}

/**
 * Lê o teto de gasto do projeto em `ORCAMENTO_MAX_USD` (ou no sinônimo `ORCAMENTO_USD`).
 * @param {Object<string, string>} [env=process.env]
 * @returns {?number} Teto em US$, ou `null` se não houver teto válido.
 */
const lerOrcamento = (env = process.env) => {
  for (const nome of ['ORCAMENTO_MAX_USD', 'ORCAMENTO_USD']) {
    const n = Number(env[nome]);
    if (env[nome] !== undefined && env[nome] !== '' && Number.isFinite(n) && n > 0) return n;
  }
  return null;
};

/**
 * Tarifa por chamada da ferramenta de busca web (`buscaWebPorChamadaUsd`).
 * @param {Object} [precos=carregarPrecos()]
 * @returns {number} US$ por chamada (padrão 0).
 */
const tarifaBuscaWeb = (precos = carregarPrecos()) => {
  const n = Number(precos.buscaWebPorChamadaUsd);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Custo do bloco fixo de tokens de entrada cobrado por busca web nos modelos mini.
 * Só é somado quando `buscaWebBlocoTokensMiniSomar` é `true` na tabela de preços;
 * modelos que não são mini nunca somam.
 * @param {string} modelo
 * @param {number} buscas - Quantidade de buscas web.
 * @param {Object} [precos=carregarPrecos()]
 * @returns {number} Custo em US$.
 */
const custoBlocoBuscaMini = (modelo, buscas, precos = carregarPrecos()) => {
  if (precos.buscaWebBlocoTokensMiniSomar !== true || !/mini/i.test(String(modelo || ''))) return 0;
  const bloco = Number(precos.buscaWebBlocoTokensMini);
  const custoBloco = calcularCusto({ prompt_tokens: Number.isFinite(bloco) && bloco > 0 ? bloco : 0, completion_tokens: 0 }, modelo, precos);
  return (custoBloco || 0) * Math.max(0, buscas || 0);
};

/**
 * Valor em US$ dos contadores brutos de um modelo: tokens × tarifa e, à parte, a
 * busca web (chamadas × tarifa, mais o bloco fixo dos modelos mini quando ligado).
 * @param {{tokensEntrada: (number|undefined), tokensSaida: (number|undefined), tokensEntradaEmCache: (number|undefined), buscasWeb: (number|undefined)}} [c={}] - Contadores.
 * @param {string} modelo
 * @param {Object} [precos=carregarPrecos()]
 * @returns {?{tokensUsd: number, buscaUsd: number, totalUsd: number}} `null` se o modelo não tiver preço.
 */
function valorDoConsumo(c = {}, modelo, precos = carregarPrecos()) {
  const tokensUsd = calcularCusto({
    prompt_tokens: c.tokensEntrada || 0,
    completion_tokens: c.tokensSaida || 0,
    cached_tokens: c.tokensEntradaEmCache || 0
  }, modelo, precos);
  if (tokensUsd === null) return null;
  const buscas = c.buscasWeb || 0;
  const buscaUsd = buscas * tarifaBuscaWeb(precos) + custoBlocoBuscaMini(modelo, buscas, precos);
  return { tokensUsd, buscaUsd, totalUsd: tokensUsd + buscaUsd };
}

/**
 * Campos dos contadores brutos de consumo por modelo.
 * @type {string[]}
 */
const CAMPOS_CONSUMO = ['chamadas', 'tokensEntrada', 'tokensEntradaEmCache', 'tokensSaida', 'buscasWeb'];
/**
 * Arredonda para 6 casas decimais.
 * @param {number} n
 * @returns {number}
 */
const arred6 = (n) => Number(Number(n).toFixed(6));

/**
 * Lê a cotação do dólar em `config/cambio.json`, informada pelo usuário, para exibir
 * o consumo também em reais.
 * @param {string} [arquivo=config/cambio.json]
 * @returns {?{usdBrl: number, data: ?string}} `null` se não houver cotação válida (número > 0).
 */
function carregarCambio(arquivo = path.join(__dirname, 'config', 'cambio.json')) {
  try {
    const c = JSON.parse(fs.readFileSync(arquivo, 'utf-8'));
    const usdBrl = Number(c.usdBrl);
    if (!Number.isFinite(usdBrl) || usdBrl <= 0) return null;
    return { usdBrl, data: c.data || null };
  } catch {
    return null;
  }
}

/**
 * Acrescenta `valorBrl` (US$ × cotação, 2 casas) a cada valor em US$ do relatório de
 * consumo, sem alterar os valores em dólar.
 * @param {Object} relatorio - Resultado de {@link relatorioDeConsumo} sem câmbio.
 * @param {?{usdBrl: number}} cambio - Cotação; se `null`, o relatório volta igual.
 * @returns {Object}
 */
function comReais(relatorio, cambio) {
  if (!cambio) return relatorio;
  const brl = (usd) => (usd === null || usd === undefined ? null : Number((usd * cambio.usdBrl).toFixed(2)));
  const marca = (o) => ({ ...o, valorBrl: brl(o.valorUsd) });
  const marcaMapa = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, marca(v)]));
  return {
    ...relatorio,
    cambio,
    modelos: relatorio.modelos.map(marca),
    buscaWeb: marca(relatorio.buscaWeb),
    porEtapa: marcaMapa(relatorio.porEtapa),
    porDia: marcaMapa(relatorio.porDia),
    totalBrl: brl(relatorio.totalUsd),
    registradoBrl: brl(relatorio.registradoUsd)
  };
}

/**
 * Tarifa (US$ por 1 milhão de tokens) do modelo, pela regra do prefixo mais longo
 * (ex.: `gpt-4o-mini-2024…` casa com `gpt-4o-mini`).
 * @param {string} modelo
 * @param {{porMilhaoDeTokens: Object}} precos
 * @returns {?{entrada: number, entradaEmCache: number, saida: number}}
 */
function tarifaDoModelo(modelo, precos) {
  const tabela = precos.porMilhaoDeTokens || {};
  const chave = Object.keys(tabela)
    .filter(k => String(modelo).toLowerCase().startsWith(k.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0];
  if (!chave) return null;
  const { entrada = 0, saida = 0, entradaEmCache = entrada } = tabela[chave];
  return { entrada, entradaEmCache, saida };
}

/**
 * Soma os contadores de vários modelos e calcula o valor total. Modelos sem preço
 * entram na contagem de tokens, mas não no valor.
 * @param {Object<string, Object>} mapa - Contadores por modelo.
 * @param {Object} precos
 * @returns {{chamadas: number, tokens: {entrada: number, entradaEmCache: number, saida: number}, buscasWeb: number, valorUsd: number, semPreco: string[]}}
 */
function agregarModelos(mapa, precos) {
  const somas = Object.fromEntries(CAMPOS_CONSUMO.map(k => [k, 0]));
  let valorUsd = 0;
  const semPreco = [];
  for (const [modelo, c] of Object.entries(mapa || {})) {
    for (const k of CAMPOS_CONSUMO) somas[k] += c?.[k] || 0;
    const v = valorDoConsumo(c, modelo, precos);
    if (v === null) semPreco.push(modelo); else valorUsd += v.totalUsd;
  }
  return {
    chamadas: somas.chamadas,
    tokens: { entrada: somas.tokensEntrada, entradaEmCache: somas.tokensEntradaEmCache, saida: somas.tokensSaida },
    buscasWeb: somas.buscasWeb,
    valorUsd: arred6(valorUsd),
    semPreco
  };
}

/**
 * Relatório de consumo do projeto (`GET /api/consumo`): tokens e valor por modelo,
 * por etapa e por dia, busca web e conciliação com o gasto registrado pelo orçamento
 * na hora de cada chamada.
 * @param {Object} [dados]
 * @param {{porEtapa: Object, porDia: Object}} [dados.consumo] - Contadores brutos (de `scr/uso.json`).
 * @param {{modelos: Object}} [dados.registrado] - Gasto registrado pelo orçamento.
 * @param {Object} [precos=carregarPrecos()]
 * @param {?{usdBrl: number}} [cambio=null] - Cotação para incluir valores em reais.
 * @returns {Object} Relatório com `modelos`, `buscaWeb`, `porEtapa`, `porDia`, `totalUsd`,
 *   `registradoUsd`, `diferencaUsd`, `divergente` (diferença acima de 1%), `parcial` e `semPreco`.
 */
function relatorioDeConsumo({ consumo, registrado } = {}, precos = carregarPrecos(), cambio = null) {
  const porEtapaBruto = consumo?.porEtapa || {};
  const porDiaBruto = consumo?.porDia || {};
  const porModeloBruto = {};
  for (const mapa of Object.values(porEtapaBruto)) {
    for (const [modelo, c] of Object.entries(mapa || {})) {
      const t = porModeloBruto[modelo] ||= Object.fromEntries(CAMPOS_CONSUMO.map(k => [k, 0]));
      for (const k of CAMPOS_CONSUMO) t[k] += c?.[k] || 0;
    }
  }

  const buscaWeb = { chamadas: 0, tarifaPorChamadaUsd: tarifaBuscaWeb(precos), valorUsd: 0 };
  let tokensUsd = 0;
  const semPreco = [];
  const modelos = Object.entries(porModeloBruto).map(([modelo, c]) => {
    const v = valorDoConsumo(c, modelo, precos);
    if (v === null) semPreco.push(modelo);
    else { tokensUsd += v.tokensUsd; buscaWeb.chamadas += c.buscasWeb; buscaWeb.valorUsd += v.buscaUsd; }
    return {
      modelo,
      chamadas: c.chamadas,
      tokens: { entrada: c.tokensEntrada, entradaEmCache: c.tokensEntradaEmCache, saida: c.tokensSaida },
      buscasWeb: c.buscasWeb,
      tarifa: tarifaDoModelo(modelo, precos),
      valorUsd: v === null ? null : arred6(v.tokensUsd)
    };
  });
  buscaWeb.valorUsd = arred6(buscaWeb.valorUsd);
  const totalUsd = arred6(tokensUsd + buscaWeb.valorUsd);

  const quebra = (bruto) => Object.fromEntries(Object.entries(bruto).map(([chave, mapa]) => {
    const { semPreco: _ignorado, ...resto } = agregarModelos(mapa, precos);
    return [chave, resto];
  }));

  // Conciliação com o gasto que o orçamento registrou na hora de cada chamada.
  const regModelos = Object.values(registrado?.modelos || {});
  const registradoUsd = arred6(regModelos.reduce((s, m) => s + (m?.usd || 0), 0));
  const chamadasRegistradas = regModelos.reduce((s, m) => s + (m?.chamadas || 0), 0);
  const chamadasDetalhadas = modelos.reduce((s, m) => s + m.chamadas, 0);
  const parcial = chamadasRegistradas > chamadasDetalhadas;
  const diferencaUsd = arred6(totalUsd - registradoUsd);
  const divergente = !parcial && Math.abs(diferencaUsd) > Math.max(0.0001, registradoUsd * 0.01);

  return comReais({
    moeda: precos.moeda || 'USD',
    vigenciaPrecos: precos.vigencia || null,
    modelos,
    buscaWeb,
    porEtapa: quebra(porEtapaBruto),
    porDia: quebra(porDiaBruto),
    totalUsd,
    registradoUsd,
    diferencaUsd,
    divergente,
    parcial,
    naoDetalhadoUsd: parcial ? arred6(Math.max(0, registradoUsd - totalUsd)) : 0,
    semPreco
  }, cambio);
}

/**
 * Verifica se a próxima chamada estoura o teto de orçamento do projeto.
 * @param {Object} entrada
 * @param {number} [entrada.acumulado=0] - Gasto acumulado do projeto em US$.
 * @param {number} [entrada.estimativa=0] - Custo estimado da próxima chamada.
 * @param {Object<string, string>} [entrada.env=process.env]
 * @returns {?Error} Erro com `code = 'ORCAMENTO_EXCEDIDO'` e mensagem clara, ou `null` se couber (ou se não houver teto).
 */
function verificarOrcamento({ acumulado = 0, estimativa = 0, env = process.env }) {
  const teto = lerOrcamento(env);
  if (teto === null) return null;
  if (acumulado + estimativa <= teto) return null;
  const err = new Error(
    `Orçamento do projeto atingido: custo acumulado US$ ${acumulado.toFixed(4)} + próxima chamada ~US$ ${estimativa.toFixed(4)} ` +
    `ultrapassa o teto de US$ ${teto.toFixed(2)} (ORCAMENTO_USD). Aumente o teto ou revise o escopo.`);
  err.code = 'ORCAMENTO_EXCEDIDO';
  return err;
}

/**
 * Cria um disjuntor: após `limite` falhas consecutivas, recusa novas chamadas por
 * `esperaMs`, evitando gastar orçamento repetindo uma falha. Um sucesso zera a contagem.
 * @param {Object} [opcoes]
 * @param {number} [opcoes.limite=5] - Falhas consecutivas que abrem o disjuntor.
 * @param {number} [opcoes.esperaMs=60000] - Tempo aberto, em milissegundos.
 * @param {function(): number} [opcoes.agora=Date.now] - Relógio (injetável nos testes).
 * @returns {{verificar: function(): ?Error, sucesso: function(): void, falha: function(): void, estado: function(): {falhas: number, aberto: boolean}}}
 *   `verificar()` devolve um erro com `code = 'DISJUNTOR_ABERTO'` enquanto estiver aberto.
 * @example
 * const disjuntor = criarDisjuntor({ limite: 3 });
 * const erro = disjuntor.verificar();
 * if (erro) throw erro;
 * try { await chamarApi(); disjuntor.sucesso(); } catch (e) { disjuntor.falha(); throw e; }
 */
function criarDisjuntor({ limite = 5, esperaMs = 60_000, agora = () => Date.now() } = {}) {
  let falhas = 0;
  let abertoAte = 0;
  return {
    verificar() {
      if (agora() < abertoAte) {
        const err = new Error(`Disjuntor aberto após ${limite} falhas consecutivas da API — aguarde ${Math.ceil((abertoAte - agora()) / 1000)}s e tente de novo.`);
        err.code = 'DISJUNTOR_ABERTO';
        return err;
      }
      return null;
    },
    sucesso() { falhas = 0; abertoAte = 0; },
    falha() {
      falhas += 1;
      if (falhas >= limite) { abertoAte = agora() + esperaMs; falhas = 0; }
    },
    estado: () => ({ falhas, aberto: agora() < abertoAte })
  };
}

module.exports = { estimarEtapa, estimarCustoChamada, estimarTokens, verificarOrcamento, lerOrcamento, tarifaBuscaWeb, custoBlocoBuscaMini, valorDoConsumo, relatorioDeConsumo, carregarCambio, comReais, criarDisjuntor, PERFIS };
