'use strict';

/**
 * @module tests/unit/calibracao-por-unidade
 *
 * A calibração compara o mesmo tipo de coisa. O fator de uma etapa dividida em
 * unidades (aula) é aprendido no fim da unidade — custo real da aula ÷ estimativa
 * da aula — e não mais por chamada ao modelo.
 *
 * Por que isto existe: o fator aprendido por chamada vinha sendo aplicado à
 * estimativa da aula inteira, que soma várias chamadas. Num projeto real ele
 * ficou preso no piso 0,5, cortando a estimativa por aula pela metade, e o
 * gatilho de custo do disjuntor (2× a estimativa) passou a disparar em toda
 * aula: os dois disparos registrados deram 2,02× e 2,08× — que com fator 1
 * seriam 1,01× e 1,04×.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarGovernanca } = require('../../orcamento');

const PARAMS = { model: 'gpt-4o', messages: [{ role: 'user', content: 'x'.repeat(4000) }], max_tokens: 2000 };

let dir;
let eventos;

/** Governança nova, com o `scr/` numa pasta temporária desta suíte. */
function novo(env = {}) {
  eventos = [];
  return criarGovernanca({
    courseScrDir: (sess) => (sess.config?.nome ? path.join(dir, 'scr') : null),
    emitir: (e) => eventos.push(e),
    logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
    env: { USO_DIARIO_FILE: path.join(dir, 'uso-diario.json'), ...env },
    agora: () => new Date(2026, 11, 9, 12, 0, 0),
    arquivoDiarioPadrao: path.join(dir, 'uso-diario-padrao.json')
  });
}
const sessao = () => ({ config: { nome: 'Curso Teste' }, custoProjetoUsd: 0 });

/** Uma chamada ao modelo com custo real `custoUsd`, acertada como o servidor faz. */
function chamar(G, sess, custoUsd, etapa = 'conteudo') {
  const reserva = G.antes(sess, etapa, PARAMS);
  sess.custoProjetoUsd += custoUsd;
  G.depois(sess, etapa, reserva, { modelo: 'gpt-4o', custoUsd, usage: { prompt_tokens: 1000, completion_tokens: 1000 } });
}

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calib-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('escopo da calibração', () => {
  test('a aula calibra pelo custo da aula inteira, não por chamada', async () => {
    const G = novo();
    const sess = sessao();
    // Estimativa da aula: US$ 0,02. Custo real: três chamadas de US$ 0,01 = 0,03.
    await G.emUnidade(sess, { numero: 1, estimativaBaseUsd: 0.02 }, async () => {
      chamar(G, sess, 0.01); chamar(G, sess, 0.01); chamar(G, sess, 0.01);
    });
    const c = G.estado(sess).calibracao.conteudo;
    expect(c.escopo).toBe('unidade');
    expect(c.n).toBe(1); // uma aula, não três chamadas
    // EMA a partir do neutro: 1 × 0,7 + (0,03/0,02) × 0,3 = 1,15
    expect(c.fator).toBeCloseTo(1.15, 4);
  });

  test('etapa sem unidades continua calibrando por chamada', () => {
    const G = novo();
    const sess = sessao();
    chamar(G, sess, 0.02, 'metodologia');
    expect(G.estado(sess).calibracao.metodologia.escopo).toBe('chamada');
  });

  test('o fator antigo, aprendido por chamada, é descartado na primeira aula', async () => {
    const G = novo();
    const sess = sessao();
    chamar(G, sess, 0.001); // fator por chamada despenca
    const antes = G.estado(sess).calibracao.conteudo;
    expect(antes.escopo).toBe('chamada');
    expect(antes.fator).toBeLessThan(1);

    await G.emUnidade(sess, { numero: 1, estimativaBaseUsd: 0.02 }, async () => chamar(G, sess, 0.02));
    const depois = G.estado(sess).calibracao.conteudo;
    expect(depois.escopo).toBe('unidade');
    expect(depois.n).toBe(1);          // recomeça a contagem
    expect(depois.fator).toBeCloseTo(1, 4); // 1×0,7 + 1×0,3, sem herdar o fator antigo
  });

  test('aula interrompida não calibra: o custo é parcial', async () => {
    const G = novo();
    const sess = sessao();
    await expect(G.emUnidade(sess, { numero: 1, estimativaBaseUsd: 0.02 }, async () => {
      chamar(G, sess, 0.004);
      throw new Error('cliente desconectou');
    })).rejects.toThrow('cliente desconectou');
    expect(G.estado(sess).calibracao.conteudo).toBeUndefined();
  });
});

describe('o disjuntor deixa de disparar por aritmética própria', () => {
  // Reprodução do projeto real: fator 0,5 gravado por chamada e uma aula que
  // custa ~1,04× a estimativa crua. Antes, a estimativa virava metade e o custo
  // real aparecia como 2,08× — acima do gatilho de 2×.
  test('aula que custa ~1× a estimativa crua não dispara, mesmo com fator antigo de 0,5', async () => {
    const G = novo();
    const sess = sessao();
    for (let i = 0; i < 12; i++) chamar(G, sess, 0.0005); // empurra o fator por chamada ao piso
    expect(G.estado(sess).calibracao.conteudo.fator).toBe(0.5);

    let erro = null;
    await G.emUnidade(sess, { numero: 2, estimativaBaseUsd: 0.0186 }, async () => {
      chamar(G, sess, 0.0193);
      try { G.antes(sess, 'conteudo', PARAMS); } catch (e) { erro = e; }
    });
    expect(erro).toBeNull();
    expect(eventos.filter(e => e.type === 'disjuntor')).toHaveLength(0);
  });

  test('custo realmente anormal continua disparando', async () => {
    const G = novo();
    const sess = sessao();
    let erro = null;
    await G.emUnidade(sess, { numero: 2, estimativaBaseUsd: 0.02 }, async () => {
      chamar(G, sess, 0.09); // 4,5× a estimativa
      try { G.antes(sess, 'conteudo', PARAMS); } catch (e) { erro = e; }
    });
    expect(erro?.code).toBe('DISJUNTOR_DISPARADO');
    expect(erro.message).toMatch(/aula 2/);
  });
});

describe('disparo pendente não se passa por disparo novo', () => {
  test('a etapa barrada diz que o disparo é anterior e não repete o rótulo como se fosse de agora', () => {
    const G = novo();
    const sess = sessao();
    G.disparar(sess, 'custo', { unidade: 'aula 2', valores: { custoUsd: 0.0193, estimativaUsd: 0.0093, fator: 2 } });
    const novoDisparo = eventos.at(-1);
    expect(novoDisparo.pendente).toBeUndefined();

    eventos.length = 0;
    let erro;
    try { G.antes(sess, 'conteudo', PARAMS); } catch (e) { erro = e; }
    expect(erro.code).toBe('DISJUNTOR_DISPARADO');
    expect(erro.message).toMatch(/disparo ANTERIOR/);
    expect(erro.message).toMatch(/Esta etapa não começou/);
    expect(eventos.at(-1)).toMatchObject({ type: 'disjuntor', pendente: true, unidade: 'aula 2' });
  });
});
