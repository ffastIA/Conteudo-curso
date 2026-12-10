'use strict';

/**
 * @module tests/integration/estimativa-etapas-2-e-2-5
 * @description Estimativa de custo das Etapas 2 (pesquisa do curso) e 2.5
 * (curadoria de temas), que antes desta change recebiam HTTP 400 em
 * `GET /api/estimativa`. O que está sob teste é a **contagem de unidades**: as
 * duas gastam por consulta, e a rota antes só sabia contar aulas e módulos.
 */
jest.mock('openai');
jest.mock('mammoth');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');
const custo = require('../../custo');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-estimativa-2');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso Estimativa',
  publico: 'Desenvolvedores júnior',
  carga: '3',
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};
const ENV = ['CUSTO_PERFIL'];
const ENV_ORIGINAL = Object.fromEntries(ENV.map(k => [k, process.env[k]]));

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => {
  jest.restoreAllMocks();
  fs.rmSync(PASTA, { recursive: true, force: true });
});

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
});
afterEach(() => {
  for (const k of ENV) {
    if (ENV_ORIGINAL[k] === undefined) delete process.env[k]; else process.env[k] = ENV_ORIGINAL[k];
  }
});

async function sessao() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  return ag;
}
const estimar = (ag, etapa) => ag.get(`/api/estimativa?etapa=${etapa}`);

/**
 * Grava `scr/projeto.json` com 3 aulas. Sem isto a pasta não tem aula nenhuma e os
 * testes de "não conta aulas" ficariam vazios: zero por acerto, não por regra.
 */
function gravarAulas() {
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'projeto.json'), JSON.stringify({
    aulas: [
      { titulo: 'Variáveis', modulo: 'Fundamentos', objetivos: 'declarar' },
      { titulo: 'Funções', modulo: 'Fundamentos', objetivos: 'criar' },
      { titulo: 'Objetos', modulo: 'Avançado', objetivos: 'usar' }
    ]
  }), 'utf-8');
}

/** Grava `scr/pesquisa.json` com N consultas que renderam achado. */
function gravarPesquisaCom(n) {
  fs.mkdirSync(SCR, { recursive: true });
  const achados = Array.from({ length: n }, (_, i) => ({
    consultaId: `c${i + 1}`, titulo: `Consulta ${i + 1}`, texto: 'achado', fontes: []
  }));
  fs.writeFileSync(path.join(SCR, 'pesquisa.json'),
    JSON.stringify({ status: 'ok', consultas: achados.map(a => ({ id: a.consultaId })), fontes: [], achados }), 'utf-8');
  fs.writeFileSync(path.join(SCR, 'pesquisa.txt'), 'Pesquisa do curso.', 'utf-8');
}

// ── Etapa 2 ────────────────────────────────────────────────────────────────
describe('Etapa 2 — pesquisa do curso', () => {
  test('a unidade é a consulta, não a aula', async () => {
    const ag = await sessao();
    gravarAulas();
    const { body, status } = await estimar(ag, 'pesquisa-curso');
    expect(status).toBe(200);
    expect(body.unidade).toBe('consulta');
    // A pasta tem 3 aulas em disco: se a unidade fosse a aula, o número seria 3.
    expect((await estimar(ag, 'conteudo')).body.unidades).toBe(3);
    expect(body.unidades).not.toBe(3);
  });

  test('soma dois perfis: a leitura dos temas e as consultas', async () => {
    const ag = await sessao();
    const { body } = await estimar(ag, 'pesquisa-curso');
    expect(body.composta).toBe(true);
    expect(body.partes.map(p => p.etapa).sort()).toEqual(['pesquisa-curso', 'temas-objetivos']);
    // Uma faixa só para o total, e não uma faixa por parte.
    expect(body.custoUsd.minimo).toBeLessThan(body.custoUsd.esperado);
    expect(body.custoUsd.maximo).toBeGreaterThan(body.custoUsd.esperado);
    const soma = body.partes.reduce((t, p) => t + p.tokens, 0);
    expect(body.tokens.total).toBe(soma);
  });

  test('a chamada dos temas é uma só, qualquer que seja o número de consultas', async () => {
    process.env.CUSTO_PERFIL = 'premium';
    const ag = await sessao();
    const { body } = await estimar(ag, 'pesquisa-curso');
    expect(body.partes.find(p => p.etapa === 'temas-objetivos').unidades).toBe(1);
  });

  // O teto por perfil é requisito de cost-profiles e já existia; o que esta
  // change acrescenta é a estimativa respeitá-lo.
  test('o perfil Econômico limita a conta a 2 consultas', async () => {
    process.env.CUSTO_PERFIL = 'economico';
    const ag = await sessao();
    const { body } = await estimar(ag, 'pesquisa-curso');
    expect(body.partes.find(p => p.etapa === 'pesquisa-curso').unidades).toBe(2);
  });

  test('Econômico estima menos que Padrão, que estima menos que Premium', async () => {
    const consultasDe = async (perfil) => {
      process.env.CUSTO_PERFIL = perfil;
      const { body } = await estimar(await sessao(), 'pesquisa-curso');
      return body.partes.find(p => p.etapa === 'pesquisa-curso').unidades;
    };
    const eco = await consultasDe('economico');
    const padrao = await consultasDe('padrao');
    const premium = await consultasDe('premium');
    expect(eco).toBeLessThan(padrao);
    expect(padrao).toBeLessThanOrEqual(premium);
  });

  test('BNCC ativa soma uma consulta ao teto do perfil', async () => {
    process.env.CUSTO_PERFIL = 'economico';
    const ag = await sessao();
    const semBncc = (await estimar(ag, 'pesquisa-curso')).body;
    await ag.post('/api/bncc/selecionar').send({ publico: 'adulto', nivel: 'competencias', itens: ['x'] });
    const comBncc = (await estimar(ag, 'pesquisa-curso')).body;
    const n = (b) => b.partes.find(p => p.etapa === 'pesquisa-curso').unidades;
    expect(n(comBncc)).toBe(n(semBncc) + 1);
  });
});

// ── Etapa 2.5 ──────────────────────────────────────────────────────────────
describe('Etapa 2.5 — curadoria de temas', () => {
  test('uma extração por consulta com achado, mais uma consolidação', async () => {
    const ag = await sessao();
    gravarPesquisaCom(4);
    const { body, status } = await estimar(ag, 'curadoria');
    expect(status).toBe(200);
    const parte = (e) => body.partes.find(p => p.etapa === e);
    expect(parte('curadoria-extracao').unidades).toBe(4);
    expect(parte('curadoria-consolidacao').unidades).toBe(1);
  });

  test('a conta acompanha o número de achados', async () => {
    const ag = await sessao();
    gravarPesquisaCom(7);
    const { body } = await estimar(ag, 'curadoria');
    expect(body.partes.find(p => p.etapa === 'curadoria-extracao').unidades).toBe(7);
  });

  // O ramo `else` de antes contava aulas: um projeto de 3 aulas sem pesquisa
  // receberia "3 unidades" — número plausível sobre a unidade errada. O projeto
  // PRECISA ter aulas em disco, senão zero sairia por falta de aula e o teste
  // passaria mesmo se a rota voltasse a contá-las.
  test('sem pesquisa gravada a conta é zero, e não o número de aulas', async () => {
    const ag = await sessao();
    gravarAulas();
    // A âncora: outra etapa, na mesma pasta, enxerga as 3 aulas.
    expect((await estimar(ag, 'conteudo')).body.unidades).toBe(3);
    const { body, status } = await estimar(ag, 'curadoria');
    expect(status).toBe(200);
    expect(body.partes.find(p => p.etapa === 'curadoria-extracao').unidades).toBe(0);
    expect(body.tokens.total).toBe(0);
    expect(body.custoUsd.esperado).toBe(0);
  });

  test('sem pesquisa não há o que consolidar', async () => {
    const ag = await sessao();
    gravarAulas();
    const { body } = await estimar(ag, 'curadoria');
    expect(body.partes.find(p => p.etapa === 'curadoria-consolidacao').unidades).toBe(0);
  });

  // Mesma armadilha do outro lado: 4 achados e 3 aulas são números diferentes,
  // então contar aulas aqui não passaria despercebido.
  test('com pesquisa, a conta segue os achados e ignora as aulas', async () => {
    const ag = await sessao();
    gravarAulas();
    gravarPesquisaCom(4);
    const { body } = await estimar(ag, 'curadoria');
    expect(body.partes.find(p => p.etapa === 'curadoria-extracao').unidades).toBe(4);
    expect((await estimar(ag, 'conteudo')).body.unidades).toBe(3);
  });
});

// ── Recusa ─────────────────────────────────────────────────────────────────
describe('etapa sem estimativa', () => {
  test('400 que lista as etapas aceitas', async () => {
    const ag = await sessao();
    const { status, body } = await estimar(ag, 'exportacao');
    expect(status).toBe(400);
    expect(body.etapasAceitas).toEqual(expect.arrayContaining(['pesquisa-curso', 'curadoria']));
    for (const e of body.etapasAceitas) expect(body.error).toContain(e);
  });

  test('toda etapa listada como aceita responde 200 de verdade', async () => {
    const ag = await sessao();
    const { body } = await estimar(ag, 'nao-existe');
    for (const etapa of body.etapasAceitas) {
      const r = await estimar(ag, etapa);
      expect([etapa, r.status]).toEqual([etapa, 200]);
    }
  });

  test('etapa vazia também é recusada com a lista', async () => {
    const ag = await sessao();
    const { status, body } = await ag.get('/api/estimativa');
    expect(status).toBe(400);
    expect(body.etapasAceitas.length).toBeGreaterThan(0);
  });
});

// ── Saldo ──────────────────────────────────────────────────────────────────
describe('aviso de saldo', () => {
  test('as duas etapas trazem saldo e excedeSaldo', async () => {
    const ag = await sessao();
    gravarPesquisaCom(4);
    for (const etapa of ['pesquisa-curso', 'curadoria']) {
      const { body } = await estimar(ag, etapa);
      expect(body).toHaveProperty('saldo');
      expect(body).toHaveProperty('excedeSaldo');
      expect(body).toHaveProperty('perfil');
    }
  });
});

// ── Perfis ─────────────────────────────────────────────────────────────────
describe('perfis de consumo das duas etapas', () => {
  test('existem e declaram a consulta como unidade', () => {
    expect(custo.PERFIS['pesquisa-curso'].unidade).toBe('consulta');
    expect(custo.PERFIS['curadoria-extracao'].unidade).toBe('consulta');
    expect(custo.PERFIS['temas-objetivos'].modelo).toBe('economia');
    expect(custo.PERFIS['pesquisa-curso'].modelo).toBe('pesquisa');
  });
});
