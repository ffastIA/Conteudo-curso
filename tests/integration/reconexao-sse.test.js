'use strict';

/**
 * @module reconexao-sse.test
 * Cobre o lado servidor da change `reconexao-sse-geracao`: o heartbeat que mantém
 * viva a conexão das rotas SSE longas, os timeouts HTTP explícitos e a gravação do
 * texto parcial quando o cliente cai no meio da geração de uma aula.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-reconexao');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso Reconexão',
  publico: 'Desenvolvedores júnior',
  carga: '2', // 2h / 60 min = 2 aulas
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
  { titulo: 'Funções', modulo: 'Fundamentos', objetivos: 'criar funções' }
];
const ENV_ORIGINAL = { ...process.env };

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
  process.env.CONTEUDO_MODO = 'unico';
});

afterEach(() => {
  for (const k of ['CONTEUDO_MODO', 'SSE_HEARTBEAT_MS']) {
    if (ENV_ORIGINAL[k] === undefined) delete process.env[k]; else process.env[k] = ENV_ORIGINAL[k];
  }
});

/** Corpo cru do SSE (com os comentários `: ping`, que o parser de eventos descarta). */
async function sseBruto(ag, rota) {
  const res = await ag.get(rota).buffer(true).parse((r, cb) => {
    let d = '';
    r.on('data', c => { d += c.toString(); });
    r.on('end', () => cb(null, d));
  });
  return String(res.body);
}

function parseSSE(body) {
  return String(body).split('\n\n').filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

async function sessaoComPlano() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  OpenAI.__setResponder((params) => params.response_format
    ? JSON.stringify({ aulas: AULAS })
    : 'Plano da aula.');
  await sseBruto(ag, '/api/plano-aula');
  OpenAI.__reset();
  return ag;
}

describe('heartbeat das rotas SSE longas', () => {
  test('/api/conteudo escreve ": ping" sem criar eventos para o cliente', async () => {
    process.env.SSE_HEARTBEAT_MS = '5';
    const ag = await sessaoComPlano();
    OpenAI.__setResponder(() => 'Texto da aula completo e fechado.');

    const bruto = await sseBruto(ag, '/api/conteudo');

    expect(bruto).toContain(': ping');
    // Comentário SSE não vira `message` no EventSource: o contrato de eventos não muda.
    const tipos = new Set(parseSSE(bruto).map(e => e.type));
    expect([...tipos].every(t => ['progress', 'site', 'token', 'warning', 'done', 'error',
      'alerta_orcamento', 'perfil_alterado', 'pausado_orcamento', 'disjuntor'].includes(t))).toBe(true);
    expect(tipos.has('done')).toBe(true);
  });

  test('as quatro rotas longas abrem o heartbeat e o encerram no finally', () => {
    const aberturas = FONTE.match(/^\s*const \w+ = heartbeatSSE\(res/gm) || [];
    expect(aberturas).toHaveLength(4); // conteudo, plano-aula, aplicar-melhorias/confirmar, revisao-qualidade
    // Toda abertura tem um encerramento correspondente (a função devolvida é chamada).
    const encerramentos = FONTE.match(/^\s*(pararPing|heartbeat)\(\);/gm) || [];
    expect(encerramentos.length).toBeGreaterThanOrEqual(aberturas.length);
    // Nenhum setInterval de ping solto fora do helper.
    expect(FONTE.match(/setInterval\([^)]*': ping/g)).toBeNull();
  });

  test('rotas SSE curtas seguem sem heartbeat', () => {
    const trecho = FONTE.slice(FONTE.indexOf("app.get('/api/curadoria/extrair'"), FONTE.indexOf("app.get('/api/curadoria/consolidar'"));
    expect(trecho).not.toContain('heartbeatSSE');
    // O helper também não entra em sseHeaders, para não acoplar as rotas curtas ao ciclo.
    const headers = FONTE.slice(FONTE.indexOf('function sseHeaders('), FONTE.indexOf('function sseHeaders(') + 600);
    expect(headers).not.toContain('heartbeatSSE');
  });
});

describe('timeouts HTTP compatíveis com streaming', () => {
  test('app.listen tem requestTimeout, headersTimeout e keepAliveTimeout explícitos', () => {
    const trecho = FONTE.slice(FONTE.indexOf('app.listen('));
    for (const prop of ['requestTimeout', 'headersTimeout', 'keepAliveTimeout']) {
      expect(trecho).toMatch(new RegExp(`servidor\\.${prop}\\s*=`));
    }
  });
});

describe('desconexão no meio da aula preserva o que já foi escrito', () => {
  // Como em tests/integration/sse.test.js: o mock da OpenAI resolve sem I/O real, então
  // forçar a desconexão exatamente no meio do stream não é determinístico. A garantia é
  // verificada na estrutura do código — o ramo de desconexão de `gerarAulaPorSecoes`.
  test('gerarAulaPorSecoes grava o parcial antes de devolver, sem marcar a aula', () => {
    const inicio = FONTE.indexOf('async function gerarAulaPorSecoes(');
    const trecho = FONTE.slice(inicio, FONTE.indexOf('} catch (err) {', inicio));
    const ramo = trecho.slice(trecho.indexOf('if (client.disconnected) {'));
    expect(ramo).toContain('guardarParcialAula(sess, i + 1,');
    expect(ramo).toContain('return {'); // devolve sem seguir para expansão/verificação
    // o `.txt` oficial e o estadoAulas ficam a cargo da rota, que retorna antes de gravar
    expect(FONTE).toContain('if (client.disconnected) return;');
  });

  test('pré-visualização não grava parcial — nem na desconexão, nem na governança', () => {
    const inicio = FONTE.indexOf('async function gerarAulaPorSecoes(');
    const fim = FONTE.indexOf('async function gerarAulaPassadaUnica(', inicio);
    const corpo = FONTE.slice(inicio, fim);
    // `preview` chega pela assinatura e condiciona TODA gravação de parcial da função:
    // fechar o modal do preview não pode sobrescrever o parcial de uma interrupção real.
    expect(corpo).toMatch(/async function gerarAulaPorSecoes\(\{[^}]*preview = false/);
    const gravacoes = corpo.match(/guardarParcialAula\(/g) || [];
    expect(gravacoes.length).toBeGreaterThan(0);
    expect(corpo.match(/!preview\) guardarParcialAula\(|!preview\)\s*\n?\s*guardarParcialAula\(/g) || [])
      .toHaveLength(gravacoes.length);
    expect(FONTE).toContain('metaPalavrasAula, preview });'); // a rota propaga o flag
  });

  test('a rota registra a desconexão com a aula e o tempo de rota aberta', () => {
    expect(FONTE).toMatch(/cliente desconectou durante a geração da aula \$\{i \+ 1\} após \$\{Math\.round\(\(Date\.now\(\) - abertaEm\)/);
  });

  test('aula já completa continua sendo pulada na execução seguinte (retomada)', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponder(() => 'Texto da aula completo e fechado.');
    await sseBruto(ag, '/api/conteudo');
    OpenAI.__reset();
    OpenAI.__setResponder(() => 'Não deveria ser chamado.');

    const eventos = parseSSE(await sseBruto(ag, '/api/conteudo'));

    expect(OpenAI.__getMock().mock.calls).toHaveLength(0);
    expect(eventos.find(e => e.type === 'done').puladas).toEqual([1, 2]);
  });

  test('GET /api/aulas devolve o estado por aula, para a UI remontar o progresso após a queda', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponder(() => 'Texto da aula completo e fechado.');
    await sseBruto(ag, '/api/conteudo');

    const r = await ag.get('/api/aulas');

    expect(r.body.aulas).toHaveLength(2);
    expect(r.body.estadoAulas['01']).toMatchObject({ estado: 'completa' });
    expect(r.body.estadoAulas['02']).toMatchObject({ estado: 'completa' });
  });
});

describe('sessão perdida (servidor reiniciado) não vira geração de um curso novo', () => {
  test('/api/conteudo sem curso configurado recusa com erro claro, sem chamar o modelo', async () => {
    // A sessão vive só em memória: depois de um restart o cookie aponta para nada e
    // `sess.config` volta vazio. Sem esta recusa a reconexão automática do cliente
    // chegaria em `planLessons` e planejaria um curso do zero.
    OpenAI.__setResponder(() => 'Não deveria ser chamado.');

    const eventos = parseSSE(await sseBruto(request.agent(app), '/api/conteudo'));

    const erro = eventos.find(e => e.type === 'error');
    expect(erro).toBeDefined();
    expect(erro.message).toMatch(/sessão do curso não está mais ativa/i);
    expect(OpenAI.__getMock().mock.calls).toHaveLength(0);
  });
});
