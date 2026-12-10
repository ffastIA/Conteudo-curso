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
  // A guarda do watch passou a vir ANTES desta, e sob recarga automática ela
  // responde no lugar dela. Apagar a variável aqui deixa isso explícito em vez
  // de depender de o Jest por acaso nunca rodar sob `node --watch`.
  const watchOriginal = process.env.WATCH_REPORT_DEPENDENCIES;
  beforeEach(() => { delete process.env.WATCH_REPORT_DEPENDENCIES; });
  afterAll(() => {
    if (watchOriginal === undefined) delete process.env.WATCH_REPORT_DEPENDENCIES;
    else process.env.WATCH_REPORT_DEPENDENCIES = watchOriginal;
  });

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

// ── A sessão sem projeto se identifica na lista de aulas ────────────────────
// Em 09/12/2026 a Etapa 4 concluiu com as 20 aulas. Cinquenta e quatro segundos
// depois o OneDrive sincronizou a pasta, o `node --watch` reiniciou o processo e
// a sessão morreu. O clique seguinte, em "Pré-visualizar", recebeu "Verifique se
// a Etapa 4 foi concluída": falso, e o conselho mais caro que a tela sabia dar —
// mandava refazer uma etapa paga cujo resultado estava íntegro em disco.
//
// `GET /api/aulas` era o buraco: 200, lista vazia e NENHUM sinal, indistinguível
// de "a Etapa 4 ainda não rodou". Não entra em ROTAS_SSE/ROTAS_JSON acima porque
// é rota de LEITURA: ela informa, não recusa.
const PASTA_AULAS = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'sessao-aulas');
const SCR_AULAS = path.join(PASTA_AULAS, 'scr');
const CONFIG_AULAS = { ...CONFIG, nome: 'Curso da Lista', pastaProjeto: PASTA_AULAS };

const comProjeto = async () => {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG_AULAS).expect(200);
  return ag;
};
const gravarProjetoComAulas = (aulas) => {
  fs.mkdirSync(SCR_AULAS, { recursive: true });
  fs.writeFileSync(path.join(SCR_AULAS, 'projeto.json'),
    JSON.stringify({ config: CONFIG_AULAS, aulas }), 'utf-8');
};

describe('GET /api/aulas denuncia a sessão sem projeto', () => {
  beforeEach(() => { fs.rmSync(PASTA_AULAS, { recursive: true, force: true }); });
  afterAll(() => { fs.rmSync(PASTA_AULAS, { recursive: true, force: true }); });

  test('sessão vazia: lista vazia COM semProjeto', async () => {
    const r = await request.agent(app).get('/api/aulas');
    expect(r.status).toBe(200); // contrato preservado de propósito
    expect(r.body.aulas).toEqual([]);
    expect(r.body.semProjeto).toBe(true);
  });

  // A distinção que faltava: sem ela a tela escolhe a explicação errada.
  test('projeto configurado e sem plano de aulas: lista vazia SEM semProjeto', async () => {
    const r = await (await comProjeto()).get('/api/aulas');
    expect(r.body.aulas).toEqual([]);
    expect(r.body.semProjeto).toBeUndefined();
  });

  test('com aulas restauradas do disco, não há semProjeto', async () => {
    const ag = await comProjeto();
    gravarProjetoComAulas([{ titulo: 'Aula de JS' }, { titulo: 'Aula de CSS' }]);
    const r = await ag.get('/api/aulas');
    expect(r.body.aulas).toHaveLength(2);
    expect(r.body.semProjeto).toBeUndefined();
  });

  test('o estado por aula continua vindo junto', async () => {
    expect((await request.agent(app).get('/api/aulas')).body.estadoAulas).toEqual({});
  });

  test('a rota de leitura não chama o modelo', async () => {
    OpenAI.__reset();
    await request.agent(app).get('/api/aulas');
    expect(chamadasAoModelo()).toBe(0);
  });
});

// ── Gerar sob recarga automática é perder o trabalho no meio ────────────────
// O `npm run dev:watch` é `node --watch server.js`, e a pasta vive no OneDrive:
// cada sincronização reinicia o processo. No dia do incidente o servidor subiu
// 47 vezes, sete delas em 65 segundos. A regra já estava no CLAUDE.md desde a
// véspera e foi violada o dia inteiro — documentação não impede, guarda impede.
describe('rotas geradoras recusam sob recarga automática', () => {
  const WATCH = 'WATCH_REPORT_DEPENDENCIES';
  const ESCOTILHA = 'PERMITIR_GERACAO_SOB_WATCH';
  const original = { [WATCH]: process.env[WATCH], [ESCOTILHA]: process.env[ESCOTILHA] };
  const definir = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };

  afterEach(() => {
    definir(WATCH, original[WATCH]);
    definir(ESCOTILHA, original[ESCOTILHA]);
    fs.rmSync(PASTA_AULAS, { recursive: true, force: true });
  });

  const sseComProjeto = async (rota) => {
    const ag = await comProjeto();
    definir(WATCH, '1');
    return parseSSE((await coletar(ag.get(rota))).body);
  };

  test.each(ROTAS_SSE)('%s recusa com a marca sobWatch e não chama o modelo', async (rota) => {
    OpenAI.__reset();
    const eventos = await sseComProjeto(rota);
    const erro = eventos.find(e => e.type === 'error');
    expect(erro).toBeDefined();
    expect(erro.sobWatch).toBe(true);
    expect(chamadasAoModelo()).toBe(0);
  });

  // O caso exato de 09/12/2026: o reinício do watch apagou a sessão, e no clique
  // seguinte as DUAS condições valiam. A rota anunciava a falta de projeto —
  // verdadeira e inútil, porque recarregar só dura até o próximo toque de arquivo.
  test.each(ROTAS_SSE)('%s: sem projeto E sob watch, quem fala é o watch', async (rota) => {
    definir(WATCH, '1');
    const eventos = parseSSE((await coletar(request(app).get(rota))).body);
    const erro = eventos.find(e => e.type === 'error');
    expect(erro).toBeDefined();
    expect(erro.sobWatch).toBe(true);
    expect(erro.semProjeto).toBeUndefined();
    expect(erro.message).not.toMatch(/Carregue o projeto/i);
  });

  test('sem watch, a sessão vazia volta a ser o diagnóstico', async () => {
    definir(WATCH, undefined);
    const erro = parseSSE((await coletar(request(app).get('/api/plano-aula'))).body)
      .find(e => e.type === 'error');
    expect(erro.semProjeto).toBe(true);
    expect(erro.sobWatch).toBeUndefined();
  });

  test('a mensagem nomeia a causa e a saída', async () => {
    const [erro] = (await sseComProjeto('/api/plano-aula')).filter(e => e.type === 'error');
    expect(erro.message).toMatch(/--watch/);
    expect(erro.message).toMatch(/PERMITIR_GERACAO_SOB_WATCH/);
    // A saída apontada tem de ser um comando que NÃO vigia arquivos, senão a
    // recusa devolveria o usuário ao erro que ela acabou de barrar.
    const [, apontado] = erro.message.match(/suba com `([^`]+)`/) || [];
    expect(apontado).toBeDefined();
    const scripts = require('../../package.json').scripts;
    expect(scripts[apontado.replace(/^npm run /, '')]).not.toMatch(/--watch/);
  });

  test('a escotilha deixa passar', async () => {
    const ag = await comProjeto();
    definir(WATCH, '1');
    definir(ESCOTILHA, '1');
    const eventos = parseSSE((await coletar(ag.get('/api/plano-aula'))).body);
    expect(eventos.find(e => e.sobWatch)).toBeUndefined();
  });

  test('sem supervisor, a rota segue o caminho normal', async () => {
    const ag = await comProjeto();
    definir(WATCH, undefined);
    const eventos = parseSSE((await coletar(ag.get('/api/plano-aula'))).body);
    expect(eventos.find(e => e.sobWatch)).toBeUndefined();
  });

  // Barrar tudo tornaria `npm run dev:watch` inútil para aquilo a que ele serve.
  test('rotas de leitura continuam respondendo sob watch', async () => {
    const ag = await comProjeto();
    definir(WATCH, '1');
    expect((await ag.get('/api/aulas')).status).toBe(200);
    expect((await ag.get('/api/sessao')).body.configurado).toBe(true);
  });

  test('carregar projeto continua funcionando sob watch', async () => {
    const ag = await comProjeto();
    gravarProjetoComAulas([{ titulo: 'Aula 1' }]);
    definir(WATCH, '1');
    expect((await ag.post('/api/carregar-projeto').send({ pasta: PASTA_AULAS })).status).toBe(200);
    expect((await ag.get('/api/aulas')).body.aulas).toHaveLength(1);
  });
});
