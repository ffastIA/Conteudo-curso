'use strict';

/**
 * @module plano-aula-truncado.test
 * Cobre a change `conteudo-parcial-nunca-vira-entregavel`, lado do plano de aula
 * (plano 010): uma resposta cortada por limite de tokens NUNCA pode ser gravada
 * como o `plano_aulaNN.txt` oficial.
 *
 * O que está em jogo: o `.txt` oficial é o ponto de retomada — se o truncado for
 * gravado ali, a execução seguinte pula aquela aula pelo cache, e o trecho
 * cortado ainda é injetado no prompt de conteúdo de todas as demais aulas.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-plano-truncado');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso Plano Truncado',
  publico: 'Desenvolvedores júnior',
  carga: '3', // 3 aulas de 60 min
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};
const AULAS = [
  { titulo: 'Variáveis', modulo: 'Fundamentos', objetivos: 'declarar variáveis' },
  { titulo: 'Funções', modulo: 'Fundamentos', objetivos: 'criar funções' },
  { titulo: 'Objetos', modulo: 'Fundamentos', objetivos: 'trabalhar com objetos' }
];

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
});

function parseSSE(body) {
  return String(body).split('\n\n').filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

async function sse(ag, rota) {
  const res = await ag.get(rota).buffer(true).parse((r, cb) => {
    let d = '';
    r.on('data', c => { d += c.toString(); });
    r.on('end', () => cb(null, d));
  });
  return parseSSE(res.body);
}

const prompt = (c) => c.messages[1].content;
const arquivoAula = (n) => path.join(SCR, `plano_aula0${n}.txt`);
const numeroDaAula = (params) => prompt(params).match(/Aula (\d) de 3/)?.[1] || '?';

/** Responde o JSON das aulas no roteiro e um plano identificável por aula. */
function responderPlanos() {
  OpenAI.__setResponder((params) => (params.response_format
    ? JSON.stringify({ aulas: AULAS })
    : `Plano da aula ${numeroDaAula(params)}.`));
}

describe('plano de aula cortado por limite de tokens', () => {
  test('a aula truncada não vira .txt oficial, não consolida, e as prontas são preservadas', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);
    responderPlanos();

    // A aula 2 é cortada e continua cortada nas duas continuações — é assim que
    // `gerarComContinuacao` devolve `truncada: true`.
    OpenAI.__setResponder((params) => {
      if (params.response_format) return JSON.stringify({ aulas: AULAS });
      const n = numeroDaAula(params);
      if (n === '2' || /CORTADA no meio/.test(String(params.messages.at(-1)?.content || ''))) {
        OpenAI.__setFinishReason('length');
      }
      return `Plano da aula ${n}.`;
    });

    const eventos = await sse(ag, '/api/plano-aula');

    // 1. A aula truncada não tem .txt oficial, e o parcial ficou para diagnóstico.
    expect(fs.existsSync(arquivoAula(2))).toBe(false);
    expect(fs.existsSync(`${arquivoAula(2)}.partial`)).toBe(true);

    // 2. A etapa não se deu por concluída.
    expect(fs.existsSync(path.join(SCR, 'plano_de_aula.txt'))).toBe(false);
    expect(eventos.find(e => e.type === 'done')?.incompleto).toBe(true);

    // 3. A aula boa não foi perdida.
    expect(fs.existsSync(arquivoAula(1))).toBe(true);

    // 4. O usuário foi avisado, pelo campo que o cliente lê em `warning`.
    const aviso = eventos.find(e => e.type === 'warning' && /aula 2/i.test(e.text || ''));
    expect(aviso).toBeDefined();
  });

  test('a execução seguinte regenera só a aula que faltou e então consolida', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    // Primeira execução: aula 2 truncada.
    OpenAI.__setResponder((params) => {
      if (params.response_format) return JSON.stringify({ aulas: AULAS });
      const n = numeroDaAula(params);
      if (n === '2' || /CORTADA no meio/.test(String(params.messages.at(-1)?.content || ''))) {
        OpenAI.__setFinishReason('length');
      }
      return `Plano da aula ${n}.`;
    });
    await sse(ag, '/api/plano-aula');
    expect(fs.existsSync(arquivoAula(2))).toBe(false);

    // Segunda execução: o modelo responde inteiro.
    OpenAI.__reset();
    responderPlanos();
    const eventos = await sse(ag, '/api/plano-aula');

    // Só a aula 2 foi pedida ao modelo (o roteiro vem do manifesto em disco).
    const pedidas = OpenAI.__getMock().mock.calls
      .map(([p]) => p)
      .filter(p => !p.response_format)
      .map(numeroDaAula);
    expect(pedidas).toEqual(['2']);

    // E agora consolidou.
    expect(eventos.find(e => e.type === 'done')?.incompleto).toBeUndefined();
    const consolidado = fs.readFileSync(path.join(SCR, 'plano_de_aula.txt'), 'utf-8');
    expect(consolidado).toContain('Plano da aula 2.');
  });

  // O caminho de RETOMADA já tratava arquivo vazio (`if (existente.trim())`, no
  // começo do laço). O furo estava na decisão de conclusão: quando o modelo
  // devolve texto vazio nesta mesma execução, o arquivo é criado vazio e
  // `fs.existsSync` o dava por pronto — a etapa consolidava com uma aula em
  // branco e apagava os arquivos por aula.
  test('aula gravada vazia nesta execução não deixa a etapa consolidar', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    OpenAI.__setResponder((params) => {
      if (params.response_format) return JSON.stringify({ aulas: AULAS });
      return numeroDaAula(params) === '2' ? '   ' : `Plano da aula ${numeroDaAula(params)}.`;
    });

    const eventos = await sse(ag, '/api/plano-aula');

    expect(fs.existsSync(path.join(SCR, 'plano_de_aula.txt'))).toBe(false);
    expect(eventos.find(e => e.type === 'done')?.incompleto).toBe(true);
    // Os arquivos por aula são preservados para a retomada, não apagados.
    expect(fs.existsSync(arquivoAula(1))).toBe(true);
    expect(fs.existsSync(path.join(SCR, 'plano_aula_progresso.json'))).toBe(true);
  });
});
