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

/**
 * Faixa de extensão de uma seção: o teto é a meta, o piso é o mínimo que a
 * verificação de completude aceita.
 *
 * Existe para que o prompt peça exatamente o que a verificação cobra. Até
 * 10/12/2026 o prompt dizia "NO MÁXIMO N palavras" e a verificação reprovava
 * abaixo de `N × FATOR_MINIMO`: o modelo obedecia ao teto e era reprovado pelo
 * piso que ninguém lhe havia pedido. As 20 aulas de um curso inteiro saíram
 * marcadas curtas por isso.
 *
 * Só o teto dimensiona o orçamento de saída da chamada — derivar o orçamento do
 * piso devolveria o problema que a derivação pela meta resolveu.
 * @param {number} meta - Meta de palavras da seção (o teto da faixa).
 * @returns {{piso: number, teto: number}}
 * @example
 * faixaDaMeta(1500); // => { piso: 1200, teto: 1500 }
 */
function faixaDaMeta(meta) {
  const teto = Number(meta) > 0 ? Math.round(Number(meta)) : 0;
  return { piso: Math.round(teto * FATOR_MINIMO), teto };
}

/** A partir desta fração de seções curtas, o suspeito é a meta, não a redação. */
const FRACAO_CURTAS_PARA_ALERTA = 0.5;

/**
 * Cria o emissor do aviso de meta desalinhada — uma instância por geração.
 *
 * A passada de expansão existe para a seção que saiu curta por acaso. Quando
 * dispara em quase todas, o errado é a meta: gasta-se uma chamada extra por
 * seção sem nenhuma chance de alcançá-la. Em 10/12/2026 isso rodou em 108 das
 * 127 seções de um curso — o dobro do custo da etapa — e nada na tela disse ao
 * usuário o que estava acontecendo.
 *
 * O aviso sai uma vez por geração: num curso de 20 aulas, um por aula vira
 * ruído e deixa de ser lido. Ele informa e não interrompe nada — mudar a meta é
 * decisão de quem monta o curso.
 * @returns {function({totalSecoes: number, curtas: number, aula: number}): ?string}
 *   Devolve a mensagem na primeira aula que satisfizer a condição e `null` nas
 *   demais chamadas.
 * @example
 * const avisar = criarAvisoDeMetaDesalinhada();
 * avisar({ totalSecoes: 6, curtas: 5, aula: 1 }); // => 'Aula 1: 5 de 6 seções...'
 * avisar({ totalSecoes: 6, curtas: 6, aula: 2 }); // => null (já avisou)
 */
function criarAvisoDeMetaDesalinhada() {
  let emitido = false;
  return ({ totalSecoes, curtas, aula }) => {
    const total = Math.max(0, Math.round(Number(totalSecoes) || 0));
    const nCurtas = Math.max(0, Math.round(Number(curtas) || 0));
    if (emitido || total < 1) return null;
    if (nCurtas < Math.ceil(total * FRACAO_CURTAS_PARA_ALERTA)) return null;
    emitido = true;
    return `Aula ${aula}: ${nCurtas} de ${total} seções ficaram abaixo da meta. `
      + 'Isso indica que a meta de palavras está acima do que o modelo entrega por seção — '
      + 'cada seção curta custa uma chamada extra de expansão que não tem como alcançá-la. '
      + 'Reduza PALAVRAS_MAX_POR_OBJETIVO (no .env) para aproximá-la do que vem sendo entregue.';
  };
}

// Seções que consolidam em vez de ensinar conteúdo novo pedem menos texto que
// uma seção de objetivo. O sinótico é revisão da aula anterior; a síntese
// fecha a atual.
//
// O peso se aplica à CAPACIDADE da chamada (prosa sem artefato), não à meta da
// seção de objetivo — ver `metasPorSecao`. Com 0,5 sobre a meta do objetivo,
// medido em 11/12/2026, as duas seções pediam 675 palavras e entregavam 676:
// presas ao teto, quando sem teto entregavam ~1.018. O peso estava cortando
// texto que o modelo escreveria.
const PESO_SINTESE = 0.75;
const PESO_SINOTICO = 0.75;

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
// MEDIDO em 11/12/2026, modelo de redação `gpt-4o-mini`, n=52 seções de
// objetivo com 2 artefatos de exemplo cada:
//
//   total da chamada  min 929 · p10 1.039 · MEDIANA 1.192 · p90 1.419
//   prosa (o que a verificação mede)  min 601 · p10 730 · MEDIANA 892 · p90 1.091
//   artefatos  mediana 296, ou ~148 por artefato
//
// Duas lições, as duas contraintuitivas:
//
// 1. O TOTAL POR CHAMADA É ~1.200 PALAVRAS, qualquer que seja o teto pedido.
//    Com teto de 2.250 saíram 1.018; com 4.500, 1.234; com 1.350, 1.192. Pedir
//    mais não produz mais — produz seção reprovada e expansão gasta à toa.
//
// 2. O ARTEFATO NÃO É TEXTO EXTRA: ele sai de dentro desse total. A verificação
//    mede só a prosa (`contarPalavrasSemExemplos`), então cada artefato pedido
//    reduz a prosa disponível. Foi o que reprovou 88% das seções em 11/12: a
//    meta de prosa era 1.350 e a prosa entregue, 892, porque ~300 palavras
//    foram para os dois artefatos.
//
// Daí o teto ser a capacidade da chamada, e o desconto dos artefatos ser
// explícito em `prosaEntreguePorChamada`.
//
// A medição é de curso básico/intermediário. Outro modelo pede medição própria:
// as palavras por seção ficam em `estadoAulas`, no `projeto.json` do curso.
const PALAVRAS_MAX_POR_OBJETIVO = 1200;
const PALAVRAS_ENTREGUES_POR_CHAMADA = 1200; // mediana do TOTAL por chamada
const PALAVRAS_POR_ARTEFATO_ENTREGUE = 150;  // mediana por artefato entregue

/**
 * Prosa que o modelo entrega numa chamada, descontados os artefatos de exemplo.
 *
 * É o terceiro limite da meta, ao lado do teto editorial (`.env`) e do que cabe
 * no orçamento de tokens: um limite **medido**, não físico nem pedagógico.
 * Existe porque o artefato não é texto extra — sai do mesmo total de ~1.200
 * palavras que o modelo escreve por chamada. Sem este desconto, pedir 2
 * exemplos reprovava a seção pela prosa que os exemplos consumiram.
 * @param {number} [exemplos=0] - Artefatos que a seção se compromete a entregar.
 * @returns {number} Palavras de prosa esperadas, nunca negativo.
 * @example
 * prosaEntreguePorChamada(0); // => 1200
 * prosaEntreguePorChamada(2); // => 900
 */
function prosaEntreguePorChamada(exemplos = 0) {
  const n = Math.max(0, Math.round(Number(exemplos) || 0));
  return Math.max(0, PALAVRAS_ENTREGUES_POR_CHAMADA - n * PALAVRAS_POR_ARTEFATO_ENTREGUE);
}
const META_PALAVRAS_MIN = 800;

// ── Exemplos como artefato ───────────────────────────────────────────────────
// Um "exemplo" aqui é um ARTEFATO que o aluno acompanha: um algoritmo num curso
// de programação, uma receita num de culinária, uma cláusula num de contratos.
// Não é a analogia em prosa que a subseção "### Exemplos práticos" já continha —
// essa continua existindo e continua contando para a meta.
//
// O delimitador é um cabeçalho Markdown de nível 4, e não uma cerca de código
// (```), justamente porque a cerca é específica de programação. Um cabeçalho
// serve igualmente a algoritmo, receita e procedimento.

// ATENÇÃO: NÚMERO NÃO MEDIDO. A linha de base (docs/baseline/) tem ZERO
// artefatos — só analogia em prosa —, então não há o que medir até o primeiro
// curso rodar sob estas regras. 400 é conservador de propósito: errar para cima
// reserva orçamento à toa, errar para baixo trunca o artefato, que vem por
// último na seção. Calibrar com scripts/calibrar-fator-tokens.js.
const PALAVRAS_POR_EXEMPLO = 400;

const EXEMPLOS_QTD_PADRAO = 1;
const EXEMPLOS_QTD_MAX = 3;
const EXEMPLOS_ESCOPO_PADRAO = 'objetivo'; // 'objetivo' | 'aula'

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
 * Cabeçalho que delimita um artefato de exemplo (`#### Exemplo N`).
 * @type {RegExp}
 */
const CABECALHO_EXEMPLO = /^#{4}[ \t]*Exemplo\b/i;

/**
 * Cabeçalho de nível 2 a 4, que encerra um bloco de exemplo em curso.
 * @type {RegExp}
 */
const CABECALHO_QUALQUER = /^#{2,4}[ \t]/;

/**
 * Quebra o texto em linhas dizendo, para cada uma, se ela está dentro de uma
 * cerca de código — três crases no início da linha, a mesma definição que
 * `blocoDeCodigoAberto` usa, para que as duas funções concordem sobre o que é
 * uma cerca. A linha que abre e a que fecha a cerca contam como dentro.
 *
 * É esta varredura que impede confundir um `#### Exemplo` **citado** dentro de
 * um bloco de código com um artefato que a seção realmente entregou — caso
 * corriqueiro em material sobre documentação, Markdown ou modelos de documento,
 * em que o cabeçalho é mostrado ao aluno para ele preencher. Uma regex sobre o
 * texto inteiro não tem como saber disso.
 * @param {*} texto
 * @returns {Array<{linha: string, dentro: boolean}>} Uma entrada por linha.
 */
function linhasComEstadoDeCerca(texto) {
  let dentro = false;
  return String(texto || '').split('\n').map((linha) => {
    const cerca = /^\s*```/.test(linha);
    const estava = dentro;
    if (cerca) dentro = !dentro;
    return { linha, dentro: estava || cerca };
  });
}

/**
 * Remove os blocos de exemplo (`#### Exemplo N` até o próximo cabeçalho de nível
 * 4, 3 ou 2) e devolve o restante do texto.
 *
 * Remove **só os blocos numerados**, e não a subseção `### Exemplos práticos`
 * inteira: a subseção contém também a analogia em prosa, que sempre contou para
 * a meta e deve continuar contando. Com zero exemplos nada é removido, e a
 * escolha "0 exemplos" fica literalmente sem efeito sobre a contagem.
 *
 * Tanto o cabeçalho que abre o bloco quanto o que o fecha só valem **fora de
 * cerca de código**. Sem isso, um `#### Exemplo` citado dentro de uma cerca
 * abria um bloco que, por não haver cabeçalho posterior fora dela, era comido
 * até o fim da entrada e levava junto a prosa seguinte: a seção boa aparecia
 * com um punhado de palavras, era marcada `curta` e reescrita à toa.
 * @param {*} texto
 * @returns {string} O texto sem os blocos de exemplo.
 * @example
 * semBlocosDeExemplo('Prosa.\n#### Exemplo 1\ncorpo\n### Fim'); // 'Prosa.\n### Fim'
 */
function semBlocosDeExemplo(texto) {
  let descartando = false;
  const mantidas = [];
  for (const { linha, dentro } of linhasComEstadoDeCerca(texto)) {
    if (!dentro && CABECALHO_EXEMPLO.test(linha)) { descartando = true; continue; }
    if (descartando && !dentro && CABECALHO_QUALQUER.test(linha)) descartando = false;
    if (!descartando) mantidas.push(linha);
  }
  return mantidas.join('\n');
}

/**
 * Conta as palavras de um texto **ignorando os blocos de exemplo**.
 *
 * É esta contagem que decide se a seção ficou `curta`. A contagem por espaço em
 * branco penaliza o artefato: um algoritmo de 12 linhas conta 33 "palavras",
 * enquanto duas frases de prosa contam 49. Sem separar, uma seção rica em
 * exemplo era marcada como pobre e devolvida ao modelo para ser reescrita com
 * mais prosa — o oposto do que se queria.
 * @param {*} texto
 * @returns {number}
 * @example
 * contarPalavrasSemExemplos('Prosa aqui.\n\n#### Exemplo 1\n\ncodigo codigo'); // 2
 */
function contarPalavrasSemExemplos(texto) {
  return contarPalavras(semBlocosDeExemplo(texto));
}

/**
 * Conta os artefatos de exemplo presentes num texto.
 *
 * Conta cabeçalhos `#### Exemplo`, não cercas de código: a cerca é específica de
 * programação, e o mesmo material pode precisar de uma receita, um procedimento
 * ou uma cláusula contratual.
 *
 * Um cabeçalho **dentro** de cerca não conta: ali ele é texto citado, o modelo
 * que o aluno deve preencher. Contá-lo deixaria passar a verificação uma seção
 * que declarou um exemplo e não entregou nenhum.
 * @param {*} texto
 * @returns {number}
 * @example
 * contarExemplos('#### Exemplo 1\ncorpo'); // 1
 */
function contarExemplos(texto) {
  return linhasComEstadoDeCerca(texto)
    .filter(({ linha, dentro }) => !dentro && CABECALHO_EXEMPLO.test(linha)).length;
}

/**
 * Normaliza a escolha de exemplos feita pelo criador do curso.
 *
 * Config ausente ou inválida cai no padrão (`objetivo`, 1) — projetos criados
 * antes deste controle continuam gerando como antes.
 * @param {Object} [escolha]
 * @param {string} [escolha.escopo] - `'objetivo'` ou `'aula'`.
 * @param {*} [escolha.quantidade] - 0 a 3.
 * @returns {{escopo: ('objetivo'|'aula'), quantidade: number}}
 * @example
 * normalizarExemplos({ escopo: 'aula', quantidade: '2' }); // { escopo: 'aula', quantidade: 2 }
 * normalizarExemplos(); // { escopo: 'objetivo', quantidade: 1 }
 */
function normalizarExemplos({ escopo, quantidade } = {}) {
  const e = norm(escopo).startsWith('aula') ? 'aula' : EXEMPLOS_ESCOPO_PADRAO;
  const n = Number(quantidade);
  const q = Number.isFinite(n) ? Math.min(EXEMPLOS_QTD_MAX, Math.max(0, Math.round(n))) : EXEMPLOS_QTD_PADRAO;
  return { escopo: e, quantidade: q };
}

/**
 * Quantos exemplos cada seção deve conter.
 *
 * No escopo `objetivo` a atribuição é mecânica — toda seção de conteúdo recebe a
 * quantidade escolhida — e o modelo não é consultado: pedir-lhe o que já se sabe
 * só cria superfície para erro. No escopo `aula` a decisão é de domínio (em
 * culinária uma receita pode servir a dois objetivos), então vem do campo
 * `exemplos` que o roteiro declarou; `parseRoteiroAula` já conferiu a soma.
 *
 * Síntese e quadro sinótico nunca recebem exemplos: consolidam o que já foi
 * ensinado, não introduzem artefato novo.
 * @param {Array<{tipo: string, exemplos: (number|undefined)}>} secoes
 * @param {{escopo: string, quantidade: number}} escolha
 * @returns {number[]} Um número por seção, na mesma ordem.
 */
function exemplosPorSecao(secoes, escolha) {
  const { escopo, quantidade } = normalizarExemplos(escolha);
  return (secoes || []).map(s => {
    if (tipoDaSecao(s) !== 'conteudo') return 0;
    if (escopo === 'aula') return Math.max(0, Math.round(Number(s?.exemplos) || 0));
    return quantidade;
  });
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
 * @param {?number} [opcoes.exemplosEsperados=null] - Total de exemplos que o roteiro deve
 *   distribuir entre as seções (escopo "por aula"). `null` desliga a conferência — é o caso
 *   do escopo "por objetivo", em que a atribuição é mecânica e o modelo não é consultado.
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
function parseRoteiroAula(resposta, { primeiraAula = false, maxObjetivos = MAX_OBJETIVOS_PADRAO, exemplosEsperados = null, aoRejeitar } = {}) {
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
    // `exemplos` ausente vira undefined, não 0: um roteiro de projeto anterior,
    // gerado antes deste campo existir, não declara nada — e "não declarou" é
    // diferente de "declarou zero". Só o primeiro cai no escopo configurado.
    const n = Number(s?.exemplos);
    const exemplos = Number.isFinite(n) ? Math.max(0, Math.round(n)) : undefined;
    secoes.push({ ...bruta, tipo: tipoDaSecao(bruta), exemplos });
  }
  if (!secoes.length) return recusar({ motivo: 'formato' });

  // O `Math.min` fica aqui, e não só em quem chama: é este módulo que recusa o
  // roteiro, então é aqui que a garantia precisa valer, venha o número de onde vier.
  const teto = Math.min(Number(maxObjetivos) > 0 ? Number(maxObjetivos) : MAX_OBJETIVOS_PADRAO, MAX_SECOES_ABSOLUTO);
  const objetivos = secoes.filter(s => s.tipo === 'conteudo').length;
  if (objetivos > teto) return recusar({ motivo: 'objetivos-demais', objetivos, max: teto });

  // No escopo "por aula" quem distribui os exemplos entre as seções é o modelo
  // — a decisão é de domínio (em culinária uma receita pode servir a dois
  // objetivos). À máquina cabe conferir que a soma é a pedida. Um roteiro que
  // não declarou nada passa: a distribuição vem do escopo configurado.
  if (exemplosEsperados !== null && secoes.some(s => s.exemplos !== undefined)) {
    const soma = secoes.reduce((t, s) => t + (s.exemplos || 0), 0);
    if (soma !== exemplosEsperados) {
      return recusar({ motivo: 'exemplos-divergentes', exemplos: soma, esperado: exemplosEsperados });
    }
  }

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
 * Meta de palavras de cada seção: a seção de conteúdo recebe a meta do
 * objetivo; síntese e quadro sinótico recebem `PESO_*` da base de consolidação,
 * porque consolidam em vez de ensinar conteúdo novo.
 *
 * **Não reparte um total** — é o oposto do modelo anterior
 * (`distribuirMetaPalavras`), em que a aula tinha um bolo fixo e cada seção
 * recebia uma fatia. Repartir fazia a aula mais ambiciosa sair mais rasa em
 * cada ponto; aqui o total da aula é consequência de quantos objetivos ela tem.
 * @param {number} metaObjetivo - Meta de um objetivo, de {@link metaPorObjetivo}.
 * @param {Array<{titulo: string, tipo: (string|undefined)}>} secoes - Seções do roteiro.
 * @param {Object} [opcoes]
 * @param {?number} [opcoes.baseConsolidacao=null] - Capacidade de prosa de uma
 *   chamada **sem** reserva de artefato, à qual o peso da consolidação se
 *   aplica. Omitida, o peso cai sobre `metaObjetivo` — o que encurtava o
 *   sinótico e a síntese por causa de exemplos que elas não carregam.
 * @returns {number[]} Meta de cada seção, na mesma ordem.
 * @example
 * // 2 exemplos por objetivo: a meta do objetivo já vem descontada (900),
 * // a consolidação parte da capacidade cheia (1200).
 * metasPorSecao(900, [{ titulo: 'A' }, { titulo: 'Síntese' }], { baseConsolidacao: 1200 });
 * // => [900, 900]
 */
function metasPorSecao(metaObjetivo, secoes, { baseConsolidacao = null } = {}) {
  // A consolidação não carrega artefato de exemplo, então o desconto que a meta
  // do objetivo sofre por causa deles não deve alcançá-la: a base dela é a
  // capacidade da chamada sem reserva de artefato. Sem isso, pedir 2 exemplos
  // encurtava o sinótico e a síntese, que não têm exemplo nenhum.
  const base = Number(baseConsolidacao) > 0 ? Number(baseConsolidacao) : metaObjetivo;
  const meta = (s) => {
    const tipo = tipoDaSecao(s);
    if (tipo === 'sintese') return base * PESO_SINTESE;
    if (tipo === 'sinótico') return base * PESO_SINOTICO;
    return metaObjetivo;
  };
  return (secoes || []).map(s => Math.round(meta(s)));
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
 * seções ausentes ou curtas (abaixo de 80% da meta), exemplos declarados e não
 * entregues, síntese fora do final, bloco de código aberto e texto terminando no
 * meio de uma frase.
 *
 * A medida de "curta" usa {@link contarPalavrasSemExemplos}: o artefato não deve
 * puxar a seção para baixo, senão uma seção rica em exemplo é classificada como
 * pobre e devolvida ao modelo para ser reescrita com mais prosa.
 * @param {Object} entrada
 * @param {string} [entrada.texto] - Texto da aula (modo de passada única).
 * @param {?Array<{titulo: string, texto: string, meta: (number|undefined), truncada: (boolean|undefined), exemplos: (number|undefined)}>} [entrada.secoes=null] -
 *   Seções na ordem planejada; `null` no modo de passada única. `exemplos` é quantos
 *   artefatos aquela seção se comprometeu a entregar.
 * @param {boolean} [entrada.truncada=false] - A resposta terminou com `finish_reason=length`.
 * @returns {{estado: ('completa'|'curta'|'incompleta'), motivos: string[], ausentes: string[],
 *   curtas: string[], semExemplos: string[], codigoAberto: boolean, caudaAberta: boolean, palavras: number}}
 */
function verificarCompletude({ texto, secoes = null, truncada = false }) {
  const motivos = [];
  const ausentes = [];
  const curtas = [];
  const semExemplos = [];
  const textoFinal = secoes ? secoes.map(s => s.texto || '').join('\n\n') : String(texto || '');

  if (truncada) motivos.push('resposta cortada por limite de tokens (finish_reason=length)');
  if (secoes) {
    for (const s of secoes) {
      if (contarPalavras(s.texto) < 5) { ausentes.push(s.titulo); continue; }
      if (s.truncada) motivos.push(`seção "${s.titulo}" cortada por limite de tokens`);
      if (s.meta && contarPalavrasSemExemplos(s.texto) < Math.round(s.meta * FATOR_MINIMO)) curtas.push(s.titulo);
      // O compromisso é declarado ANTES de escrever, e conferido depois. Perguntar
      // ao modelo se ele cumpriu não serve: ele já declarou melhorias que não fez.
      //
      // Exemplo faltando rebaixa a seção a `curta`, NÃO a `incompleta`. Incompleta
      // é saída quebrada — truncada, seção ausente — e bloqueia as etapas
      // seguintes. Faltar exemplo é não ter alcançado a ambição declarada, que é
      // precisamente o que `curta` significa; e `curta` já dispara a passada de
      // expansão, que é onde o exemplo pode ser acrescentado.
      const pedidos = Math.max(0, Math.round(Number(s.exemplos) || 0));
      if (pedidos > 0 && contarExemplos(s.texto) < pedidos) semExemplos.push(s.titulo);
    }
    if (ausentes.length) motivos.push(`seções ausentes: ${ausentes.join(', ')}`);
    // Pelo TIPO, não pelo título: `parseRoteiroAula` já garantiu que a última
    // seção é a síntese usando `tipoDaSecao`, que aceita o `tipo` declarado pelo
    // modelo qualquer que seja o nome. Conferir aqui pelo título fazia as duas
    // verificações discordarem — uma aula inteira era reprovada porque o modelo
    // chamou o fecho de "Reflexão sobre Aplicação no Cotidiano".
    const ultima = secoes[secoes.length - 1];
    if (ultima && tipoDaSecao(ultima) !== 'sintese') motivos.push('a síntese não está no final da aula');
  }
  const codigoAberto = blocoDeCodigoAberto(textoFinal);
  if (codigoAberto) motivos.push('bloco de código aberto no final');
  const cauda = caudaAberta(textoFinal);
  if (cauda) motivos.push('o texto termina no meio de uma frase ou lista');

  const incompleta = motivos.length > 0;
  return {
    estado: incompleta ? 'incompleta' : (curtas.length || semExemplos.length ? 'curta' : 'completa'),
    motivos, ausentes, curtas, semExemplos,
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
  tipoDaSecao, limparFechamentosForaDeEscopo, FATOR_MINIMO, faixaDaMeta, criarAvisoDeMetaDesalinhada, FRACAO_CURTAS_PARA_ALERTA,
  orcamentoDeSaida, palavrasQueCabem, cabeNoTeto,
  PALAVRAS_MAX_POR_OBJETIVO, PALAVRAS_ENTREGUES_POR_CHAMADA, PALAVRAS_POR_ARTEFATO_ENTREGUE,
  prosaEntreguePorChamada, META_PALAVRAS_MIN, FATORES_NIVEL,
  MAX_OBJETIVOS_PADRAO, MAX_SECOES_ABSOLUTO,
  contarPalavrasSemExemplos, contarExemplos, semBlocosDeExemplo,
  normalizarExemplos, exemplosPorSecao,
  PALAVRAS_POR_EXEMPLO, EXEMPLOS_QTD_PADRAO, EXEMPLOS_QTD_MAX, EXEMPLOS_ESCOPO_PADRAO,
  PESO_SINTESE, PESO_SINOTICO,
  TOKENS_POR_PALAVRA, MARGEM_ORCAMENTO, TETO_SAIDA_PADRAO
};
