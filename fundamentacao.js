/**
 * @module fundamentacao
 * @description Funções puras da fundamentação do conteúdo em pesquisa: agrupamento
 * das aulas por módulo, seleção de achados e fontes por aula (IDs `[F#]` locais à
 * aula), verificação mecânica de citações, montagem do bloco de referências e
 * limpeza do texto da aula gerada sem pesquisa. Sem I/O e sem chamadas à OpenAI.
 */
'use strict';

// Funções puras da fundamentação do conteúdo em pesquisa (change
// conteudo-fundamentado-em-pesquisa): módulos do curso, seleção de achados e
// fontes por aula (IDs [F#] locais à aula), verificação mecânica de citações,
// bloco de referências e limpeza do texto da aula gerada sem pesquisa.
// Sem I/O e sem chamadas à OpenAI.

/**
 * Normaliza um texto para comparação (sem acentos, pontuação e caixa).
 * @param {*} s
 * @returns {string}
 */
const norm = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Nome do módulo atribuído às aulas sem módulo definido.
 * @type {string}
 */
const MODULO_PADRAO = 'Módulo único';
/**
 * Quantidade máxima de achados de pesquisa entregues a cada aula.
 * @type {number}
 */
const MAX_ACHADOS_POR_AULA = 6;

/**
 * Fonte citada no dossiê de uma aula.
 * @typedef {Object} Fonte
 * @property {string} id - Identificador local à aula (`F1`, `F2`…), usado como `[F#]` no texto.
 * @property {string} url - Endereço da fonte.
 * @property {string} titulo - Título da página (ou a própria URL).
 * @property {string} dominio - Domínio da URL, sem "www.".
 */

/**
 * Achado da pesquisa (tema + resumo) com as fontes que o sustentam.
 * @typedef {Object} Achado
 * @property {string} tema - Assunto do achado.
 * @property {string} resumo - Síntese do que foi encontrado.
 * @property {string[]} fonteIds - IDs das fontes (`Fonte.id`).
 * @property {string} [moduloId] - Módulo de origem, na pesquisa por módulo.
 */

/**
 * Extrai o domínio de uma URL, sem o prefixo "www.".
 * @param {string} url
 * @returns {string} Domínio, ou string vazia se a URL for inválida.
 */
function dominioDe(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/**
 * Agrupa as aulas por módulo, na ordem do primeiro aparecimento. Aula sem módulo
 * cai em {@link MODULO_PADRAO}.
 * @param {Array<{modulo: (string|undefined), titulo: (string|undefined), objetivos: (string|undefined)}>} aulas - Lista de `LessonMeta`.
 * @returns {Array<{id: string, titulo: string, aulas: number[], objetivos: string[]}>}
 *   Módulos com IDs `m1`, `m2`…, índices das aulas e objetivos de cada aula.
 */
function agruparModulos(aulas) {
  const porChave = new Map();
  (aulas || []).forEach((aula, indice) => {
    const titulo = String(aula?.modulo || '').trim() || MODULO_PADRAO;
    const chave = norm(titulo);
    if (!porChave.has(chave)) porChave.set(chave, { id: `m${porChave.size + 1}`, titulo, aulas: [], objetivos: [] });
    const m = porChave.get(chave);
    m.aulas.push(indice);
    if (aula?.objetivos) m.objetivos.push(`Aula ${indice + 1} (${aula.titulo || 'sem título'}): ${aula.objetivos}`);
  });
  return [...porChave.values()];
}

/**
 * Conjunto de termos normalizados com mais de 3 letras.
 * @param {string} texto
 * @returns {Set<string>}
 */
function termos(texto) {
  return new Set(norm(texto).split(' ').filter(t => t.length > 3));
}

/**
 * Similaridade de Jaccard entre os termos de dois textos.
 * @param {string} a
 * @param {string} b
 * @returns {number} Valor de 0 (nada em comum) a 1 (mesmos termos).
 */
function similaridade(a, b) {
  const A = termos(a);
  const B = termos(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/**
 * Seleciona os achados de pesquisa de uma aula: primeiro os do módulo dela e, havendo
 * espaço, os gerais mais próximos por similaridade de termos. Reatribui IDs locais
 * F1..Fk às fontes escolhidas, para que `[F#]` no texto aponte sempre para o dossiê
 * desta aula. Nunca corta um achado no meio.
 * @param {Object} entrada
 * @param {{titulo: (string|undefined), modulo: (string|undefined), objetivos: (string|undefined)}} entrada.aula - Aula alvo.
 * @param {Object[]} entrada.aulas - Todas as aulas do curso.
 * @param {?{modulos: Object[], achados: Achado[], fontes: Object[]}} [entrada.pesquisaModulos=null] - Pesquisa por módulo.
 * @param {?{achados: Achado[], fontes: Object[]}} [entrada.pesquisaGeral=null] - Pesquisa geral.
 * @param {number} [entrada.maxAchados=MAX_ACHADOS_POR_AULA]
 * @returns {{achados: Achado[], fontes: Fonte[]}} Dossiê da aula.
 */
function selecionarFontesParaAula({ aula, aulas, pesquisaModulos = null, pesquisaGeral = null, maxAchados = MAX_ACHADOS_POR_AULA }) {
  const tituloModulo = String(aula?.modulo || '').trim() || MODULO_PADRAO;
  const modulo = (pesquisaModulos?.modulos || []).find(m => norm(m.titulo) === norm(tituloModulo));
  const candidatos = [];
  for (const a of pesquisaModulos?.achados || []) {
    candidatos.push({ ...a, pool: pesquisaModulos.fontes || [], doModulo: !!modulo && a.moduloId === modulo.id });
  }
  for (const a of pesquisaGeral?.achados || []) {
    candidatos.push({ ...a, pool: pesquisaGeral.fontes || [], doModulo: false });
  }
  const referencia = `${aula?.titulo || ''} ${aula?.objetivos || ''}`;
  const doModulo = candidatos.filter(c => c.doModulo);
  const gerais = candidatos
    .filter(c => !c.doModulo)
    .map(c => ({ c, s: similaridade(referencia, `${c.tema} ${c.resumo}`) }))
    .filter(x => x.s > 0)
    .sort((x, y) => y.s - x.s)
    .map(x => x.c);
  const escolhidos = [...doModulo, ...gerais].slice(0, maxAchados);

  const fontes = [];
  const idPorUrl = new Map();
  const achados = escolhidos.map(c => {
    const fonteIds = [];
    for (const id of c.fonteIds || []) {
      const f = c.pool.find(x => x.id === id);
      if (!f) continue;
      if (!idPorUrl.has(f.url)) {
        const novoId = `F${fontes.length + 1}`;
        idPorUrl.set(f.url, novoId);
        fontes.push({ id: novoId, url: f.url, titulo: f.titulo || f.url, dominio: f.dominio || dominioDe(f.url) });
      }
      const local = idPorUrl.get(f.url);
      if (!fonteIds.includes(local)) fonteIds.push(local);
    }
    return { tema: c.tema, resumo: c.resumo, fonteIds };
  }).filter(a => a.fonteIds.length);
  return { achados, fontes };
}

// ── Verificação mecânica de citações ────────────────────────────────────────
/**
 * Reconhece dados numéricos que deveriam ter citação: percentuais, valores em R$/US$,
 * anos (19xx/20xx) e números com 3 ou mais dígitos.
 * @type {RegExp}
 */
const RE_NUMERO = /\d+(?:[.,]\d+)?\s*%|\bR\$|\bUS\$|\b(?:19|20)\d{2}\b|\b\d{3,}\b/;

/**
 * Parágrafos do texto, ignorando blocos de código e títulos.
 * @param {string} texto
 * @returns {string[]}
 */
function paragrafosForaDeCodigo(texto) {
  const semCodigo = String(texto || '').replace(/```[\s\S]*?```/g, '\n');
  return semCodigo.split(/\n{2,}/).map(p => p.trim()).filter(p => p && !/^#{1,6}\s/.test(p));
}

/**
 * Verifica as citações `[F#]` de uma aula. Apenas informa; nunca bloqueia a gravação.
 * @param {string} texto - Conteúdo da aula.
 * @param {Fonte[]} fontes - Dossiê da aula.
 * @returns {{idsInvalidos: string[], usadas: string[], distintas: number, numerosSemCitacao: number, minimoAtingido: boolean}}
 *   IDs citados que não existem no dossiê, IDs válidos usados, quantidade de URLs
 *   distintas, frases com dado numérico sem citação e se ao menos 2 fontes foram usadas.
 */
function verificarCitacoes(texto, fontes) {
  const permitidos = new Set((fontes || []).map(f => f.id));
  const citados = [...String(texto || '').matchAll(/\[F(\d+)\]/g)].map(m => `F${m[1]}`);
  const idsInvalidos = [...new Set(citados.filter(id => !permitidos.has(id)))];
  const usadas = [...new Set(citados.filter(id => permitidos.has(id)))];
  const urls = new Set(usadas.map(id => (fontes.find(f => f.id === id) || {}).url));
  // Dado numérico sem citação: conta frases (não parágrafos inteiros) com número
  // relevante e sem [F#]; títulos, blocos de código e a seção de referências ficam de fora.
  const numerosSemCitacao = paragrafosForaDeCodigo(texto)
    .filter(p => !/^Refer[eê]ncias da aula/i.test(p))
    .flatMap(p => p.split(/(?<=[.!?])\s+/))
    .filter(frase => RE_NUMERO.test(frase) && !/\[F\d+\]/.test(frase)).length;
  return {
    idsInvalidos,
    usadas,
    distintas: urls.size,
    numerosSemCitacao,
    minimoAtingido: urls.size >= 2
  };
}

/**
 * Componente determinístico de fundamentação do score (0 a 1): média de (a) proporção
 * de frases com dado numérico citadas, (b) fontes distintas usadas (2 ou mais = 1) e
 * (c) proporção de `[F#]` válidos. Só faz sentido com pesquisa web real; a seção de
 * referências não conta como citação.
 * @param {string} texto - Conteúdo da aula.
 * @param {Fonte[]} fontes - Dossiê da aula.
 * @returns {{score: number, proporcaoCitada: number, fontesDistintas: number, idsInvalidos: string[], numerosSemCitacao: number}}
 */
function calcularFundamentacao(texto, fontes) {
  const corpo = removerSecaoReferencias(texto);
  const v = verificarCitacoes(corpo, fontes);
  const totalCitados = [...corpo.matchAll(/\[F\d+\]/g)].length;
  const frasesComDado = paragrafosForaDeCodigo(corpo)
    .flatMap(p => p.split(/(?<=[.!?])\s+/))
    .filter(frase => RE_NUMERO.test(frase)).length;
  const proporcaoCitada = frasesComDado ? Math.max(0, (frasesComDado - v.numerosSemCitacao) / frasesComDado) : 1;
  const distintas = Math.min(1, v.distintas / 2);
  const validos = totalCitados ? 1 - v.idsInvalidos.length / Math.max(1, new Set([...corpo.matchAll(/\[F(\d+)\]/g)].map(m => m[1])).size) : 1;
  const score = (proporcaoCitada + distintas + Math.max(0, validos)) / 3;
  return {
    score: Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000,
    proporcaoCitada, fontesDistintas: v.distintas, idsInvalidos: v.idsInvalidos, numerosSemCitacao: v.numerosSemCitacao
  };
}

// ── Referências e limpeza do texto ──────────────────────────────────────────
/**
 * Localiza a seção "Referências da aula" (títulos de nível 2 a 4) até o próximo título.
 * @type {RegExp}
 */
const RE_SECAO_REFERENCIAS = /^#{2,4}\s*Refer[eê]ncias da aula\b[^\n]*\n[\s\S]*?(?=^#{1,4}\s|(?![\s\S]))/gim;

/**
 * Remove a seção "Referências da aula" do texto.
 * @param {string} texto
 * @returns {string}
 */
function removerSecaoReferencias(texto) {
  return String(texto || '').replace(RE_SECAO_REFERENCIAS, '').replace(/\n{3,}/g, '\n\n').trimEnd();
}

/**
 * Monta o bloco "### Referências da aula" a partir do dossiê, apenas com as fontes
 * efetivamente citadas (URL e título reais, nunca inventados pelo modelo).
 * @param {Fonte[]} fontes - Dossiê da aula.
 * @param {string[]} usadas - IDs citados no texto.
 * @returns {string} Markdown do bloco de referências.
 */
function montarReferencias(fontes, usadas) {
  const citadas = (fontes || []).filter(f => (usadas || []).includes(f.id));
  if (!citadas.length) return '### Referências da aula\n\nNenhuma fonte do dossiê de pesquisa foi citada nesta aula.';
  return '### Referências da aula\n\n' + citadas.map(f => `- [${f.id}] ${f.titulo} — ${f.url}`).join('\n');
}

/**
 * Troca a seção de referências do texto pela montada a partir do dossiê.
 * @param {string} texto
 * @param {Fonte[]} fontes
 * @param {string[]} usadas
 * @returns {string}
 */
function substituirReferencias(texto, fontes, usadas) {
  return `${removerSecaoReferencias(texto)}\n\n${montarReferencias(fontes, usadas)}\n`;
}

/**
 * Remove os marcadores `[F#]` (inclusive agrupados, como `[F1, F2]`) e ajusta a
 * pontuação. Usado no material falado ou projetado.
 * @param {string} texto
 * @returns {string}
 */
function removerMarcadoresFonte(texto) {
  return String(texto || '')
    .replace(/[ \t]*\[F\d+(?:\s*[,;]\s*F\d+)*\]/g, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1');
}

/**
 * Tira do texto da aula o que só faz sentido com dossiê: a seção de
 * referências e os marcadores `[F#]`.
 *
 * Usada no modo `sem_web` (aula gerada sem pesquisa), onde o modelo pode ter
 * imitado a forma das citações sem ter fonte nenhuma por trás — marcador que
 * não resolve para fonte engana mais do que a ausência dele. O nome é de
 * quando os consumidores eram slides, roteiro e vídeo-avatar, etapas removidas
 * em `6a2470d`.
 * @param {string} texto
 * @returns {string}
 */
function limparParaMidia(texto) {
  return removerMarcadoresFonte(removerSecaoReferencias(texto));
}

module.exports = {
  agruparModulos, selecionarFontesParaAula, similaridade, verificarCitacoes, calcularFundamentacao,
  montarReferencias, substituirReferencias, removerSecaoReferencias,
  removerMarcadoresFonte, limparParaMidia, dominioDe, MODULO_PADRAO, MAX_ACHADOS_POR_AULA
};
