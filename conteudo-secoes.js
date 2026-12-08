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

// ── Teto de objetivos por aula ───────────────────────────────────────────────
// São DOIS limites, com naturezas diferentes:
//
// MAX_OBJETIVOS_PADRAO é decisão pedagógica e de custo, e por isso é
// configurável (MAX_OBJETIVOS_POR_AULA no ambiente). Conta só as seções de
// objetivo: a síntese e o quadro sinótico ficam de fora, porque não são
// objetivos de aprendizagem — confundir os dois faria uma aula de 12 objetivos
// somar 14 seções e ser rejeitada por um limite de 12.
//
// MAX_SECOES_ABSOLUTO é guarda de sanidade do parse e NÃO é configurável: um
// roteiro com 50 seções é resposta degenerada do modelo, não decisão de quem
// monta o curso. Fica acima do teto configurável para nunca ser ele a barrar
// um roteiro legítimo.
//
// Por que o teto importa mais agora: até 2026-12-08 a aula tinha um total fixo
// repartido entre as seções, então mais objetivos só deixavam cada seção mais
// rasa. Com o dimensionamento POR OBJETIVO, cada objetivo pede
// PALAVRAS_MAX_POR_OBJETIVO inteiro — e o total da aula passou a ser
// (objetivos + PESO_SINTESE + PESO_SINOTICO) × essa meta. A constante não
// mudou; a exposição que ela controla, sim.
const MAX_OBJETIVOS_PADRAO = 12;
const MAX_SECOES_ABSOLUTO = 20;

const FATOR_MINIMO = 0.8; // abaixo de 80% da meta a seção é considerada curta

// Seções que consolidam em vez de ensinar conteúdo novo pedem menos texto que
// uma seção de objetivo. O sinótico é revisão da aula anterior; a síntese
// fecha a atual.
const PESO_SINTESE = 0.5;
const PESO_SINOTICO = 0.5;

// ── Tamanho do material e orçamento de saída ─────────────────────────────────
// Constantes nomeadas, e não literais soltos numa expressão, porque
// PALAVRAS_MAX_POR_OBJETIVO sustenta a garantia de que nenhum pedido excede o
// teto do modelo — e um número invisível não pode sustentar garantia nenhuma.
//
// O tamanho do material é dimensionado POR OBJETIVO DE APRENDIZAGEM, não pela
// duração da aula. O roteiro cria uma seção por objetivo, então é o objetivo —
// não o relógio — que determina quanto material é preciso.
//
// Substituiu PALAVRAS_POR_MINUTO em 2026-12-08. O modelo anterior derivava o
// tamanho de `minutos × densidade` e repartia esse total entre as seções, o que
// produzia o efeito perverso de a aula MAIS ambiciosa sair MAIS rasa em cada
// ponto: 60 min com 2 objetivos dava 900 por objetivo; com 5 objetivos, 360.
const PALAVRAS_MAX_POR_OBJETIVO = 6000;
const META_PALAVRAS_MIN = 800;

/**
 * Multiplicadores da meta por nível do curso: material básico é mais enxuto,
 * avançado é mais denso. Eram literais dentro de `estimarMetaPalavrasAula`,
 * ao lado dos números que já haviam sido nomeados — calibração pedagógica
 * escondida no meio de uma expressão.
 * @type {{basico: number, avancado: number, padrao: number}}
 */
const FATORES_NIVEL = { basico: 0.9, avancado: 1.15, padrao: 1 };

// Conversão palavra→token: ~1,5 token por palavra em português, mais a
// sobrecarga de Markdown (cabeçalhos, marcadores, cercas de código). Ponto de
// partida a ser calibrado com `usage` real — ver scripts/calibrar-fator-tokens.js.
const TOKENS_POR_PALAVRA = 1.8;
const MARGEM_ORCAMENTO = 1.25;    // folga sobre o tamanho pedido
const TETO_SAIDA_PADRAO = 16000;  // teto prático de saída do gpt-4o-mini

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
 * @param {number} [opcoes.maxObjetivos=12] - Teto de seções de objetivo (síntese e quadro
 *   sinótico não contam). Limitado internamente a `MAX_SECOES_ABSOLUTO`.
 * @param {function(Object): void} [opcoes.aoRejeitar] - Chamado de forma síncrona quando a
 *   resposta é recusada, com `{motivo, objetivos, secoes, max}`. Existe para que quem chama
 *   possa **guiar a retentativa** em vez de reenviar o mesmo prompt: sem o motivo, a segunda
 *   tentativa é a mesma jogada de dados com o mesmo dado. O módulo continua puro — quem
 *   recebe o aviso decide o que fazer com ele.
 * @returns {?Array<{titulo: string, objetivo: string, tipo: ('sinótico'|'sintese'|'conteudo')}>}
 *   Seções da aula, ou `null` se o formato for inválido (sem `secoes`, título com menos
 *   de 3 ou mais de 90 caracteres, seções acima do limite absoluto ou objetivos acima do teto).
 * @example
 * parseRoteiroAula(json, { primeiraAula: true }); // sem Quadro Sinótico
 * @example
 * let recusa = null;
 * parseRoteiroAula(json, { maxObjetivos: 6, aoRejeitar: (m) => { recusa = m; } });
 * // recusa === { motivo: 'objetivos-demais', objetivos: 9, max: 6 }
 */
function parseRoteiroAula(resposta, { primeiraAula = false, maxObjetivos = MAX_OBJETIVOS_PADRAO, aoRejeitar } = {}) {
  const recusar = (motivo) => {
    if (typeof aoRejeitar === 'function') aoRejeitar(motivo);
    return null;
  };
  let texto = String(resposta || '').trim();
  const cerca = texto.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (cerca) texto = cerca[1].trim();
  const ini = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (ini < 0 || fim <= ini) return recusar({ motivo: 'formato' });
  let obj;
  try { obj = JSON.parse(texto.slice(ini, fim + 1)); } catch { return recusar({ motivo: 'formato' }); }
  if (!Array.isArray(obj?.secoes) || !obj.secoes.length) return recusar({ motivo: 'formato' });
  // Barra a resposta degenerada antes de processá-la seção por seção.
  if (obj.secoes.length > MAX_SECOES_ABSOLUTO) {
    return recusar({ motivo: 'secoes-demais', secoes: obj.secoes.length, max: MAX_SECOES_ABSOLUTO });
  }

  const vistos = new Set();
  const secoes = [];
  for (const s of obj.secoes) {
    const titulo = String(s?.titulo || '').replace(/^#+\s*/, '').trim();
    if (titulo.length < 3 || titulo.length > 90) return recusar({ motivo: 'formato' });
    const chave = norm(titulo);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const bruta = { titulo, objetivo: String(s?.objetivo || '').trim(), tipo: String(s?.tipo || '').trim() };
    secoes.push({ ...bruta, tipo: tipoDaSecao(bruta) });
  }
  if (!secoes.length) return recusar({ motivo: 'formato' });

  // O `Math.min` fica aqui, e não só em quem chama: é este módulo que recusa o
  // roteiro, então é aqui que a garantia precisa valer, venha o número de onde vier.
  const teto = Math.min(Number(maxObjetivos) > 0 ? Number(maxObjetivos) : MAX_OBJETIVOS_PADRAO, MAX_SECOES_ABSOLUTO);
  const objetivos = secoes.filter(s => s.tipo === 'conteudo').length;
  if (objetivos > teto) return recusar({ motivo: 'objetivos-demais', objetivos, max: teto });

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
 * Meta de palavras de UM objetivo de aprendizagem, ajustada pelo nível do curso
 * (básico ×0,9; avançado ×1,15) e limitada a [`META_PALAVRAS_MIN`, `maxPorObjetivo`].
 *
 * **A duração da aula não entra na conta.** O roteiro cria uma seção por
 * objetivo, então é o objetivo que determina quanto material é preciso; o
 * relógio determina o ritmo da exposição, não o volume do apoio ao instrutor.
 *
 * Os limites são parâmetros, não constantes fixas: quem chama (o `server.js`)
 * pode baixá-los a partir do ambiente **e do que cabe no orçamento de saída**.
 * Este módulo não lê `process.env` — ver o `@module` no topo.
 * @param {Object} [opcoes]
 * @param {string} [opcoes.nivel] - Nível do curso.
 * @param {number} [opcoes.maxPorObjetivo=6000] - Teto de palavras por objetivo.
 * @param {number} [opcoes.metaMin=800] - Piso de palavras por objetivo.
 * @param {{basico: (number|undefined), avancado: (number|undefined), padrao: (number|undefined)}} [opcoes.fatoresNivel]
 *   Multiplicadores por nível; o que vier é mesclado sobre os padrões.
 * @returns {number}
 * @example
 * metaPorObjetivo({ nivel: 'intermediario' });                    // => 6000
 * metaPorObjetivo({ nivel: 'basico' });                           // => 5400
 * metaPorObjetivo({ nivel: 'medio', maxPorObjetivo: 1200 });      // => 1200
 */
function metaPorObjetivo({
  nivel,
  maxPorObjetivo = PALAVRAS_MAX_POR_OBJETIVO,
  metaMin = META_PALAVRAS_MIN,
  fatoresNivel = FATORES_NIVEL
} = {}) {
  const n = norm(nivel);
  const f = { ...FATORES_NIVEL, ...fatoresNivel };
  const fator = n.startsWith('basic') || n.startsWith('inic') ? f.basico
    : n.startsWith('avanc') ? f.avancado
      : f.padrao;
  return Math.max(metaMin, Math.min(maxPorObjetivo, Math.round(maxPorObjetivo * fator)));
}

/**
 * Converte uma meta de palavras no teto de `max_tokens` que a comporta, com
 * margem de segurança, nunca acima do teto de saída do modelo.
 *
 * Existe porque um teto fixo por etapa é simultaneamente excessivo para a seção
 * pequena e insuficiente para a grande: com 4.000 tokens fixos, uma seção de 600
 * palavras tinha folga inerte e uma de 2.160 estourava com 3% de margem.
 * @param {number} metaPalavras - Tamanho declarado no pedido.
 * @param {Object} [opcoes]
 * @param {number} [opcoes.fator=1.8] - Tokens por palavra (português + Markdown).
 * @param {number} [opcoes.margem=1.25] - Folga sobre o tamanho pedido.
 * @param {number} [opcoes.teto=16000] - Teto de saída do modelo.
 * @returns {number} `max_tokens` da chamada.
 * @example
 * orcamentoDeSaida(600);   // => 1350
 * orcamentoDeSaida(2160);  // => 4860
 */
function orcamentoDeSaida(metaPalavras, { fator = TOKENS_POR_PALAVRA, margem = MARGEM_ORCAMENTO, teto = TETO_SAIDA_PADRAO } = {}) {
  const pedido = Number(metaPalavras) > 0 ? Number(metaPalavras) : 0;
  return Math.min(teto, Math.ceil(pedido * fator * margem));
}

/**
 * Quantas palavras cabem num teto de saída — a inversa de `orcamentoDeSaida`.
 *
 * É o que torna a garantia **estrutural**: o `server.js` aplica
 * `Math.min(pedido, palavrasQueCabem(...))` ao teto de palavras por aula, de
 * modo que nenhum valor de ambiente consiga produzir um pedido que não caiba.
 * @param {number} [teto=16000] - Teto de saída do modelo.
 * @param {Object} [opcoes]
 * @param {number} [opcoes.fator=1.8]
 * @param {number} [opcoes.margem=1.25]
 * @returns {number} Máximo de palavras pedíveis numa chamada.
 * @example
 * palavrasQueCabem(16000); // => 7111
 */
function palavrasQueCabem(teto = TETO_SAIDA_PADRAO, { fator = TOKENS_POR_PALAVRA, margem = MARGEM_ORCAMENTO } = {}) {
  return Math.floor(teto / (fator * margem));
}

/**
 * Indica se um texto do tamanho declarado cabe no teto de saída.
 *
 * Usada pela Etapa 6 para decidir, **antes** de montar o prompt, se autoriza a
 * reescrita integral da aula ou obriga o patch por seção.
 * @param {number} metaPalavras
 * @param {number} [teto=16000]
 * @param {Object} [opcoes]
 * @param {number} [opcoes.fator=1.8]
 * @param {number} [opcoes.margem=1.25]
 * @returns {boolean}
 * @example
 * cabeNoTeto(2000, 16000);  // => true
 * cabeNoTeto(9000, 16000);  // => false
 */
function cabeNoTeto(metaPalavras, teto = TETO_SAIDA_PADRAO, { fator = TOKENS_POR_PALAVRA, margem = MARGEM_ORCAMENTO } = {}) {
  return Math.ceil(Number(metaPalavras || 0) * fator * margem) <= teto;
}

/**
 * Meta de palavras de cada seção, aplicando o peso do tipo sobre a meta de um
 * objetivo: seção de conteúdo pesa 1; síntese e quadro sinótico pesam metade,
 * porque consolidam em vez de ensinar conteúdo novo.
 *
 * **Não reparte um total** — é o oposto do modelo anterior
 * (`distribuirMetaPalavras`), em que a aula tinha um bolo fixo e cada seção
 * recebia uma fatia. Repartir fazia a aula mais ambiciosa sair mais rasa em
 * cada ponto; aqui o total da aula é consequência de quantos objetivos ela tem.
 * @param {number} metaObjetivo - Meta de um objetivo, de {@link metaPorObjetivo}.
 * @param {Array<{titulo: string, tipo: (string|undefined)}>} secoes - Seções do roteiro.
 * @returns {number[]} Meta de cada seção, na mesma ordem.
 * @example
 * metasPorSecao(6000, [{ titulo: 'A' }, { titulo: 'B' }, { titulo: 'Síntese' }]);
 * // => [6000, 6000, 3000]  (total da aula: 15.000)
 */
function metasPorSecao(metaObjetivo, secoes) {
  const peso = (s) => {
    const tipo = tipoDaSecao(s);
    return tipo === 'sintese' ? PESO_SINTESE : tipo === 'sinótico' ? PESO_SINOTICO : 1;
  };
  return (secoes || []).map(s => Math.round(metaObjetivo * peso(s)));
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
  contarPalavras, parseRoteiroAula, metaPorObjetivo, metasPorSecao,
  verificarCompletude, caudaAberta, blocoDeCodigoAberto, ehSintese, ehMesmoTitulo,
  tipoDaSecao, limparFechamentosForaDeEscopo, FATOR_MINIMO,
  orcamentoDeSaida, palavrasQueCabem, cabeNoTeto,
  PALAVRAS_MAX_POR_OBJETIVO, META_PALAVRAS_MIN, FATORES_NIVEL,
  MAX_OBJETIVOS_PADRAO, MAX_SECOES_ABSOLUTO,
  PESO_SINTESE, PESO_SINOTICO,
  TOKENS_POR_PALAVRA, MARGEM_ORCAMENTO, TETO_SAIDA_PADRAO
};
