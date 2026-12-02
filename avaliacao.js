/**
 * @module avaliacao
 * @description Funções puras da avaliação sobre o conteúdo integral: estimativa de
 * tokens, divisão do texto em partes sem perder trechos (map-reduce por seção),
 * comparação de versões por seção e agregação de notas. Nenhuma avaliação recebe
 * texto cortado: quando não cabe numa chamada, o conteúdo é dividido, nunca encurtado.
 */
'use strict';

// Funções puras da avaliação sobre o conteúdo INTEGRAL (change
// avaliacao-conteudo-integral): estimativa de tokens, divisão do texto em partes
// SEM perder nenhum trecho (map-reduce por seção), comparação de versões por
// seção e agregação de notas. Sem I/O e sem chamadas à OpenAI.
//
// Regra geral: nenhuma avaliação recebe texto cortado por contagem de
// caracteres. Quando o conteúdo não cabe numa chamada, ele é DIVIDIDO (partes
// que juntas reproduzem o texto original), nunca encurtado.

/**
 * Versão da fórmula de score, registrada em `score_historico.json`. Ciclos de
 * versões diferentes não são comparados entre si.
 * @type {string}
 */
const FORMULA_VERSAO = '2';

/**
 * Critérios da rubrica de qualidade avaliados por aula.
 * @type {string[]}
 */
const CRITERIOS = ['planoAula', 'planoEnsinoEmenta', 'nivelPublicoModalidade', 'qualidadeDidatica', 'clarezaEstrutura'];

/**
 * Normaliza um texto para comparação (sem acentos, pontuação e caixa).
 * @param {*} s
 * @returns {string}
 */
const norm = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Estima a quantidade de tokens de um texto em português (~3,5 caracteres por token).
 * @param {string} texto
 * @returns {number}
 */
function estimarTokens(texto) {
  return Math.ceil(String(texto || '').length / 3.5);
}

/**
 * Orçamento de tokens de entrada por chamada de avaliação; acima dele a avaliação
 * é dividida (map-reduce).
 * @param {Object<string, string>} [env=process.env] - Lê `AVALIACAO_MAX_TOKENS_ENTRADA`.
 * @returns {number} Limite configurado ou 24.000.
 */
function limiteTokensEntrada(env = process.env) {
  const n = Number(env.AVALIACAO_MAX_TOKENS_ENTRADA);
  return Number.isFinite(n) && n > 0 ? n : 24_000;
}

/**
 * Conta as palavras de um texto.
 * @param {string} texto
 * @returns {number}
 */
function contarPalavras(texto) {
  const t = String(texto || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * Subdivide um texto em pedaços de no máximo `maxTokens`, quebrando em limites de
 * parágrafo, depois de frase e, só se preciso, de palavra. Os pedaços concatenados
 * reproduzem exatamente o texto original.
 * @param {string} texto
 * @param {number} maxTokens - Tamanho máximo de cada pedaço (mínimo efetivo de 200 caracteres).
 * @returns {string[]}
 */
function subdividir(texto, maxTokens) {
  const maxChars = Math.max(200, Math.floor(maxTokens * 3.5));
  if (texto.length <= maxChars) return [texto];
  const pedacos = [];
  let atual = '';
  const empurrar = () => { if (atual) { pedacos.push(atual); atual = ''; } };
  // Unidades com o separador junto (preserva o texto): parágrafos → frases → palavras.
  const unidades = (t, re) => t.split(re).filter(u => u !== '');
  const paragrafos = unidades(texto, /(?<=\n\n)/);
  const adicionar = (unidade) => {
    if (unidade.length > maxChars) {
      empurrar();
      const frases = unidade.length > maxChars ? unidades(unidade, /(?<=[.!?]\s)/) : [unidade];
      for (const f of frases) {
        if (f.length > maxChars) {
          empurrar();
          for (const palavra of unidades(f, /(?<=\s)/)) {
            if (atual.length + palavra.length > maxChars) empurrar();
            atual += palavra;
          }
        } else {
          if (atual.length + f.length > maxChars) empurrar();
          atual += f;
        }
      }
      return;
    }
    if (atual.length + unidade.length > maxChars) empurrar();
    atual += unidade;
  };
  paragrafos.forEach(adicionar);
  empurrar();
  return pedacos;
}

/**
 * Divide o texto da aula em partes por seção (`## Título`), subdividindo as seções
 * que não cabem em `maxTokens`. Nada é descartado; texto antes da primeira seção
 * vira "Abertura" e texto sem seções é dividido só por tamanho.
 * @param {string} texto - Markdown da aula.
 * @param {number} [maxTokens=limiteTokensEntrada()]
 * @returns {Array<{titulo: string, secao: string, texto: string}>} `titulo` inclui
 *   "(parte N de M)" quando a seção foi subdividida; `secao` é o título original.
 */
function dividirEmPartes(texto, maxTokens = limiteTokensEntrada()) {
  const t = String(texto || '');
  if (!t) return [];
  const re = /^##\s+(.+?)\s*$/gm;
  const marcas = [...t.matchAll(re)].map(m => ({ titulo: m[1], inicio: m.index }));
  const secoes = [];
  if (!marcas.length) {
    secoes.push({ titulo: 'Aula', texto: t });
  } else {
    if (marcas[0].inicio > 0) secoes.push({ titulo: 'Abertura', texto: t.slice(0, marcas[0].inicio) });
    marcas.forEach((m, k) => {
      const fim = k + 1 < marcas.length ? marcas[k + 1].inicio : t.length;
      secoes.push({ titulo: m.titulo, texto: t.slice(m.inicio, fim) });
    });
  }
  const partes = [];
  for (const s of secoes) {
    const pedacos = subdividir(s.texto, maxTokens);
    pedacos.forEach((p, k) => partes.push({
      titulo: pedacos.length > 1 ? `${s.titulo} (parte ${k + 1} de ${pedacos.length})` : s.titulo,
      secao: s.titulo,
      texto: p
    }));
  }
  return partes;
}

/**
 * Compara duas versões de uma aula seção a seção (título normalizado).
 * @param {string} textoOriginal
 * @param {string} textoCandidato
 * @returns {{alteradas: Array<{titulo: string, tipo: ('nova'|'removida'|'alterada'), original: string, candidato: string}>, titulos: string[]}}
 *   Seções que mudaram e a lista de títulos do candidato.
 */
function secoesAlteradas(textoOriginal, textoCandidato) {
  const mapa = (texto) => {
    const m = new Map();
    for (const p of dividirEmPartes(texto, Number.MAX_SAFE_INTEGER)) {
      const chave = norm(p.secao);
      m.set(chave, { titulo: p.secao, texto: (m.get(chave)?.texto || '') + p.texto });
    }
    return m;
  };
  const a = mapa(textoOriginal);
  const b = mapa(textoCandidato);
  const alteradas = [];
  const ordem = [...new Set([...b.keys(), ...a.keys()])];
  for (const chave of ordem) {
    const o = a.get(chave);
    const c = b.get(chave);
    if (o && c && o.texto.trim() === c.texto.trim()) continue;
    alteradas.push({
      titulo: (c || o).titulo,
      tipo: !o ? 'nova' : (!c ? 'removida' : 'alterada'),
      original: o ? o.texto : '',
      candidato: c ? c.texto : ''
    });
  }
  return { alteradas, titulos: [...b.values()].map(s => s.titulo) };
}

/**
 * Gera pares (original, candidato) de uma seção alterada, cada lado cabendo em
 * `maxTokens`. Seções grandes são divididas e emparelhadas por posição; a parte
 * faltante vira texto vazio.
 * @param {string} original
 * @param {string} candidato
 * @param {number} maxTokens
 * @returns {Array<{original: string, candidato: string}>}
 */
function emparelharPartes(original, candidato, maxTokens) {
  const po = original ? subdividir(original, maxTokens) : [];
  const pc = candidato ? subdividir(candidato, maxTokens) : [];
  const n = Math.max(po.length, pc.length, 1);
  return Array.from({ length: n }, (_, k) => ({ original: po[k] || '', candidato: pc[k] || '' }));
}

/**
 * Média das notas por critério de várias seções, ponderada pelo tamanho (palavras).
 * @param {Array<{criterios: Object<string, number>, peso: (number|undefined)}>} itens
 * @returns {Object<string, ?number>} Nota média por critério (2 casas), ou `null`
 *   para critério ausente em todas as seções.
 */
function mediaPonderadaCriterios(itens) {
  const out = {};
  for (const c of CRITERIOS) {
    let soma = 0; let pesos = 0;
    for (const it of itens) {
      const v = it?.criterios?.[c];
      if (typeof v !== 'number' || Number.isNaN(v)) continue;
      const p = Math.max(1, it.peso || 1);
      soma += v * p; pesos += p;
    }
    out[c] = pesos ? Math.round((soma / pesos) * 100) / 100 : null;
  }
  return out;
}

/**
 * Visão global enxuta da aula (título, tamanho e primeiras palavras de cada seção)
 * para a checagem de coerência quando o texto não cabe numa chamada. Todas as
 * seções entram no resumo.
 * @param {string} texto - Markdown da aula.
 * @param {number} [palavras=40] - Palavras exibidas por seção.
 * @returns {string} Lista em Markdown, uma linha por seção.
 */
function resumoSecoes(texto, palavras = 40) {
  return dividirEmPartes(texto, Number.MAX_SAFE_INTEGER).map(p => {
    const corpo = p.texto.replace(/^\s*#{1,6}[^\n]*\n/, '').replace(/#{1,6}\s*/g, '').trim().split(/\s+/).filter(Boolean);
    return `- ${p.secao} (${contarPalavras(p.texto)} palavras): ${corpo.slice(0, palavras).join(' ')}${corpo.length > palavras ? '…' : ''}`;
  }).join('\n');
}

module.exports = {
  FORMULA_VERSAO, CRITERIOS, estimarTokens, limiteTokensEntrada, contarPalavras,
  dividirEmPartes, subdividir, secoesAlteradas, emparelharPartes,
  mediaPonderadaCriterios, resumoSecoes
};
