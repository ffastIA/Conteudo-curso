/**
 * @module config/modelos
 * @description Modelos da OpenAI usados pelas skills, configuráveis por ambiente.
 * As funções leem `process.env` na hora da chamada (depois do dotenv).
 * - `OPENAI_RESEARCH_MODEL` — pesquisa web (Responses API + web_search)
 * - `OPENAI_CONTENT_MODEL` — conteúdo das aulas
 * - `OPENAI_ECONOMY_MODEL` — demais etapas
 * - `OPENAI_DIVISAO_MODEL` — divisão do curso em aulas (padrão: pesquisa)
 * - `OPENAI_SUMMARY_MODEL`, `OPENAI_EVAL_MODEL`, `OPENAI_JUDGE_MODEL` — papéis opcionais da governança de custo
 */
'use strict';

// Modelos da OpenAI usados pelas skills, configuráveis por ambiente (change
// docx-markdown-completo). Os padrões são os modelos atuais; as funções leem
// process.env na hora da chamada (depois do dotenv, e permitindo ajuste em testes).
//   OPENAI_RESEARCH_MODEL — pesquisa web (Responses API + web_search)
//   OPENAI_CONTENT_MODEL  — conteúdo das aulas (roteiro, seções, expansão)
//   OPENAI_ECONOMY_MODEL  — demais etapas (ementa, planos, avaliação, PPC…)
// Papéis da governança de custo (change governanca-de-custo), todos opcionais:
//   OPENAI_SUMMARY_MODEL  — resumos, roteiros e planos (padrão: economia)
//   OPENAI_EVAL_MODEL     — avaliação de primeira passada (padrão: economia)
//   OPENAI_JUDGE_MODEL    — juiz final das versões e o redator do perfil Premium (padrão: redação)

/**
 * Modelo padrão da pesquisa web.
 * @type {string}
 */
const MODEL_RESEARCH = 'gpt-4o';
/**
 * Modelo padrão das etapas de texto (econômico).
 * @type {string}
 */
const MODEL_ECONOMY = 'gpt-4o-mini';
/**
 * Modelo padrão do conteúdo das aulas.
 * @type {string}
 */
const MODEL_CONTENT = MODEL_ECONOMY;

/**
 * Valor de uma variável de ambiente, ou o padrão se ela estiver vazia.
 * @param {string} nome
 * @param {string} padrao
 * @returns {string}
 */
const doAmbiente = (nome, padrao) => (process.env[nome] || '').trim() || padrao;

/**
 * Modelo da pesquisa web (`OPENAI_RESEARCH_MODEL`).
 * @returns {string}
 */
const modeloPesquisa = () => doAmbiente('OPENAI_RESEARCH_MODEL', MODEL_RESEARCH);
/**
 * Modelo econômico das demais etapas (`OPENAI_ECONOMY_MODEL`).
 * @returns {string}
 */
const modeloEconomia = () => doAmbiente('OPENAI_ECONOMY_MODEL', MODEL_ECONOMY);
/**
 * Modelo do conteúdo das aulas (`OPENAI_CONTENT_MODEL`); herda o modelo de economia
 * quando a variável não existe.
 * @returns {string}
 */
const modeloConteudo = () => doAmbiente('OPENAI_CONTENT_MODEL', modeloEconomia());

/**
 * Modelo de resumos, roteiros e planos (`OPENAI_SUMMARY_MODEL`; padrão: economia).
 * @returns {string}
 */
const modeloResumos = () => doAmbiente('OPENAI_SUMMARY_MODEL', modeloEconomia());
/**
 * Modelo da avaliação de primeira passada (`OPENAI_EVAL_MODEL`; padrão: economia).
 * @returns {string}
 */
const modeloAvaliacao = () => doAmbiente('OPENAI_EVAL_MODEL', modeloEconomia());
/**
 * Modelo do juiz final das versões e do redator do perfil Premium (`OPENAI_JUDGE_MODEL`; padrão: conteúdo).
 * @returns {string}
 */
const modeloJuiz = () => doAmbiente('OPENAI_JUDGE_MODEL', modeloConteudo());
/**
 * Modelo da divisão do curso em aulas (`OPENAI_DIVISAO_MODEL`; padrão: pesquisa).
 *
 * Papel próprio, e não o econômico das demais etapas de texto: devolver um array
 * com exatamente N itens é a fraqueza clássica dos modelos pequenos, e esta é uma
 * chamada por curso com saída de ~20 linhas. Em 09/12/2026 a divisão de um curso
 * de 20 aulas no `gpt-4o-mini` devolveu 21, 18 e 21 em três tentativas.
 * @returns {string}
 */
const modeloDivisao = () => doAmbiente('OPENAI_DIVISAO_MODEL', modeloPesquisa());

/**
 * Papéis de modelo usados pela governança de custo.
 * @type {string[]}
 */
const PAPEIS = ['pesquisa', 'divisao', 'resumos', 'redacao', 'avaliacao', 'juiz'];

/**
 * Modelo atual de cada papel (lê o ambiente na hora da chamada).
 * @returns {{pesquisa: string, divisao: string, resumos: string, redacao: string, avaliacao: string, juiz: string}}
 */
const modelosPorPapel = () => ({
  pesquisa: modeloPesquisa(),
  divisao: modeloDivisao(),
  resumos: modeloResumos(),
  redacao: modeloConteudo(),
  avaliacao: modeloAvaliacao(),
  juiz: modeloJuiz()
});

/**
 * Descobre o papel de uma chamada ao LLM a partir do nome da generation (`etapa.acao`).
 * @param {string} nome - Ex.: `pesquisa.web`, `conteudo.secao`, `score.juiz-final`.
 * @returns {?('pesquisa'|'resumos'|'redacao'|'avaliacao'|'juiz')} `null` para nome
 *   desconhecido ou genérico (`openai.*`): nesse caso vale o modelo da skill.
 */
function papelDaChamada(nome) {
  const n = String(nome || '');
  if (n === 'pesquisa.web') return 'pesquisa';
  // Antes do `return 'resumos'` final: a divisão cairia lá por exclusão, e aí
  // `OPENAI_SUMMARY_MODEL` passaria a governá-la sem ninguém pedir.
  if (n === 'plano-aula.dividir') return 'divisao';
  if (/^score.juiz-final/.test(n)) return 'juiz';
  if (/^(conteudo|aplicar-melhorias)./.test(n)) return 'redacao';
  if (/^(revisao|qualidade|score)./.test(n)) return 'avaliacao';
  if (/^openai./.test(n) || !n) return null;
  return 'resumos';
}

/**
 * Modelo efetivo de uma chamada: a variável do papel, se definida, vence; para a
 * redação vale o perfil de custo (economia | conteudo | juiz); senão, o da skill.
 * @param {?string} papel - Resultado de {@link papelDaChamada}.
 * @param {Object} [opcoes]
 * @param {('economia'|'conteudo'|'juiz')} [opcoes.modeloRedacao='conteudo'] - Escolha do perfil de custo.
 * @param {string} [opcoes.original] - Modelo definido pela skill.
 * @returns {string}
 */
function resolverModelo(papel, { modeloRedacao = 'conteudo', original } = {}) {
  const definido = (nome) => (process.env[nome] || '').trim();
  if (papel === 'divisao' && definido('OPENAI_DIVISAO_MODEL')) return modeloDivisao();
  if (papel === 'resumos' && definido('OPENAI_SUMMARY_MODEL')) return modeloResumos();
  if (papel === 'avaliacao' && definido('OPENAI_EVAL_MODEL')) return modeloAvaliacao();
  if (papel === 'juiz' && definido('OPENAI_JUDGE_MODEL')) return modeloJuiz();
  if (papel === 'redacao') {
    if (modeloRedacao === 'economia') return modeloEconomia();
    if (modeloRedacao === 'juiz') return modeloJuiz();
  }
  return original;
}

module.exports = {
  MODEL_RESEARCH, MODEL_ECONOMY, MODEL_CONTENT, PAPEIS,
  modeloPesquisa, modeloEconomia, modeloConteudo, modeloDivisao, modeloResumos, modeloAvaliacao, modeloJuiz,
  modelosPorPapel, papelDaChamada, resolverModelo
};
