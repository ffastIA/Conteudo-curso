'use strict';

/**
 * @file Nenhuma etapa gera com a sessão vazia.
 *
 * A sessão vive só em memória. Reiniciar o servidor a esvazia, mas o cookie
 * sobrevive e a página continua exibindo o formulário preenchido — a tela mente
 * sem saber. Antes desta guarda, clicar em qualquer etapa nessa situação gerava
 * normalmente: o prompt ia com `Curso: undefined` e `Duração: undefined min`, o
 * modelo INVENTAVA nome, duração e aulas, e o resultado era gravado em
 * `saídas/curso` — pasta genérica dentro da própria aplicação, onde cursos de
 * sessões anônimas diferentes se misturavam.
 *
 * Foi assim que uma Etapa 4 de um curso de 6 h entregou "1 aula(s)
 * identificada(s)" com o título "Aula 1": sem `carga` na sessão,
 * `Math.max(1, Math.round(NaN))` é `NaN`, o modelo não devolveu lista utilizável
 * e o fallback de uma aula entrou em cena — sem um aviso sequer.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

// Pasta do fallback anônimo (`slugify('') === 'curso'`). O teste NUNCA a apaga:
// ela pode conter material de execuções reais. Só compara o conteúdo antes e
// depois — se a guarda falhar, aparece algo novo aqui.
const PASTA_ANONIMA = path.join(__dirname, '..', '..', 'saídas', 'curso');
const conteudoDaPastaAnonima = () => {
  try { return fs.readdirSync(PASTA_ANONIMA).sort(); } catch { return null; }
};

const CONFIG = {
  nome: 'Curso com Sessão',
  publico: 'Equipe',
  carga: '6',
  duracao: '120',
  nivel: 'basico',
  objetivos: 'Objetivos do curso',
  modalidade: 'online',
  proporcaoTeoricoPratico: '50% teórico / 50% prático',
  preRequisitos: '',
  pastaProjeto: path.join(os.tmpdir(), 'gerador-conteudo-tests', 'sessao-com-projeto')
};

const ROTAS_SSE = [
  '/api/metodologia', '/api/qualidade', '/api/ppc', '/api/search',
  '/api/curadoria/extrair', '/api/curadoria/consolidar', '/api/curadoria/pesquisa-complementar?tema=x',
  '/api/plano-ensino', '/api/plano-aula', '/api/pesquisa-modulos', '/api/conteudo',
  '/api/revisao-qualidade', '/api/aplicar-melhorias/confirmar'
];
const ROTAS_JSON = [
  ['post', '/api/metodologia/confirmar'],
  ['post', '/api/curadoria/confirmar'],
  ['post', '/api/conteudo/preview/aprovar'],
  ['post', '/api/orientacoes'],
  ['post', '/api/finalizar-conteudo'],
  ['post', '/api/pesquisa-modulos/pular']
];

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

beforeEach(() => {
  OpenAI.__reset();
  OpenAI.__setResponse('texto que NUNCA deveria ser pedido sem projeto');
});

function parseSSE(body) {
  return String(body)
    .split('\n\n')
    .filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

function coletar(req) {
  return req.buffer(true).parse((r, cb) => {
    let data = '';
    r.on('data', c => { data += c.toString(); });
    r.on('end', () => cb(null, data));
  });
}

const sse = async (rota) => parseSSE((await coletar(request(app).get(rota))).body);

const chamadasAoModelo = () =>
  OpenAI.__getMock().mock.calls.length + OpenAI.__getResponsesMock().mock.calls.length;

describe('rotas SSE com sessão sem projeto', () => {
  test.each(ROTAS_SSE)('%s recusa, marca semProjeto e não chama o modelo', async (rota) => {
    const eventos = await sse(rota);

    const erro = eventos.find(e => e.type === 'error');
    expect(erro).toBeDefined();
    expect(erro.semProjeto).toBe(true);
    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
    expect(chamadasAoModelo()).toBe(0);
  });

  test('a recusa chega como evento SSE, não como 400 JSON (EventSource não lê corpo de erro)', async () => {
    const res = await coletar(request(app).get('/api/plano-aula'));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
  });
});

describe('rotas JSON com sessão sem projeto', () => {
  test.each(ROTAS_JSON)('%s %s responde 400 com semProjeto', async (metodo, rota) => {
    const res = await request(app)[metodo](rota).send({});

    expect(res.status).toBe(400);
    expect(res.body.semProjeto).toBe(true);
    expect(res.body.error).toMatch(/não configurado|não está mais ativa/i);
  });
});

describe('pasta anônima', () => {
  test('nenhuma rota escreve em "saídas/curso" — o curso de ninguém deixou de existir', async () => {
    const antes = conteudoDaPastaAnonima();

    for (const rota of ROTAS_SSE) await sse(rota);
    for (const [metodo, rota] of ROTAS_JSON) await request(app)[metodo](rota).send({});

    expect(conteudoDaPastaAnonima()).toEqual(antes);
  });
});

describe('GET /api/sessao', () => {
  test('sem projeto: configurado = false', async () => {
    const res = await request(app).get('/api/sessao');

    expect(res.body).toEqual({ configurado: false, nome: null, pastaProjeto: null });
  });

  test('depois da Etapa 1: configurado = true, com nome e pasta', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    const res = await ag.get('/api/sessao');

    expect(res.body.configurado).toBe(true);
    expect(res.body.nome).toBe(CONFIG.nome);
    expect(res.body.pastaProjeto).toBe(CONFIG.pastaProjeto);
  });

  test('quem tem projeto passa pela guarda', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    const res = await coletar(ag.get('/api/plano-ensino'));

    const erro = parseSSE(res.body).find(e => e.type === 'error');
    // Pode recusar por falta de catálogo (Etapa 2.5), mas nunca por falta de projeto.
    expect(erro?.semProjeto).toBeUndefined();
  });
});

describe('validação de carga e duração na Etapa 1', () => {
  const casos = [
    ['carga vazia', { carga: '' }, /carga horária total/i],
    ['carga zero', { carga: '0' }, /carga horária total/i],
    ['carga como texto', { carga: 'seis horas' }, /carga horária total/i],
    ['carga acima do limite', { carga: '1000' }, /entre 1 e 999/i],
    ['duração vazia', { duracao: '' }, /duração por aula/i],
    ['duração zero', { duracao: '0' }, /duração por aula/i],
    ['duração curta demais', { duracao: '10' }, /entre 15 e 480/i],
    ['duração longa demais', { duracao: '481' }, /entre 15 e 480/i]
  ];

  test.each(casos)('%s é recusada com 400', async (_nome, patch, mensagem) => {
    const res = await request(app).post('/api/config').send({ ...CONFIG, ...patch });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(mensagem);
  });

  test('6 h em aulas de 120 min é aceito — e a fórmula dá as 3 aulas esperadas', async () => {
    const res = await request(app).post('/api/config').send(CONFIG);

    expect(res.status).toBe(200);
    expect(Math.max(1, Math.round((Number(CONFIG.carga) * 60) / Number(CONFIG.duracao)))).toBe(3);
  });
});
