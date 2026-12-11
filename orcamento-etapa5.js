'use strict';

/**
 * @module orcamento-etapa5
 * @description A camada que lê o ambiente e o combina com o módulo puro `conteudo-secoes.js`,
 * produzindo os números que dimensionam a Etapa 5: teto de tokens por aula,
 * fatores de nível, teto de objetivos, teto de palavras por objetivo e a escolha
 * de exemplos do criador do curso.
 *
 * Existe separado do `server.js` por dois motivos. O primeiro é de lugar: a
 * garantia central da Etapa 5 — *nenhuma combinação de `.env` produz um pedido
 * que não caiba no teto do modelo* — morava em funções que nenhum teste
 * conseguia importar, porque `require('./server')` levanta o Express inteiro. Foi
 * isso que produziu, no teste que dizia prová-la, uma reimplementação da função
 * dentro do próprio arquivo de teste. O segundo é de tamanho: são ~120 linhas
 * coesas num arquivo de quase 6.800.
 *
 * Nada aqui toca `req`, `res`, SSE, disco ou OpenAI. As dependências são
 * `process.env` e `conteudo-secoes`.
 *
 * **Contrato de carga**: `MAX_TOKENS_AULA` lê `process.env` no tempo de carga do
 * módulo, e `ORCAMENTO.teto` é um getter que o referencia. `tests/setup-env.js`
 * define as variáveis **antes** do `require`. Transformar a constante em função,
 * ou adiar a leitura, mudaria o comportamento de testes que dependem dessa ordem.
 */

const conteudoSecoes = require('./conteudo-secoes');

/**
 * Para onde vão os avisos de limitação.
 *
 * Injetado em vez de importado: o `logger` do `server.js` é construído com o
 * contexto da observabilidade, e criar outro aqui duplicaria essa configuração.
 * O padrão é não avisar, de modo que um teste que não se importe com o aviso não
 * precise montar nada.
 * @type {function(string): void}
 */
let avisar = () => {};

/**
 * Define para onde vão os avisos de limitação deste módulo.
 *
 * Chamado uma vez pelo `server.js`, logo depois de o logger existir. Um teste
 * pode injetar um coletor para asserir sobre o aviso.
 * @param {function(string): void} fn - Recebe a mensagem já formatada.
 * @returns {void}
 * @example
 * const avisos = [];
 * orcamentoEtapa5.definirAviso(m => avisos.push(m));
 */
function definirAviso(fn) {
  avisar = typeof fn === 'function' ? fn : () => {};
  jaAvisados.clear();
}

/**
 * Mensagens de limitação já emitidas, para não repetir a mesma.
 *
 * Os avisos deste módulo falam de configuração estática (`.env` combinado com a
 * escolha de exemplos), então a segunda cópia da mesma frase não informa nada —
 * e eram muitas: uma `metaDeProsa()` chama {@link palavrasPorExemploEfetivo}
 * três vezes, e a geração a chama de novo por seção, o que rendia ~11 linhas
 * idênticas por aula e afogava o log. Limpo por {@link definirAviso} para que
 * cada teste que instale um coletor comece do zero.
 * @type {Set<string>}
 */
const jaAvisados = new Set();

/**
 * Emite um aviso de limitação apenas na primeira vez que a mensagem aparece.
 * @param {string} mensagem - Aviso já formatado.
 * @returns {void}
 */
function avisarUmaVez(mensagem) {
  if (jaAvisados.has(mensagem)) return;
  jaAvisados.add(mensagem);
  avisar(mensagem);
}

// Teto de tokens de saída por aula, uniforme em todas as gerações de conteúdo
// (streaming e web-search) — teto prático de saída do gpt-4o-mini. Elevado de
// 10.000 para 16.000 em 2026-07-05 após aulas densas truncarem mesmo após
// continuação (ver change aumentar-teto-e-continuacoes-melhorias).
const MAX_TOKENS_AULA = Number(process.env.MAX_TOKENS_AULA) || conteudoSecoes.TETO_SAIDA_PADRAO;

/** Fator palavra→token e margem usados para derivar o orçamento de cada chamada. */
const ORCAMENTO = {
  fator: Number(process.env.TOKENS_POR_PALAVRA) || conteudoSecoes.TOKENS_POR_PALAVRA,
  margem: Number(process.env.MARGEM_ORCAMENTO) || conteudoSecoes.MARGEM_ORCAMENTO,
  get teto() { return MAX_TOKENS_AULA; }
};

/**
 * Multiplicadores da meta por nível, lidos do ambiente. Só sobrescreve o que
 * vier definido — os demais níveis mantêm o padrão.
 * @returns {{basico: number, avancado: number, padrao: number}}
 */
function fatoresNivelDoAmbiente() {
  return {
    basico: Number(process.env.FATOR_NIVEL_BASICO) || conteudoSecoes.FATORES_NIVEL.basico,
    avancado: Number(process.env.FATOR_NIVEL_AVANCADO) || conteudoSecoes.FATORES_NIVEL.avancado,
    padrao: Number(process.env.FATOR_NIVEL_PADRAO) || conteudoSecoes.FATORES_NIVEL.padrao
  };
}

/**
 * Teto de objetivos de aprendizagem por aula efetivamente aplicado: o menor
 * entre o que o ambiente pede (`MAX_OBJETIVOS_POR_AULA`) e a guarda absoluta do
 * parse. Serve a dois usos que precisam concordar: é o número dito ao modelo no
 * roteiro e o número com que o roteiro é conferido.
 *
 * **Não é proteção contra truncamento.** A invariante do orçamento é por
 * chamada, e cada seção é uma chamada — ela vale igual com 2 ou com 12
 * objetivos. Este teto limita o custo, o tempo e o tamanho do documento final.
 * @returns {number}
 */
function maxObjetivosPorAula() {
  const pedido = Number(process.env.MAX_OBJETIVOS_POR_AULA) || conteudoSecoes.MAX_OBJETIVOS_PADRAO;
  return Math.min(Math.max(1, Math.floor(pedido)), conteudoSecoes.MAX_SECOES_ABSOLUTO);
}

/**
 * Limite **físico** de palavras de prosa numa seção: o que cabe no orçamento de
 * saída depois de reservada a parcela dos artefatos de exemplo.
 *
 * Separado de {@link metaMaxPorObjetivo} de propósito. Aquele devolve o menor
 * entre este limite e o teto **editorial** (`PALAVRAS_MAX_POR_OBJETIVO`), e os
 * dois tetos têm naturezas diferentes: o piso `META_PALAVRAS_MIN` pode vencer o
 * editorial (é escolha de produto, com teste dedicado), mas nunca pode vencer o
 * físico — isso produziria um pedido maior que o teto do modelo, ou seja,
 * truncamento. Quem limita o piso precisa deste número, não daquele.
 *
 * Nunca negativo: com `PALAVRAS_POR_EXEMPLO` alto e 3 exemplos, a reserva pode
 * superar o que cabe.
 * @param {number} [exemplosPorSecao=0] - Artefatos que uma seção pode conter.
 * @returns {number} Palavras de prosa que cabem, no mínimo `0`.
 * @example
 * palavrasParaProsa(0);  // => 7111 com o teto padrão de 16.000 tokens
 */
function palavrasParaProsa(exemplosPorSecao = 0) {
  const n = Math.max(0, Math.round(Number(exemplosPorSecao) || 0));
  const reserva = n * palavrasPorExemploEfetivo(n);
  return Math.max(0, conteudoSecoes.palavrasQueCabem(ORCAMENTO.teto, ORCAMENTO) - reserva);
}

/**
 * Palavras por artefato de exemplo **efetivamente** aplicadas: o pedido do
 * ambiente, limitado para que a reserva inteira caiba no orçamento de saída.
 *
 * Sem este limite a invariante é inalcançável nos extremos, e o piso de zero de
 * {@link palavrasParaProsa} não basta: com `PALAVRAS_POR_EXEMPLO=2500` e 3
 * artefatos, a reserva sozinha pede 7.500 palavras contra as 7.111 que cabem no
 * teto de 16.000 tokens — a prosa já está em zero e o pedido ainda estoura.
 *
 * Limita a **fatia de cada artefato**, não a quantidade. A quantidade é escolha
 * explícita do criador do curso, mostrada na Etapa 5; entregar menos artefatos
 * do que ele pediu seria pior do que entregar artefatos mais curtos.
 * @param {number} [exemplosPorSecao=0] - Artefatos que uma seção pode conter.
 * @returns {number} Palavras por artefato, no máximo o que couber.
 */
function palavrasPorExemploEfetivo(exemplosPorSecao = 0) {
  const pedido = palavrasPorExemplo();
  const n = Math.max(0, Math.round(Number(exemplosPorSecao) || 0));
  if (n === 0) return pedido;
  const maxPorArtefato = Math.floor(
    conteudoSecoes.palavrasQueCabem(ORCAMENTO.teto, ORCAMENTO) / n);
  if (pedido > maxPorArtefato) {
    avisarUmaVez(`[conteudo] PALAVRAS_POR_EXEMPLO=${pedido} × ${n} artefato(s) não cabe ` +
      `no teto de saída (${ORCAMENTO.teto} tokens); usando ${maxPorArtefato} por artefato.`);
    return maxPorArtefato;
  }
  return pedido;
}

/**
 * Teto de palavras por objetivo efetivamente aplicado: o menor entre o que o
 * ambiente pede e o que **sobra** no orçamento de saída depois de reservada a
 * parcela dos artefatos de exemplo.
 *
 * É este `Math.min` que torna a garantia **estrutural** em vez de assertada —
 * nenhuma combinação de `.env` e de escolha de exemplos produz um pedido que não
 * caiba. Avisa quando limita, para que a diferença não seja silenciosa.
 *
 * A reserva usa a quantidade **máxima** que qualquer seção pode carregar, mesmo
 * no escopo "por aula", em que só uma seção a carregaria. Conservador de
 * propósito: a invariante vale sem depender de qual seção o modelo escolheu.
 * @param {number} [exemplosPorSecao=0] - Artefatos que uma seção pode conter.
 * @returns {number}
 */
function metaMaxPorObjetivo(exemplosPorSecao = 0) {
  const pedido = Number(process.env.PALAVRAS_MAX_POR_OBJETIVO) || conteudoSecoes.PALAVRAS_MAX_POR_OBJETIVO;
  const n = Math.max(0, Math.round(Number(exemplosPorSecao) || 0));
  const reserva = n * palavrasPorExemploEfetivo(n);
  const cabe = palavrasParaProsa(exemplosPorSecao);
  if (pedido > cabe) {
    avisarUmaVez(`[conteudo] PALAVRAS_MAX_POR_OBJETIVO=${pedido} não cabe no teto de saída ` +
      `(${ORCAMENTO.teto} tokens${reserva ? `, ${reserva} palavras reservadas para exemplos` : ''}); usando ${cabe}.`);
    return cabe;
  }
  // Terceiro limite, MEDIDO: o que o modelo entrega de prosa numa chamada, já
  // descontados os artefatos. Caber no orçamento de tokens não basta — o teto
  // de 6.000 cabia, e reprovava todas as seções. Ver
  // `prosaEntreguePorChamada` em conteudo-secoes.js.
  const entrega = conteudoSecoes.prosaEntreguePorChamada(n);
  if (pedido > entrega) {
    avisarUmaVez(`[conteudo] PALAVRAS_MAX_POR_OBJETIVO=${pedido} está acima do que o modelo ` +
      `entrega de prosa por chamada com ${n} artefato(s) de exemplo; usando ${entrega}. ` +
      `Pedir mais não produz texto maior — produz seção reprovada e expansão gasta.`);
    return entrega;
  }
  return pedido;
}

/**
 * Meta de palavras de **prosa** por objetivo de aprendizagem — o número que a
 * Etapa 5 pede ao modelo em cada seção, já sem a parcela dos artefatos.
 *
 * Reúne os três limites num lugar só, e é de propósito que seja aqui e não no
 * `server.js`: é esta a garantia que precisa ser executável por um teste.
 *
 * 1. O teto é o menor entre o editorial e o físico ({@link metaMaxPorObjetivo}).
 * 2. O piso `META_PALAVRAS_MIN` é limitado pelo físico ({@link palavrasParaProsa}),
 *    **não** pelo teto combinado. A diferença importa: o piso vence o teto
 *    editorial por desenho — é escolha de produto, com teste dedicado em
 *    `tests/unit/orcamento-de-saida.test.js` — mas contra o limite físico não
 *    pode vencer, porque produziria um pedido maior que o teto do modelo.
 * 3. O fator de nível vem do ambiente.
 * @param {Object} opcoes
 * @param {string} [opcoes.nivel] - Nível do curso (`basico`, `avancado`, …).
 * @param {number} [opcoes.exemplos=0] - Artefatos que uma seção pode conter.
 * @returns {number} Palavras de prosa por objetivo.
 * @example
 * metaDeProsa({ nivel: 'intermediario', exemplos: 2 });
 */
function metaDeProsa({ nivel, exemplos = 0 } = {}) {
  const maxPorObjetivo = metaMaxPorObjetivo(exemplos);
  const pisoPedido = Number(process.env.META_PALAVRAS_MIN) || conteudoSecoes.META_PALAVRAS_MIN;
  const metaMin = Math.min(pisoPedido, palavrasParaProsa(exemplos));
  if (metaMin < pisoPedido) {
    avisarUmaVez(`[conteudo] META_PALAVRAS_MIN=${pisoPedido} não cabe junto com ` +
      `${exemplos} exemplo(s) por seção; usando ${metaMin}.`);
  }
  return conteudoSecoes.metaPorObjetivo({
    nivel,
    maxPorObjetivo,
    metaMin,
    fatoresNivel: fatoresNivelDoAmbiente()
  });
}

/**
 * Palavras reservadas por artefato de exemplo no orçamento de saída.
 * @returns {number}
 */
function palavrasPorExemplo() {
  return Number(process.env.PALAVRAS_POR_EXEMPLO) || conteudoSecoes.PALAVRAS_POR_EXEMPLO;
}

/**
 * Escolha de exemplos do criador do curso, normalizada: escopo (`objetivo` ou
 * `aula`) e quantidade (0 a 3). Projeto anterior a este controle, sem a escolha
 * gravada, cai no padrão do ambiente e, na falta dele, no padrão do módulo.
 *
 * **Não** usa o idioma `Number(process.env.X) || PADRAO` que o resto do projeto
 * usa: aqui o `0` é uma escolha legítima ("sem artefatos numerados"), e aquele
 * idioma a trataria como ausência, devolvendo o padrão.
 * @param {Object} sess - Sessão do projeto.
 * @returns {{escopo: ('objetivo'|'aula'), quantidade: number}}
 */
function exemplosDaConfig(sess) {
  const naConfig = sess?.config?.exemplosQtd;
  const noAmbiente = process.env.EXEMPLOS_QTD_PADRAO;
  const quantidade = naConfig !== undefined && naConfig !== null && naConfig !== ''
    ? naConfig
    : (noAmbiente !== undefined && noAmbiente !== '' ? noAmbiente : undefined);
  return conteudoSecoes.normalizarExemplos({
    escopo: sess?.config?.exemplosEscopo || process.env.EXEMPLOS_ESCOPO_PADRAO,
    quantidade
  });
}

/**
 * Orçamento de saída (`max_tokens`) de uma seção de aula: a meta de prosa MAIS a
 * reserva dos artefatos de exemplo que a seção declarou.
 *
 * Existe para que os dois pontos que pedem a MESMA seção ao modelo — a geração e
 * a passada de expansão — não possam divergir. Divergiram: a expansão derivava o
 * teto só de `meta`, enquanto o prompt pedia prosa **e** exemplos. Como o
 * artefato vem por último na seção, o corte caía justamente nele, a resposta
 * voltava com `finish_reason: 'length'` e era descartada inteira — a seção que
 * fora mandada para expansão por não ter exemplos continuava sem exemplos.
 *
 * Usa {@link palavrasPorExemploEfetivo}, nunca o `palavrasPorExemplo()` bruto: a
 * fatia de cada artefato é limitada para que a reserva caiba no teto, e o pedido
 * bruto reabriria a conta que {@link metaDeProsa} fechou.
 * @param {Object} secao - Seção planejada no roteiro.
 * @param {number} secao.meta - Palavras de prosa previstas para a seção.
 * @param {number} [secao.exemplos=0] - Artefatos de exemplo que a seção carrega.
 * @returns {number} `max_tokens` da chamada que redige ou reescreve a seção.
 * @example
 * orcamentoDaSecao({ meta: 800, exemplos: 2 });
 */
function orcamentoDaSecao(secao) {
  const n = Math.max(0, Math.round(Number(secao?.exemplos) || 0));
  const palavras = (Number(secao?.meta) || 0) + n * palavrasPorExemploEfetivo(n);
  return conteudoSecoes.orcamentoDeSaida(palavras, ORCAMENTO);
}

module.exports = {
  definirAviso,
  MAX_TOKENS_AULA,
  ORCAMENTO,
  fatoresNivelDoAmbiente,
  maxObjetivosPorAula,
  palavrasParaProsa,
  metaMaxPorObjetivo,
  metaDeProsa,
  palavrasPorExemplo,
  palavrasPorExemploEfetivo,
  orcamentoDaSecao,
  exemplosDaConfig
};
