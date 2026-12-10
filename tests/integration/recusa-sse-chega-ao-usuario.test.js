'use strict';

/**
 * Recusa de pré-condição em rota SSE chega como evento `error`, nunca como 4xx.
 *
 * `EventSource` não entrega ao JavaScript o corpo de uma resposta não-200: um
 * 400 vira `onerror` sem dado nenhum, e a tela só sabe dizer "erro de conexão".
 * Por isso a capability `sse-error-contract` exige 200 + evento `error` — e por
 * isso cada teste aqui confere a frase inteira, não um trecho: a spec manda que
 * a mensagem chegue idêntica à que a rota respondia antes.
 */

jest.mock('openai');

const request = require('supertest');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const pastasCriadas = [];

function pastaTemp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recusa-sse-'));
  pastasCriadas.push(dir);
  return dir;
}

function scrDe(pasta) {
  const dir = path.join(pasta, 'scr');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const CONFIG = {
  nome: 'Curso de Teste',
  publico: 'Desenvolvedores júnior',
  carga: '40',
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender alguma coisa',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: ''
};

/**
 * Sessão com projeto configurado numa pasta vazia só dela. `POST /api/config`
 * recusa pasta que já tenha arquivo sem `scr/projeto.json`, então os arquivos
 * que cada teste precisa entram DEPOIS desta chamada, nunca antes.
 */
async function sessaoEm(pasta) {
  const ag = request.agent(app);
  await ag.post('/api/config').send({ ...CONFIG, pastaProjeto: pasta });
  return ag;
}

/** Faz a requisição SSE e devolve a resposta com o corpo bruto. */
function coletar(ag, rota) {
  return ag
    .get(rota)
    .buffer(true)
    .parse((res, callback) => {
      let data = '';
      res.on('data', chunk => { data += chunk.toString(); });
      res.on('end', () => callback(null, data));
    });
}

function eventos(body) {
  return String(body)
    .split('\n\n')
    .filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

/** Confere o contrato inteiro: 200, event-stream e o evento `error` esperado. */
async function recusa(ag, rota) {
  const res = await coletar(ag, rota);
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toMatch(/text\/event-stream/);
  return eventos(res.body);
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
  for (const d of pastasCriadas) fs.rmSync(d, { recursive: true, force: true });
  pastasCriadas.length = 0;
});

describe('GET /api/curadoria/extrair', () => {
  test('sem pesquisa da Etapa 2 recusa por evento, com a mensagem inteira', async () => {
    const evs = await recusa(await sessaoEm(pastaTemp()), '/api/curadoria/extrair');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Pesquisa não encontrada. Execute a Etapa 2 (Pesquisa Web) antes da curadoria.'
    });
  });

  test('com pesquisa gravada mas sem achados recusa por evento', async () => {
    const pasta = pastaTemp();
    const ag = await sessaoEm(pasta);
    fs.writeFileSync(path.join(scrDe(pasta), 'pesquisa.txt'), 'texto da pesquisa', 'utf-8');

    const evs = await recusa(ag, '/api/curadoria/extrair');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Nenhum resultado de pesquisa disponível para extração de tópicos.'
    });
  });
});

describe('GET /api/curadoria/consolidar', () => {
  test('sem tópicos extraídos recusa por evento', async () => {
    const evs = await recusa(await sessaoEm(pastaTemp()), '/api/curadoria/consolidar');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Tópicos extraídos não encontrados. Execute a extração antes de consolidar.'
    });
  });
});

describe('GET /api/curadoria/pesquisa-complementar', () => {
  test('sem o parâmetro tema recusa por evento', async () => {
    const evs = await recusa(await sessaoEm(pastaTemp()), '/api/curadoria/pesquisa-complementar');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Informe o parâmetro ?tema=NomeDoTema'
    });
  });

  // Esta é a recusa do print de 10/12/2026: a tela mostrava um catálogo que já
  // não existia em disco, e a frase que explicava isso morreu no navegador.
  test('sem catálogo em disco recusa por evento, não por 400', async () => {
    const evs = await recusa(await sessaoEm(pastaTemp()), '/api/curadoria/pesquisa-complementar?tema=DOM');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Catálogo de temas não encontrado. Execute a consolidação antes de adicionar temas.'
    });
  });

  test('tema duplicado recusa por evento com status 409 e o tema existente', async () => {
    const pasta = pastaTemp();
    const ag = await sessaoEm(pasta);
    const tema = { id: 'T01', tema: 'Tema Principal', sinonimos: [], fontes: ['c1'], frequencia: 1, nivel: 'basico', sugerido: true, justificativa: 'Teste.', origem: 'pesquisa', selecionado: true };
    fs.writeFileSync(path.join(scrDe(pasta), 'catalogo_temas.json'), JSON.stringify({ temas: [tema] }), 'utf-8');

    const evs = await recusa(ag, '/api/curadoria/pesquisa-complementar?tema=tema%20principal');
    const erro = evs.find(e => e.type === 'error');

    // `status: 409` é o que acende, no frontend, a mensagem "Tema já existe no
    // catálogo" em vez da genérica — o ramo existia e era inalcançável.
    expect(erro).toMatchObject({
      type: 'error',
      status: 409,
      message: 'O tema "tema principal" já existe no catálogo (id: T01).',
      tema: { id: 'T01' }
    });
  });
});

describe('GET /api/plano-ensino', () => {
  test('sem catálogo recusa por evento', async () => {
    const evs = await recusa(await sessaoEm(pastaTemp()), '/api/plano-ensino');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Catálogo de temas não encontrado. Execute a Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino.'
    });
  });

  test('com catálogo ilegível recusa por evento', async () => {
    const pasta = pastaTemp();
    const ag = await sessaoEm(pasta);
    fs.writeFileSync(path.join(scrDe(pasta), 'catalogo_temas.json'), '{ isto não é json', 'utf-8');

    const evs = await recusa(ag, '/api/plano-ensino');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Catálogo de temas inválido. Execute novamente a Curadoria de Temas.'
    });
  });

  test('com catálogo sem tema selecionado recusa por evento', async () => {
    const pasta = pastaTemp();
    const ag = await sessaoEm(pasta);
    const tema = { id: 'T01', tema: 'Tema Principal', sinonimos: [], fontes: ['c1'], frequencia: 1, nivel: 'basico', sugerido: true, justificativa: 'Teste.', origem: 'pesquisa', selecionado: false };
    fs.writeFileSync(path.join(scrDe(pasta), 'catalogo_temas.json'), JSON.stringify({ temas: [tema] }), 'utf-8');

    const evs = await recusa(ag, '/api/plano-ensino');
    expect(evs).toContainEqual({
      type: 'error',
      message: 'Nenhum tema selecionado no catálogo. Confirme ao menos um tema na Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino.'
    });
  });
});
