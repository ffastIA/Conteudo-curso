'use strict';

/**
 * @module orcamento-no-servidor.test
 * Lado do servidor da change `orcamento-de-saida-derivado-da-meta`: o teto
 * efetivo de palavras por aula e a escapatória condicional da Etapa 6.
 *
 * O que estes testes protegem é a diferença entre garantia **assertada** e
 * garantia **estrutural**: uma asserção detecta a violação depois que alguém a
 * comete; o `Math.min` do `metaMaxPorAula()` torna a violação impossível,
 * qualquer que seja o conteúdo do `.env`.
 */

jest.mock('openai');

const fs = require('fs');
const path = require('path');
const conteudoSecoes = require('../../conteudo-secoes');
// A cadeia de orçamento da Etapa 5 é importável sem levantar o Express — é por
// isso que ela saiu do `server.js`.
const orcamentoEtapa5 = require('../../orcamento-etapa5');

const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
const ORCAMENTO_FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'orcamento-etapa5.js'), 'utf-8');
const SKILLS = fs.readFileSync(path.join(__dirname, '..', '..', 'skills.js'), 'utf-8');

describe('o teto efetivo é limitado por construção', () => {
  const ENV = ['PALAVRAS_MAX_POR_OBJETIVO', 'PALAVRAS_POR_EXEMPLO', 'META_PALAVRAS_MIN'];
  let salvo;
  beforeEach(() => { salvo = Object.fromEntries(ENV.map(k => [k, process.env[k]])); });
  afterEach(() => {
    for (const k of ENV) {
      if (salvo[k] === undefined) delete process.env[k]; else process.env[k] = salvo[k];
    }
    orcamentoEtapa5.definirAviso(() => {});
  });

  test('metaMaxPorObjetivo limita pelo que cabe, e avisa nomeando os dois valores', () => {
    const avisos = [];
    orcamentoEtapa5.definirAviso(m => avisos.push(m));

    process.env.PALAVRAS_MAX_POR_OBJETIVO = '999999';
    const cabe = orcamentoEtapa5.palavrasParaProsa(0);
    expect(orcamentoEtapa5.metaMaxPorObjetivo(0)).toBe(cabe);

    // Limitar em silêncio faria o usuário configurar e não entender por que
    // nada mudou: o aviso nomeia o valor pedido e o aplicado.
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain('999999');
    expect(avisos[0]).toContain(String(cabe));

    // E não avisa quando não limita.
    avisos.length = 0;
    process.env.PALAVRAS_MAX_POR_OBJETIVO = '800';
    expect(orcamentoEtapa5.metaMaxPorObjetivo(0)).toBe(800);
    expect(avisos).toEqual([]);
  });

  // A INVARIANTE, executada na função real. A versão anterior deste teste
  // reimplementava `metaMaxPorObjetivo` como uma lambda dentro deste arquivo,
  // sem a reserva de exemplos e sem o piso — passaria intacta se a função
  // fosse apagada do produto.
  test('nenhuma combinação de ambiente produz pedido acima do teto', () => {
    const niveis = ['basico', 'intermediario', 'avancado'];
    for (const teto of [800, 6000, 20000, 999999]) {
      for (const porExemplo of [400, 2000, 2500, 5000]) {
        for (const n of [0, 1, 2, 3]) {
          process.env.PALAVRAS_MAX_POR_OBJETIVO = String(teto);
          process.env.PALAVRAS_POR_EXEMPLO = String(porExemplo);

          for (const nivel of niveis) {
            // A função REAL, não uma reimplementação: é ela que aplica o teto,
            // o piso limitado pelo físico e o fator de nível.
            const meta = orcamentoEtapa5.metaDeProsa({ nivel, exemplos: n });

            // A asserção é sobre as PALAVRAS PEDIDAS, não sobre o `max_tokens`
            // devolvido por `orcamentoDeSaida()`. Esta distinção é o teste: a
            // função faz `Math.min(teto, ...)`, então "o max_tokens cabe no
            // teto" é verdade por construção e não pode falhar — asserir isso
            // seria vacuidade. O que pode falhar, e é o dano real, é pedir ao
            // modelo mais texto do que cabe no orçamento: aí a resposta trunca.
            const palavrasPedidas = meta + n * orcamentoEtapa5.palavrasPorExemploEfetivo(n);
            const palavrasQueCabem = conteudoSecoes.palavrasQueCabem(
              orcamentoEtapa5.ORCAMENTO.teto, orcamentoEtapa5.ORCAMENTO);

            // Comparação de objeto para que a falha nomeie a combinação exata.
            const combinacao = { teto, porExemplo, exemplos: n, nivel };
            expect({ ...combinacao, cabe: palavrasPedidas <= palavrasQueCabem })
              .toEqual({ ...combinacao, cabe: true });
          }
        }
      }
    }
  });

  // O caso nomeado que quebrava antes do piso ser limitado: a reserva dos
  // artefatos consome quase todo o orçamento, e o piso editorial de 800
  // palavras de prosa não cabe mais junto.
  test('com PALAVRAS_POR_EXEMPLO alto e 3 exemplos, o piso cede ao limite físico', () => {
    const avisos = [];
    orcamentoEtapa5.definirAviso(m => avisos.push(m));
    process.env.PALAVRAS_POR_EXEMPLO = '2500';

    const piso = conteudoSecoes.META_PALAVRAS_MIN;
    expect(orcamentoEtapa5.palavrasParaProsa(3)).toBeLessThan(piso);

    // A fatia de cada artefato também cede: 3 × 2.500 = 7.500 não caberia nem
    // com a prosa em zero, então ela é limitada ao que cabe dividido por 3.
    const porArtefato = orcamentoEtapa5.palavrasPorExemploEfetivo(3);
    expect(porArtefato).toBeLessThan(2500);

    const meta = orcamentoEtapa5.metaDeProsa({ nivel: 'intermediario', exemplos: 3 });
    expect(meta).toBeLessThan(piso);
    expect(meta + 3 * porArtefato).toBeLessThanOrEqual(
      conteudoSecoes.palavrasQueCabem(orcamentoEtapa5.ORCAMENTO.teto, orcamentoEtapa5.ORCAMENTO));
    // E as duas reduções são avisadas, não silenciosas.
    expect(avisos.some(m => m.includes('META_PALAVRAS_MIN'))).toBe(true);
    expect(avisos.some(m => m.includes('PALAVRAS_POR_EXEMPLO'))).toBe(true);
  });

  // Achado em review: o aviso de clamp saía em toda chamada, e uma só
  // `metaDeProsa()` chama `palavrasPorExemploEfetivo` três vezes — mais uma por
  // seção na geração. Eram ~11 linhas idênticas por aula.
  test('o mesmo aviso de limitação não repete', () => {
    const avisos = [];
    orcamentoEtapa5.definirAviso(m => avisos.push(m));
    process.env.PALAVRAS_POR_EXEMPLO = '2500';

    orcamentoEtapa5.metaDeProsa({ nivel: 'intermediario', exemplos: 3 });
    for (let i = 0; i < 5; i++) orcamentoEtapa5.palavrasPorExemploEfetivo(3);

    const doExemplo = avisos.filter(m => m.includes('PALAVRAS_POR_EXEMPLO=2500'));
    expect(doExemplo).toHaveLength(1);

    // E o dedup é por mensagem, não um "avisa uma vez e cala para sempre": outra
    // combinação ainda avisa.
    process.env.PALAVRAS_POR_EXEMPLO = '3000';
    orcamentoEtapa5.palavrasPorExemploEfetivo(3);
    expect(avisos.filter(m => m.includes('PALAVRAS_POR_EXEMPLO=3000'))).toHaveLength(1);
  });

  test('metaMaxPorObjetivo nunca devolve valor negativo', () => {
    process.env.PALAVRAS_POR_EXEMPLO = '99999';
    for (const n of [0, 1, 2, 3]) {
      expect(orcamentoEtapa5.metaMaxPorObjetivo(n)).toBeGreaterThanOrEqual(0);
      expect(orcamentoEtapa5.palavrasParaProsa(n)).toBeGreaterThanOrEqual(0);
    }
  });

  test('os três tetos vêm do ambiente, com os valores atuais como padrão', () => {
    expect(ORCAMENTO_FONTE).toContain("Number(process.env.MAX_TOKENS_AULA) || conteudoSecoes.TETO_SAIDA_PADRAO");
    expect(ORCAMENTO_FONTE).toContain("Number(process.env.PALAVRAS_MAX_POR_OBJETIVO) || conteudoSecoes.PALAVRAS_MAX_POR_OBJETIVO");
    expect(ORCAMENTO_FONTE).toContain("Number(process.env.META_PALAVRAS_MIN) || conteudoSecoes.META_PALAVRAS_MIN");
  });
});

describe('o orçamento de cada chamada deriva da meta', () => {
  test('a geração de seção não usa mais teto fixo', () => {
    expect(FONTE).not.toContain('const SECAO_MAX_TOKENS');
    expect(FONTE).toContain('const maxTokensSecao = orcamentoDaSecao(s);');
  });

  // A versão anterior deste teste exigia que a expansão usasse
  // `orcamentoDeSaida(s.meta, ORCAMENTO)` — e era justamente esse o defeito:
  // igualava a expansão à meta, não ao orçamento da seção, que inclui os
  // artefatos de exemplo. Agora os dois pontos chamam a mesma função.
  test('a expansão de seção usa o mesmo orçamento da geração', () => {
    const inicio = FONTE.indexOf('conteudo.expandir-secao');
    const trecho = FONTE.slice(Math.max(0, inicio - 900), inicio);
    expect(trecho).toContain('max_tokens: orcamentoDaSecao(s)');
    expect(trecho).not.toContain('orcamentoDeSaida(s.meta, ORCAMENTO)');
  });

  // A garantia real, na função e não na string: o teto da seção precisa cobrir
  // a prosa MAIS os artefatos. Sem isso o corte cai no artefato, que vem por
  // último, e a expansão inteira é descartada por `finish_reason: 'length'`.
  test('orcamentoDaSecao reserva espaço para os artefatos de exemplo', () => {
    const semExemplos = orcamentoEtapa5.orcamentoDaSecao({ meta: 800, exemplos: 0 });
    const comExemplos = orcamentoEtapa5.orcamentoDaSecao({ meta: 800, exemplos: 2 });
    expect(comExemplos).toBeGreaterThan(semExemplos);
    expect(semExemplos).toBe(
      conteudoSecoes.orcamentoDeSaida(800, orcamentoEtapa5.ORCAMENTO));
    expect(comExemplos).toBe(conteudoSecoes.orcamentoDeSaida(
      800 + 2 * orcamentoEtapa5.palavrasPorExemploEfetivo(2), orcamentoEtapa5.ORCAMENTO));

    // E continua cabendo no teto do modelo, que é o ponto de toda a cadeia.
    expect(comExemplos).toBeLessThanOrEqual(orcamentoEtapa5.ORCAMENTO.teto);
  });

  // Seção sem meta declarada não pode virar `NaN` no `max_tokens`: a chamada
  // seria rejeitada pela API em vez de gerar a seção.
  test('orcamentoDaSecao tolera seção sem meta e sem exemplos', () => {
    expect(orcamentoEtapa5.orcamentoDaSecao({})).toBe(
      conteudoSecoes.orcamentoDeSaida(0, orcamentoEtapa5.ORCAMENTO));
    expect(Number.isFinite(orcamentoEtapa5.orcamentoDaSecao(undefined))).toBe(true);
  });

  test('a passada única deriva da meta por objetivo quando a recebe', () => {
    const inicio = FONTE.indexOf('async function gerarAulaPassadaUnica(');
    const corpo = FONTE.slice(inicio, FONTE.indexOf('} catch (err) {', inicio));
    expect(corpo).toContain('conteudoSecoes.orcamentoDeSaida(metaPalavrasObjetivo, ORCAMENTO)');
  });
});

describe('a Etapa 6 decide a escapatória antes de montar o prompt', () => {
  test('o servidor calcula se a aula inteira caberia', () => {
    const inicio = FONTE.indexOf('skills.aplicarMelhoriasSkill({');
    const chamada = FONTE.slice(inicio, FONTE.indexOf('});', inicio));
    expect(chamada).toContain('permiteReescritaIntegral');
    expect(chamada).toContain('conteudoSecoes.cabeNoTeto');
    // A conta considera que a reescrita cresce — melhoria quase sempre acrescenta.
    expect(chamada).toContain('FATOR_EXPANSAO_REESCRITA');
  });

  test('o prompt oferece ou proíbe a reescrita integral conforme o sinalizador', () => {
    const permitido = require('../../skills').aplicarMelhoriasSkill({
      config: {}, aulaIndex: 0, aulaTitulo: 'A', aulaObjetivos: 'o',
      conteudoAtual: 'texto', observacoesRevisor: 'obs', melhorias: [],
      permiteReescritaIntegral: true
    }).user;
    const proibido = require('../../skills').aplicarMelhoriasSkill({
      config: {}, aulaIndex: 0, aulaTitulo: 'A', aulaObjetivos: 'o',
      conteudoAtual: 'texto', observacoesRevisor: 'obs', melhorias: [],
      permiteReescritaIntegral: false
    }).user;

    expect(permitido).toContain('Só reescreva a aula INTEIRA');
    expect(proibido).toContain('NÃO reescreva a aula inteira em hipótese alguma');
    expect(proibido).not.toContain('Só reescreva a aula INTEIRA');
  });

  test('o padrão da skill preserva o comportamento anterior', () => {
    expect(SKILLS).toContain('permiteReescritaIntegral = true');
  });
});

describe('os prompts declaram faixa, não aproximação', () => {
  // Era "NO MÁXIMO ${metaPalavras} palavras" até a change
  // meta-de-palavras-alcancavel: o teto sozinho era pedido e o piso era cobrado
  // pela verificação de completude, que reprovava o modelo por obedecer.
  test('a seção recebe piso e teto, não "cerca de" nem só teto', () => {
    // Recorte: `planoAulaSkill` (Etapa 4) segue declarando só o teto, de
    // propósito — não há verificação de 80% sobre o plano de aula.
    const secao = SKILLS.slice(SKILLS.indexOf('const secaoConteudoSkill'), SKILLS.indexOf('const expandirSecaoSkill'));
    expect(secao).toContain('ENTRE ${faixaDaMeta(metaPalavras).piso} E ${metaPalavras} palavras');
    expect(secao).not.toContain('Meta: cerca de ${metaPalavras} palavras');
    expect(secao).not.toContain('NO MÁXIMO ${metaPalavras} palavras');
  });

  test('o plano de aula passou a declarar tamanho', () => {
    // Antes não havia nenhum: o prompt listava o que incluir e nunca dizia
    // quanto, então não havia do que derivar o orçamento.
    expect(FONTE).toContain('PLANO_AULA_META_PALAVRAS');
    expect(SKILLS).toMatch(/planoAulaSkill[\s\S]{0,400}metaPalavras/);
  });

  test('o teto do plano de aula continua comportando a meta declarada, com folga', () => {
    // A medição da linha de base (docs/baseline/capcut/geracao_log.json) mostrou
    // planos de 879, 902 e 1002 tokens contra um teto de 8.000. Derivar daria
    // ~2.700 — apertar 3x com base em três amostras trocaria um problema que não
    // existe por um risco não medido. O teto segue generoso, e esta asserção
    // garante que a invariante "orçamento >= pedido" continua valendo.
    const meta = Number((FONTE.match(/PLANO_AULA_META_PALAVRAS\s*=[^|]*\|\|\s*(\d+)/) || [])[1]);
    expect(meta).toBeGreaterThan(0);
    const tetoPlano = Number((FONTE.match(/PLANO_AULA_MAX_TOKENS\s*=[^|]*\|\|\s*(\d+)/) || [])[1]);
    expect(conteudoSecoes.orcamentoDeSaida(meta)).toBeLessThanOrEqual(tetoPlano);
  });
});
