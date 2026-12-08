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

const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
const SKILLS = fs.readFileSync(path.join(__dirname, '..', '..', 'skills.js'), 'utf-8');

describe('o teto efetivo é limitado por construção', () => {
  test('metaMaxPorObjetivo aplica Math.min com o que cabe, e avisa', () => {
    const inicio = FONTE.indexOf('function metaMaxPorObjetivo()');
    expect(inicio).toBeGreaterThan(-1);
    const corpo = FONTE.slice(inicio, FONTE.indexOf('\n}', inicio));

    expect(corpo).toContain('palavrasQueCabem');
    expect(corpo).toContain('logger.warn');
    // O aviso nomeia o valor pedido e o aplicado — limitar em silêncio faria
    // o usuário configurar e não entender por que nada mudou.
    expect(corpo).toMatch(/\$\{pedido\}/);
    expect(corpo).toMatch(/\$\{cabe\}/);
  });

  test('nenhum valor de ambiente produz pedido acima do teto', () => {
    // Propriedade: para qualquer PALAVRAS_MAX_POR_OBJETIVO, o efetivo cabe.
    const efetivo = (pedido) => Math.min(pedido, conteudoSecoes.palavrasQueCabem());
    for (const pedido of [800, 6000, 7111, 7112, 20000, 999999]) {
      expect(conteudoSecoes.orcamentoDeSaida(efetivo(pedido)))
        .toBeLessThanOrEqual(conteudoSecoes.TETO_SAIDA_PADRAO);
    }
  });

  test('os três tetos vêm do ambiente, com os valores atuais como padrão', () => {
    expect(FONTE).toContain("Number(process.env.MAX_TOKENS_AULA) || conteudoSecoes.TETO_SAIDA_PADRAO");
    expect(FONTE).toContain("Number(process.env.PALAVRAS_MAX_POR_OBJETIVO) || conteudoSecoes.PALAVRAS_MAX_POR_OBJETIVO");
    expect(FONTE).toContain("Number(process.env.META_PALAVRAS_MIN) || conteudoSecoes.META_PALAVRAS_MIN");
  });
});

describe('o orçamento de cada chamada deriva da meta', () => {
  test('a geração de seção não usa mais teto fixo', () => {
    expect(FONTE).not.toContain('const SECAO_MAX_TOKENS');
    expect(FONTE).toContain('conteudoSecoes.orcamentoDeSaida(s.meta, ORCAMENTO)');
  });

  test('a expansão de seção curta usa o mesmo orçamento da seção', () => {
    const inicio = FONTE.indexOf('conteudo.expandir-secao');
    const trecho = FONTE.slice(Math.max(0, inicio - 700), inicio);
    expect(trecho).toContain('conteudoSecoes.orcamentoDeSaida(s.meta, ORCAMENTO)');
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

describe('os prompts declaram limite, não aproximação', () => {
  test('a seção recebe "NO MÁXIMO", não "cerca de"', () => {
    expect(SKILLS).toContain('NO MÁXIMO ${metaPalavras} palavras');
    expect(SKILLS).not.toContain('Meta: cerca de ${metaPalavras} palavras');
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
