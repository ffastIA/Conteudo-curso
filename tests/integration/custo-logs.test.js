'use strict';

// Custo e logs (change custo-e-logs): estimativa prévia, soma por projeto,
// trava de orçamento e logs estruturados com o id da requisição.
jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-custo-logs');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso Custo',
  publico: 'Desenvolvedores júnior',
  carga: '10', // 10 aulas de 60 min
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};
// Dez aulas porque o curso tem dez (10 h ÷ 60 min) e a quantidade passou a ser
// alvo exato: um plano de 3 para um curso de 10 não é mais aceito — a Etapa 4
// para e devolve a decisão ao usuário, e `sess.aulas` nunca é preenchido. Os
// dois módulos distintos continuam sendo o que a estimativa só sabe pelo plano.
const AULAS = Array.from({ length: 10 }, (_, i) => ({
  titulo: `Aula ${i + 1}`,
  modulo: i < 5 ? 'Fundamentos' : 'Avançado',
  objetivos: `objetivo da aula ${i + 1}`
}));
const ENV_ORIGINAL = { ...process.env };

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
});
afterEach(() => {
  for (const k of ['ORCAMENTO_USD', 'LOG_LEVEL', 'CONTEUDO_MODO', 'PESQUISA_CACHE', 'PESQUISA_MODULOS_OBRIGATORIA']) {
    if (ENV_ORIGINAL[k] === undefined) delete process.env[k]; else process.env[k] = ENV_ORIGINAL[k];
  }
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

async function sessao() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  return ag;
}
async function sessaoComPlano() {
  const ag = await sessao();
  OpenAI.__setResponder((params) => params.response_format
    ? JSON.stringify({ aulas: AULAS })
    : `Plano da aula ${prompt(params).match(/Aula (\d) de/)?.[1] || '?'}.`);
  await sse(ag, '/api/plano-aula');
  OpenAI.__reset();
  return ag;
}

describe('GET /api/estimativa', () => {
  test('rejeita etapa desconhecida', async () => {
    const ag = await sessao();
    expect((await ag.get('/api/estimativa?etapa=xyz')).status).toBe(400);
  });

  test('conteúdo sem plano: estima pelas horas/duração do curso, como faixa rotulada', async () => {
    const ag = await sessao();
    const res = await ag.get('/api/estimativa?etapa=conteudo');
    expect(res.status).toBe(200);
    expect(res.body.estimativa).toBe(true);
    expect(res.body.unidades).toBe(10);
    expect(res.body.custoUsd.minimo).toBeLessThanOrEqual(res.body.custoUsd.maximo);
    expect(res.body.tokens.minimo).toBeLessThan(res.body.tokens.maximo);
    expect(res.body.orcamentoUsd).toBeNull();
  });

  test('com plano: conta aulas e módulos reais', async () => {
    const ag = await sessaoComPlano();
    const conteudo = await ag.get('/api/estimativa?etapa=conteudo');
    expect(conteudo.body.unidades).toBe(AULAS.length);
    // Os módulos são o que só o plano sabe: a fórmula carga ÷ duração não os vê.
    const modulos = await ag.get('/api/estimativa?etapa=pesquisa-modulos');
    expect(modulos.body.unidades).toBe(2);
    expect(modulos.body.modelo).toBeTruthy();
    const revisao = await ag.get('/api/estimativa?etapa=revisao');
    expect(revisao.body.unidades).toBe(AULAS.length);
  });

  test('inclui o teto quando ORCAMENTO_USD está definido', async () => {
    process.env.ORCAMENTO_USD = '2.5';
    const ag = await sessao();
    const res = await ag.get('/api/estimativa?etapa=conteudo');
    expect(res.body.orcamentoUsd).toBe(2.5);
  });
});

describe('soma de custo por projeto', () => {
  test('o custo acumulado cresce pelo custo calculado do usage e fica em projeto.json', async () => {
    const ag = await sessaoComPlano();
    const antes = JSON.parse(fs.readFileSync(path.join(SCR, 'projeto.json'), 'utf-8')).custoProjetoUsd || 0;

    const eventos = await sse(ag, '/api/conteudo?aulas=1');
    const done = eventos.find(e => e.type === 'done');
    expect(done.custoUsd).toBeGreaterThan(0);

    const depois = JSON.parse(fs.readFileSync(path.join(SCR, 'projeto.json'), 'utf-8')).custoProjetoUsd;
    expect(depois - antes).toBeCloseTo(done.custoUsd, 5);

    const est = await ag.get('/api/estimativa?etapa=conteudo');
    expect(est.body.custoProjetoUsd).toBeGreaterThan(0);
  });

  test('o custo acumulado volta ao recarregar o projeto', async () => {
    const ag = await sessaoComPlano();
    await sse(ag, '/api/conteudo?aulas=1');
    const gravado = JSON.parse(fs.readFileSync(path.join(SCR, 'projeto.json'), 'utf-8')).custoProjetoUsd;

    const novo = request.agent(app);
    await novo.post('/api/carregar-projeto').send({ pasta: PASTA });
    const est = await novo.get('/api/estimativa?etapa=revisao');
    expect(est.body.custoProjetoUsd).toBeCloseTo(gravado, 4);
  });
});

describe('trava de orçamento', () => {
  test('sem ORCAMENTO_USD a geração segue normalmente', async () => {
    const ag = await sessaoComPlano();
    const eventos = await sse(ag, '/api/conteudo?aulas=1');
    expect(eventos.find(e => e.type === 'error')).toBeUndefined();
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
  });

  test('teto estourado aborta a etapa com erro SSE informando custo e teto, sem chamar a API', async () => {
    const ag = await sessaoComPlano();
    process.env.ORCAMENTO_USD = '0.0000001';
    const eventos = await sse(ag, '/api/conteudo?aulas=1');
    const erro = eventos.find(e => e.type === 'error');
    expect(erro).toBeDefined();
    expect(erro.message).toMatch(/Orçamento do projeto atingido/);
    expect(erro.message).toMatch(/ORCAMENTO_USD/);
    expect(OpenAI.__getMock()).not.toHaveBeenCalled();
  });

  test('teto folgado não bloqueia', async () => {
    const ag = await sessaoComPlano();
    process.env.ORCAMENTO_USD = '50';
    const eventos = await sse(ag, '/api/conteudo?aulas=1');
    expect(eventos.find(e => e.type === 'error')).toBeUndefined();
  });
});

describe('logs estruturados', () => {
  test('o reqId do log é o mesmo traceId enviado no evento done', async () => {
    const ag = await sessaoComPlano();
    process.env.LOG_LEVEL = 'info';
    console.log.mockClear();
    const eventos = await sse(ag, '/api/conteudo?aulas=1');
    const done = eventos.find(e => e.type === 'done');

    const linhas = console.log.mock.calls.map(([l]) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const aula = linhas.find(l => l.mensagem === 'aula gerada');
    expect(aula).toBeDefined();
    expect(aula).toMatchObject({ nivel: 'info', etapa: 'conteudo', aula: 1 });
    expect(aula.reqId).toBe(done.traceId);
  });

  test('o código do servidor não usa console.* solto', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf-8');
    // Comentários fora antes de buscar: um `@example` de JSDoc com um
    // `console.log` é documentação, não código, e derrubaria o teste à toa.
    const semComentarios = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    // `info`, `debug`, `table` e `trace` entram na lista: são justamente os
    // que escapariam do logger estruturado sem ninguém notar.
    expect(semComentarios).not.toMatch(/\bconsole\.(log|warn|error|info|debug|table|trace)\(/);
  });
});

describe('tarifa da busca web no custo gravado', () => {
  const precos = () => JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', '..', 'config', 'precos-modelos.json'), 'utf-8'));

  // Executa a pesquisa web com um número controlado de `web_search_call` por
  // resposta e devolve as linhas do `geracao_log.json`. A sessão é nova e a
  // pasta foi apagada no `beforeEach`, então o log só contém a pesquisa.
  async function pesquisarCom(buscasPorResposta) {
    // O log é cumulativo: sem apagar a pasta, uma segunda pesquisa no mesmo
    // teste acrescentaria linhas em vez de substituir as da primeira.
    fs.rmSync(PASTA, { recursive: true, force: true });
    process.env.PESQUISA_CACHE = 'false';
    process.env.PESQUISA_MODULOS_OBRIGATORIA = 'false';
    const ag = await sessao();
    OpenAI.__setUsage(10_000, 1_000);
    OpenAI.__setBuscasWeb(buscasPorResposta);
    await sse(ag, '/api/search');
    const log = JSON.parse(fs.readFileSync(path.join(SCR, 'geracao_log.json'), 'utf-8'));
    // A Etapa 2 também lê os temas dos objetivos (modelo de economia, sem busca
    // web). A tarifa aqui é a da busca: a conta é sobre as consultas de pesquisa.
    return log.filter(l => l.consulta); // só as chamadas por consulta de pesquisa
  }

  // Custo dos tokens pela tabela de preços, sem nenhuma tarifa: é a referência
  // contra a qual a diferença observada tem de ser exatamente a tarifa.
  function custoDosTokens(modelo) {
    const p = precos().porMilhaoDeTokens[modelo];
    return (10_000 * p.entrada + 1_000 * p.saida) / 1e6;
  }

  // A versão anterior deste teste vivia em `tests/unit/custo-governanca.test.js`
  // e era `expect(src).toMatch(/tarifaUsd: buscas \* custo\.tarifaBuscaWeb\(\)/)`:
  // casava o texto do `server.js`, de modo que renomear a variável passava a
  // falhar sem nenhum defeito, e trocar o filtro por um que conta sempre zero
  // continuava verde. Aqui o valor gravado é que responde.
  test('cada web_search_call soma a tarifa ao custo da chamada', async () => {
    const log = await pesquisarCom(2);
    expect(log.length).toBeGreaterThan(0);
    const tarifa = precos().buscaWebPorChamadaUsd;
    expect(tarifa).toBeGreaterThan(0);
    for (const linha of log) {
      expect(linha.custoUsd).toBeCloseTo(custoDosTokens(linha.modelo) + 2 * tarifa, 8);
    }
  });

  test('resposta sem busca alguma não cobra tarifa', async () => {
    const log = await pesquisarCom(0);
    expect(log.length).toBeGreaterThan(0);
    for (const linha of log) {
      expect(linha.custoUsd).toBeCloseTo(custoDosTokens(linha.modelo), 8);
    }
  });

  // O caso de uma busca por resposta fecha a conta: com 0, 1 e 2 o custo anda
  // em degraus de exatamente uma tarifa. Contar errado — sempre zero, sempre
  // um, ou o número de itens do `output` inteiro — quebra algum dos três.
  test('o degrau entre zero e uma busca é exatamente uma tarifa', async () => {
    const semBusca = await pesquisarCom(0);
    const umaBusca = await pesquisarCom(1);
    expect(umaBusca).toHaveLength(semBusca.length);
    const tarifa = precos().buscaWebPorChamadaUsd;
    for (let i = 0; i < umaBusca.length; i++) {
      expect(umaBusca[i].custoUsd - semBusca[i].custoUsd).toBeCloseTo(tarifa, 8);
    }
  });
});
