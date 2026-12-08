'use strict';

/**
 * @file A confirmação da curadoria (Etapa 2.5) tem arquivo de log próprio.
 *
 * `scr/revisao_log.json` é da revisão de qualidade (Etapa 5★) e guarda um
 * OBJETO (`{ geradoEm, formulaVersao, limiteTokensEntrada, aulas }`), que
 * `registrarRevisaoLog()` sobrescreve inteiro. A curadoria lia o mesmo arquivo
 * esperando um array: num projeto que já passou pela Etapa 5★, o `log.push`
 * estourava `TypeError` dentro de um handler `async` — o Express 4 não captura,
 * o Node derruba o processo, e o navegador mostra só "erro de fetch".
 *
 * A colisão cortava nos dois sentidos: confirmando a curadoria primeiro, a
 * Etapa 5★ depois apagava o registro dela ao reescrever o arquivo.
 */

jest.mock('openai');

const request = require('supertest');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curadoria-log-proprio');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso da Curadoria',
  publico: 'Desenvolvedores júnior',
  carga: '2',
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};
const CATALOGO = JSON.stringify({
  temas: [{ id: 'T01', tema: 'Tema Principal', nivel: 'basico', selecionado: true }]
});
// Exatamente o que `registrarRevisaoLog()` grava na Etapa 5★.
const REVISAO_LOG = {
  geradoEm: '2026-12-01T00:00:00.000Z', formulaVersao: 'v1',
  limiteTokensEntrada: 100000, aulas: [{ aula: 1, modo: 'unica' }]
};

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

const json = (nome) => JSON.parse(fs.readFileSync(path.join(SCR, nome), 'utf-8'));

/**
 * Sessão com projeto configurado e catálogo de temas em disco.
 * @param {Object} [revisaoLog] - Conteúdo a gravar em `revisao_log.json`, se houver.
 * @returns {Promise<Object>} Agente do supertest com o cookie da sessão.
 */
async function sessaoComCatalogo(revisaoLog) {
  fs.rmSync(PASTA, { recursive: true, force: true });
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'catalogo_temas.json'), CATALOGO, 'utf-8');
  if (revisaoLog !== undefined) {
    fs.writeFileSync(path.join(SCR, 'revisao_log.json'), JSON.stringify(revisaoLog), 'utf-8');
  }
  return ag;
}

const DECISOES = { temas: [{ id: 'T01', selecionado: true, nivel: 'intermediario' }] };

describe('POST /api/curadoria/confirmar', () => {
  test('confirma num projeto que já passou pela revisão de qualidade', async () => {
    const ag = await sessaoComCatalogo(REVISAO_LOG);

    const r = await ag.post('/api/curadoria/confirmar').send(DECISOES);

    // Antes da correção esta requisição nunca respondia: o processo morria.
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, temas_selecionados: 1 });

    // O log da Etapa 5★ fica intacto...
    expect(json('revisao_log.json')).toEqual(REVISAO_LOG);
    // ...e a decisão vai para o arquivo da curadoria.
    const log = json('curadoria_log.json');
    expect(log).toHaveLength(1);
    expect(log[0].tipo).toBe('confirmacao-curadoria');
    expect(log[0].temas_selecionados).toBe(1);
  });

  test('confirmações sucessivas acumulam no log', async () => {
    const ag = await sessaoComCatalogo(REVISAO_LOG);

    await ag.post('/api/curadoria/confirmar').send(DECISOES);
    await ag.post('/api/curadoria/confirmar').send(DECISOES);

    expect(json('curadoria_log.json')).toHaveLength(2);
  });

  test('adota o histórico que ficou no revisao_log.json dos projetos antigos', async () => {
    // Array naquele arquivo só pode ter vindo da própria curadoria: a revisão
    // de qualidade sempre gravou um objeto. Migrar é não perder o histórico.
    const antigo = [{ timestamp: '2026-11-01T00:00:00.000Z', tipo: 'confirmacao-curadoria', temas_selecionados: 7 }];
    const ag = await sessaoComCatalogo(antigo);

    await ag.post('/api/curadoria/confirmar').send(DECISOES);

    const log = json('curadoria_log.json');
    expect(log).toHaveLength(2);
    expect(log[0]).toEqual(antigo[0]);
  });

  test('projeto sem catálogo continua recusando com 400', async () => {
    fs.rmSync(PASTA, { recursive: true, force: true });
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    const r = await ag.post('/api/curadoria/confirmar').send(DECISOES);

    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Catálogo de temas não encontrado/);
  });
});
