'use strict';

/**
 * @file A Etapa 2 lê os temas dos objetivos e para antes de gastar busca alguma
 * quando nome ou público-alvo descrevem outro assunto
 * (change objetivos-governam-o-conteudo).
 *
 * As consultas derivavam o assunto do NOME do curso. Num curso real cujo nome era
 * um rótulo de trabalho, as quatro consultas voltaram sobre a especialidade que o
 * rótulo sugeria, e o público-alvo — que ainda descrevia o assunto de um curso
 * anterior — trouxe esse assunto junto. O corpus inteiro ficou fora do curso, e o
 * erro é silencioso: a tela mostra temas plausíveis, com fontes reais. Daí o aviso
 * vir ANTES das buscas, não depois.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'divergencia-pesquisa');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Rascunho v2',
  publico: 'Quem quer aprender gama',
  carga: '20',
  duracao: '60',
  nivel: 'basico',
  objetivos: 'Conceitos de alfa e de beta, com suas distinções e finalidades.',
  modalidade: 'online',
  proporcaoTeoricoPratico: '50% teórico / 50% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};

// Resposta da skill que extrai os temas e julga a coerência dos campos.
const TEMAS = (divergencias) => JSON.stringify({
  assunto: 'alfa e beta',
  temas: ['alfa', 'beta'],
  divergencias
});
const DIVERGENCIA_NOME = [{ campo: 'nome', texto: 'Rascunho v2', motivo: 'é um rótulo de trabalho' }];
const DIVERGENCIA_PUBLICO = [{ campo: 'publico', texto: 'Quem quer aprender gama', motivo: 'gama não está nos objetivos' }];

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
  process.env.PESQUISA_CACHE = 'false';
});

function parseSSE(body) {
  return String(body)
    .split('\n\n')
    .filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

async function pesquisar(ag, query = '') {
  const res = await ag.get(`/api/search${query}`).buffer(true).parse((r, cb) => {
    let data = '';
    r.on('data', c => { data += c.toString(); });
    r.on('end', () => cb(null, data));
  });
  return parseSSE(res.body);
}

/** Sessão configurada, com a leitura dos temas respondendo `divergencias`. */
async function sessao(divergencias = []) {
  OpenAI.__setResponder((params) =>
    params.response_format?.json_schema?.name === 'temas_objetivos'
      ? TEMAS(divergencias)
      : 'mock response text');
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  return ag;
}

const buscas = () => OpenAI.__getResponsesMock().mock.calls.length;

describe('parada por divergência antes das buscas', () => {
  test('nome que não descreve o assunto: nenhuma busca é feita e o conflito é relatado', async () => {
    const ag = await sessao(DIVERGENCIA_NOME);

    const eventos = await pesquisar(ag);

    const aviso = eventos.find(e => e.type === 'divergencia');
    expect(aviso).toBeDefined();
    expect(aviso.assunto).toBe('alfa e beta');
    expect(aviso.campos).toEqual(DIVERGENCIA_NOME);
    expect(buscas()).toBe(0);
    expect(eventos.map(e => e.type)).not.toContain('done');
    expect(fs.existsSync(path.join(SCR, 'pesquisa.json'))).toBe(false);
  });

  test('público-alvo de outro assunto é relatado nomeando o campo', async () => {
    const ag = await sessao(DIVERGENCIA_PUBLICO);

    const eventos = await pesquisar(ag);

    const aviso = eventos.find(e => e.type === 'divergencia');
    expect(aviso.campos[0].campo).toBe('publico');
    expect(buscas()).toBe(0);
  });

  test('confirmada, a pesquisa segue com os campos como estão e não pergunta de novo', async () => {
    const ag = await sessao(DIVERGENCIA_NOME);
    await pesquisar(ag); // primeira tentativa: parou

    const eventos = await pesquisar(ag, '?confirmarDivergencia=1');
    expect(eventos.map(e => e.type)).toContain('done');
    expect(buscas()).toBeGreaterThan(0);
    // os campos não foram alterados pela confirmação: a pesquisa gravada segue
    // identificando o mesmo projeto, e o assunto continua vindo dos objetivos
    const meta = JSON.parse(fs.readFileSync(path.join(SCR, 'pesquisa.json'), 'utf-8'));
    expect(meta.consultas.every(c => !c.texto.includes('Rascunho v2'))).toBe(true);
    expect(meta.consultas[0].texto).toContain('alfa');

    // a mesma sessão, nos mesmos valores, não para de novo
    OpenAI.__getResponsesMock().mockClear();
    const terceira = await pesquisar(ag);
    expect(terceira.find(e => e.type === 'divergencia')).toBeUndefined();
    expect(terceira.map(e => e.type)).toContain('done');
  });

  test('campos coerentes: nenhuma parada é introduzida', async () => {
    const ag = await sessao([]);

    const eventos = await pesquisar(ag);

    expect(eventos.find(e => e.type === 'divergencia')).toBeUndefined();
    expect(eventos.map(e => e.type)).toContain('done');
    expect(buscas()).toBe(4);
  });

  test('falha da checagem não bloqueia a etapa: pesquisa segue sem temas', async () => {
    OpenAI.__setResponder((params) =>
      params.response_format?.json_schema?.name === 'temas_objetivos'
        ? 'isto não é JSON'
        : 'mock response text');
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    const eventos = await pesquisar(ag);

    expect(eventos.find(e => e.type === 'divergencia')).toBeUndefined();
    expect(eventos.map(e => e.type)).toContain('done');
    expect(buscas()).toBe(4);
  });
});

describe('o assunto das consultas vem dos objetivos', () => {
  test('o nome do curso não aparece como assunto de nenhuma consulta', async () => {
    const ag = await sessao([]);

    await pesquisar(ag);

    const consultas = JSON.parse(fs.readFileSync(path.join(SCR, 'pesquisa.json'), 'utf-8')).consultas;
    expect(consultas.map(c => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    for (const c of consultas) {
      expect(c.texto).not.toContain('Rascunho v2');
    }
    expect(consultas[0].texto).toContain('alfa');
    expect(consultas[0].texto).toContain('beta');
  });

  test('cada achado guarda a consulta e o eixo', async () => {
    const ag = await sessao([]);

    await pesquisar(ag);

    const { achados } = JSON.parse(fs.readFileSync(path.join(SCR, 'pesquisa.json'), 'utf-8'));
    expect(achados.map(a => a.consultaId)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(achados.map(a => a.eixo)).toEqual(['conteudo', 'conteudo', 'didatica', 'conteudo']);
  });
});
