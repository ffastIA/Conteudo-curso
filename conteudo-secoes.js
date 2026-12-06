/**
 * @module conteudo-secoes
 * @description Funções puras da geração de conteúdo por seções: leitura do roteiro
 * da aula, metas de palavras, verificação mecânica de completude e estado da aula
 * (completa | curta | incompleta). Sem I/O e sem chamadas à OpenAI.
 */
'use strict';

// Funções puras da geração de conteúdo por seções (change
// conteudo-completo-por-secoes): leitura do roteiro da aula, metas de palavras,
// verificação mecânica de completude e estado da aula. Sem I/O e sem chamadas
// à OpenAI — tudo testável de forma isolada.

const MAX_SECOES = 12;
const FATOR_MINIMO = 0.8; // abaixo de 80% da meta a seção é considerada curta
const PESO_SINTESE = 0.5; // a síntese é mais curta que as seções de objetivo

/**
 * Normaliza um texto para comparação: remove acentos, pontuação e caixa.
 * @param {*} s
 * @returns {string}
 */
const norm = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Conta as palavras de um texto (separadas por espaço em branco).
 * @param {*} texto
 * @returns {number}
 */
function contarPalavras(texto) {
  const t = String(texto || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * Indica se o título é de uma seção de síntese.
 * @param {string} titulo
 * @returns {boolean}
 */
const ehSintese = (titulo) => norm(titulo).includes('sintese');

/**
 * Indica se o título é de uma seção de quadro sinótico (revisão da aula anterior).
 * @param {string} titulo
 * @returns {boolean}
 */
const ehSinotico = (titulo) => norm(titulo).includes('sinotico');

/**
 * Tipo da seção, em fonte única para todo o sistema: `'sinótico'` (revisão da aula
 * anterior, sempre a primeira), `'sintese'` (fechamento da aula, sempre a última) ou
 * `'conteudo'` (as demais). Usa `secao.tipo` quando ele reconhece um dos três e, se o
 * campo faltar ou vier fora do enum, deduz do título.
 *
 * Nunca devolve `null`: a ausência de tipo significa seção de conteúdo, não síntese.
 * O caso "aula inteira" (modo legado `CONTEUDO_MODO=unico`) é expresso pelo chamador
 * passando `secao = null`, nunca por tipo ausente — era essa confusão que fazia toda
 * seção receber os elementos de fechamento da aula.
 * @param {?{titulo: (string|undefined), tipo: (string|undefined)}} secao
 * @returns {('sinótico'|'sintese'|'conteudo')}
 * @example
 * tipoDaSecao({ titulo: 'Loops', tipo: 'teorica' });                 // => 'conteudo'
 * tipoDaSecao({ titulo: 'Síntese da Aula' });                        // => 'sintese'
 * tipoDaSecao({ titulo: 'Quadro Sinótico', tipo: 'teorica' });       // => 'sinótico'
 */
function tipoDaSecao(secao) {
  const tipo = norm(secao?.tipo);
  if (tipo === 'sinotico') return 'sinótico';
  if (tipo === 'sintese') return 'sintese';
  const titulo = secao?.titulo;
  if (ehSinotico(titulo)) return 'sinótico';
  if (ehSintese(titulo)) return 'sintese';
  return 'conteudo';
}

/**
 * Compara dois títulos de seção de forma tolerante a caixa, acentos, pontuação e
 * numeração (ex.: "1. Loops" = "loops").
 * @param {string} a
 * @param {string} b
 * @returns {boolean} `true` se forem iguais ou se `a` contiver `b`.
 */
function ehMesmoTitulo(a, b) {
  const x = norm(a).replace(/^\d+\s*/, '');
  const y = norm(b).replace(/^\d+\s*/, '');
  return !!x && !!y && (x === y || x.includes(y));
}

/**
 * Lê a resposta JSON da skill de roteiro da aula (`roteiroAulaSkill`). Aceita a
 * resposta dentro de cerca de código json e com texto ao redor; remove títulos duplicados,
 * normaliza o tipo de cada seção com {@link tipoDaSecao} e garante mecanicamente as duas
 * posições fixas: a síntese por último (move a existente ou acrescenta uma) e o quadro
 * sinótico em primeiro (ou removido, se esta for a primeira aula do curso).
 * @param {string} resposta - Texto devolvido pelo modelo.
 * @param {Object} [opcoes]
 * @param {boolean} [opcoes.primeiraAula=false] - Esta é a aula 1 do curso: não há aula
 *   anterior a revisar, então qualquer seção sinótica é descartada.
 * @returns {?Array<{titulo: string, objetivo: string, tipo: ('sinótico'|'sintese'|'conteudo')}>}
 *   Seções da aula, ou `null` se o formato for inválido (sem `secoes`, título com menos
 *   de 3 ou mais de 90 caracteres, ou mais de 12 seções).
 * @example
 * parseRoteiroAula(json, { primeiraAula: true }); // sem Quadro Sinótico
 */
function parseRoteiroAula(resposta, { primeiraAula = false } = {}) {
  let texto = String(resposta || '').trim();
  const cerca = texto.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (cerca) texto = cerca[1].trim();
  const ini = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (ini < 0 || fim <= ini) return null;
  let obj;
  try { obj = JSON.parse(texto.slice(ini, fim + 1)); } catch { return null; }
  if (!Array.isArray(obj?.secoes) || !obj.secoes.length) return null;

  const vistos = new Set();
  const secoes = [];
  for (const s of obj.secoes) {
    const titulo = String(s?.titulo || '').replace(/^#+\s*/, '').trim();
    if (titulo.length < 3 || titulo.length > 90) return null;
    const chave = norm(titulo);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const bruta = { titulo, objetivo: String(s?.objetivo || '').trim(), tipo: String(s?.tipo || '').trim() };
    secoes.push({ ...bruta, tipo: tipoDaSecao(bruta) });
  }
  if (!secoes.length || secoes.length > MAX_SECOES) return null;

  // Síntese sempre por último (move a existente ou acrescenta uma).
  const idxSintese = secoes.findIndex(s => s.tipo === 'sintese');
  if (idxSintese >= 0) secoes.push(...secoes.splice(idxSintese, 1));
  else secoes.push({ titulo: 'Síntese', objetivo: 'Consolidar o que o instrutor deve garantir ao final da aula', tipo: 'sintese' });

  // Quadro sinótico sempre em primeiro — ou descartado na aula 1, que não tem aula anterior.
  const idxSinotico = secoes.findIndex(s => s.tipo === 'sinótico');
  if (idxSinotico >= 0) {
    const [sinotico] = secoes.splice(idxSinotico, 1);
    if (!primeiraAula) secoes.unshift(sinotico);
  }
  return secoes.length ? secoes : null;
}

/**
 * Calcula a meta total de palavras de uma aula: ~30 palavras por minuto de aula,
 * ajustada pelo nível (básico ×0,9; avançado ×1,15) e limitada a [800, 6000].
 * @param {{duracao: (number|undefined), nivel: (string|undefined)}} [aula] - Duração em minutos (padrão 60) e nível do curso.
 * @returns {number}
 * @example
 * estimarMetaPalavrasAula({ duracao: 90, nivel: 'avançado' }); // => 3105
 */
function estimarMetaPalavrasAula({ duracao, nivel } = {}) {
  const minutos = Number(duracao) > 0 ? Number(duracao) : 60;
  const n = norm(nivel);
  const fator = n.startsWith('basic') || n.startsWith('inic') ? 0.9 : n.startsWith('avanc') ? 1.15 : 1;
  return Math.max(800, Math.min(6000, Math.round(minutos * 30 * fator)));
}

/**
 * Distribui a meta total de palavras entre as seções; a síntese pesa metade das demais.
 * @param {number} total - Meta total da aula.
 * @param {Array<{titulo: string}>} secoes - Seções do roteiro.
 * @returns {number[]} Meta de cada seção, na mesma ordem.
 */
function distribuirMetaPalavras(total, secoes) {
  const pesos = secoes.map(s => (ehSintese(s.titulo) ? PESO_SINTESE : 1));
  const soma = pesos.reduce((a, b) => a + b, 0) || 1;
  return secoes.map((s, i) => Math.round((total * pesos[i]) / soma));
}

/**
 * Detecta resposta cortada: a última linha termina "no ar" (dois-pontos, vírgula,
 * marcador de lista vazio ou conector solto como "para", "com", "e").
 * @param {string} texto
 * @returns {boolean}
 */
function caudaAberta(texto) {
  const linhas = String(texto || '').trimEnd().split('\n');
  const ultima = (linhas[linhas.length - 1] || '').trim();
  if (!ultima) return false;
  if (/^([-*•]|\d+[.)])$/.test(ultima)) return true;
  // conector solto no fim ("…para"), sem confundir com URL ou domínio ("…site.com")
  return /[:,;]$/.test(ultima) || /\s(e|ou|de|do|da|que|para|com|em)$/i.test(ultima);
}

/**
 * Indica se há um bloco de código (cerca de três crases) aberto e não fechado.
 * @param {string} texto
 * @returns {boolean}
 */
function blocoDeCodigoAberto(texto) {
  return ((String(texto || '').match(/^\s*```/gm)) || []).length % 2 === 1;
}

/**
 * Verificação mecânica de completude da aula, independente do modelo: truncamento,
 * seções ausentes ou curtas (abaixo de 80% da meta), síntese fora do final, bloco de
 * código aberto e texto terminando no meio de uma frase.
 * @param {Object} entrada
 * @param {string} [entrada.texto] - Texto da aula (modo de passada única).
 * @param {?Array<{titulo: string, texto: string, meta: (number|undefined), truncada: (boolean|undefined)}>} [entrada.secoes=null] -
 *   Seções na ordem planejada; `null` no modo de passada única.
 * @param {boolean} [entrada.truncada=false] - A resposta terminou com `finish_reason=length`.
 * @returns {{estado: ('completa'|'curta'|'incompleta'), motivos: string[], ausentes: string[],
 *   curtas: string[], codigoAberto: boolean, caudaAberta: boolean, palavras: number}}
 */
function verificarCompletude({ texto, secoes = null, truncada = false }) {
  const motivos = [];
  const ausentes = [];
  const curtas = [];
  const textoFinal = secoes ? secoes.map(s => s.texto || '').join('\n\n') : String(texto || '');

  if (truncada) motivos.push('resposta cortada por limite de tokens (finish_reason=length)');
  if (secoes) {
    for (const s of secoes) {
      if (contarPalavras(s.texto) < 5) { ausentes.push(s.titulo); continue; }
      if (s.truncada) motivos.push(`seção "${s.titulo}" cortada por limite de tokens`);
      if (s.meta && contarPalavras(s.texto) < Math.round(s.meta * FATOR_MINIMO)) curtas.push(s.titulo);
    }
    if (ausentes.length) motivos.push(`seções ausentes: ${ausentes.join(', ')}`);
    const ultima = secoes[secoes.length - 1];
    if (ultima && !ehSintese(ultima.titulo)) motivos.push('a síntese não está no final da aula');
  }
  const codigoAberto = blocoDeCodigoAberto(textoFinal);
  if (codigoAberto) motivos.push('bloco de código aberto no final');
  const cauda = caudaAberta(textoFinal);
  if (cauda) motivos.push('o texto termina no meio de uma frase ou lista');

  const incompleta = motivos.length > 0;
  return {
    estado: incompleta ? 'incompleta' : (curtas.length ? 'curta' : 'completa'),
    motivos, ausentes, curtas,
    codigoAberto, caudaAberta: cauda,
    palavras: contarPalavras(textoFinal)
  };
}

// ── Limpeza dos elementos de fechamento fora de escopo ───────────────────────
// A aula é a unidade didática; a seção é um subconjunto dela. Dica de Ouro e
// prévia da próxima aula fecham a AULA e só cabem na síntese; o quadro sinótico
// não leva nenhum dos três. O prompt já pede isso, mas o modelo pode desobedecer
// — estas regras são a garantia determinística.

/** Rótulo de cada bloco de fechamento, para a mensagem de aviso. @type {Object<string,string>} */
const ROTULO_FECHAMENTO = {
  dica: '💡 Dica de Ouro',
  verificacao: '✅ Verificação de Aprendizagem',
  proxima: '📌 Na Próxima Aula'
};

// Marcador em início de linha, tolerante a cabeçalho, negrito, emoji (💡/🎯/✅/📌),
// caixa e acento. Exigir início de linha evita cortar menção em texto corrido.
const PREFIXO_MARCADOR = '^[ \\t]*(?:#{1,6}[ \\t]*)?(?:\\*\\*|__)?[ \\t]*(?:[\\u{1F300}-\\u{1FAFF}\\u{2190}-\\u{27BF}\\u{FE0F}]+[ \\t]*)?';
const CORPO_MARCADOR = {
  dica: 'Dica\\s+de\\s+Ouro',
  verificacao: 'Verifica[çc][ãa]o\\s+de\\s+Aprendizagem',
  proxima: 'Na\\s+Pr[óo]xima\\s+Aula'
};

/** Elementos que cada tipo de seção pode conter. @type {Object<string,string[]>} */
const FECHAMENTOS_PERMITIDOS = {
  'sinótico': [],
  conteudo: ['verificacao'],
  sintese: ['dica', 'verificacao', 'proxima']
};

// Fim de um bloco de fechamento: o próximo cabeçalho OU o próximo marcador de
// fechamento, o que vier antes. Sem a segunda alternativa, remover a Dica de Ouro
// levaria junto a Verificação que vem logo abaixo e deve ser preservada.
const LIMITE_BLOCO = new RegExp(
  `(?:^[ \\t]*#{1,6}[ \\t])|(?:${PREFIXO_MARCADOR}(?:${Object.values(CORPO_MARCADOR).join('|')}))`,
  'imu'
);

/**
 * Remove de um texto todas as ocorrências de um bloco de fechamento: do marcador
 * até o próximo cabeçalho ou o próximo marcador de fechamento (o que vier antes),
 * ou até o fim do texto.
 * @param {string} texto
 * @param {string} chave - Chave de {@link CORPO_MARCADOR} (`dica`, `verificacao`, `proxima`).
 * @returns {{texto: string, removeu: boolean}}
 */
function removerBlocoFechamento(texto, chave) {
  const re = new RegExp(PREFIXO_MARCADOR + CORPO_MARCADOR[chave], 'imu');
  let t = String(texto || '');
  let removeu = false;
  for (;;) {
    const m = re.exec(t);
    if (!m) break;
    const depois = m.index + m[0].length;
    const prox = t.slice(depois).search(LIMITE_BLOCO);
    const fim = prox < 0 ? t.length : depois + prox;
    t = `${t.slice(0, m.index).trimEnd()}\n\n${t.slice(fim)}`.trim();
    removeu = true;
  }
  return { texto: t, removeu };
}

/**
 * Remove de cada seção os blocos de fechamento que não pertencem ao tipo dela,
 * conforme {@link FECHAMENTOS_PERMITIDOS}: seção de conteúdo guarda só a
 * Verificação de Aprendizagem, o quadro sinótico não guarda nenhum, e a síntese
 * guarda os três (sem a prévia, na última aula do curso). Função pura quanto ao
 * texto (altera `secao.texto` in place) e idempotente: aplicar duas vezes não
 * muda nada e não reporta remoções na segunda.
 * @param {Array<{titulo: string, tipo: (string|undefined), texto: string}>} secoes - Seções da aula, na ordem.
 * @param {Object} [opcoes]
 * @param {boolean} [opcoes.ultimaAula=false] - Esta é a última aula do curso: a síntese
 *   não anuncia próxima aula.
 * @returns {{removidos: Array<{titulo: string, bloco: string}>}} O que foi removido, por seção.
 * @example
 * const { removidos } = limparFechamentosForaDeEscopo(secoes, { ultimaAula: false });
 * if (removidos.length) console.warn('fechamentos fora de escopo removidos', removidos);
 */
function limparFechamentosForaDeEscopo(secoes, { ultimaAula = false } = {}) {
  const removidos = [];
  for (const secao of secoes || []) {
    const tipo = tipoDaSecao(secao);
    let permitidos = FECHAMENTOS_PERMITIDOS[tipo] || [];
    if (tipo === 'sintese' && ultimaAula) permitidos = permitidos.filter(c => c !== 'proxima');
    for (const chave of Object.keys(CORPO_MARCADOR)) {
      if (permitidos.includes(chave)) continue;
      const r = removerBlocoFechamento(secao.texto, chave);
      if (!r.removeu) continue;
      secao.texto = r.texto;
      removidos.push({ titulo: secao.titulo, bloco: ROTULO_FECHAMENTO[chave] });
    }
  }
  return { removidos };
}

module.exports = {
  contarPalavras, parseRoteiroAula, estimarMetaPalavrasAula, distribuirMetaPalavras,
  verificarCompletude, caudaAberta, blocoDeCodigoAberto, ehSintese, ehMesmoTitulo,
  tipoDaSecao, limparFechamentosForaDeEscopo, FATOR_MINIMO
};
