'use strict';

/**
 * @module tests/integration/pasta-nao-suja-na-leitura
 *
 * Ler não cria pasta. Até a separação entre `scrPath` (leitura) e
 * `courseScrDir` (escrita), qualquer leitura passava por um `mkdirSync`: abrir
 * uma pasta vazia deixava lá um `scr/` órfão, e a validação seguinte recusava
 * essa mesma pasta por "não estar vazia" — o sistema sujava e depois se
 * recusava a usar o que sujou.
 */
jest.mock('openai');

const request = require('supertest');
const fs = require('fs');
const os = require('os');
const path = require('path');

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'naosuja-'));
const app = require('../../server');

const CONFIG_BASE = {
  nome: 'Curso de Teste', publico: 'equipe', carga: '2', duracao: '60',
  nivel: 'basico', objetivos: 'objetivo', modalidade: 'online',
  proporcaoTeoricoPratico: '40/60'
};

/** Pasta nova e vazia dentro da raiz temporária desta suíte. */
function pastaNova(prefixo) {
  return fs.mkdtempSync(path.join(raiz, `${prefixo}-`));
}

/**
 * Sessão com projeto configurado na pasta dada, com o `scr/` apagado depois:
 * é o estado de quem só vai LER (as rotas de leitura não devem recriá-lo).
 */
async function sessaoSemScr(pasta) {
  const agente = request.agent(app);
  const res = await agente.post('/api/config').send({ ...CONFIG_BASE, pastaProjeto: pasta });
  expect(res.status).toBe(200);
  fs.rmSync(path.join(pasta, 'scr'), { recursive: true, force: true });
  return agente;
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => {
  jest.restoreAllMocks();
  fs.rmSync(raiz, { recursive: true, force: true });
});

describe('leitura não cria scr/', () => {
  test('/api/carregar-projeto numa pasta vazia não deixa scr/ atrás', async () => {
    const d = pastaNova('carregar');
    const res = await request(app).post('/api/carregar-projeto').send({ pasta: d });
    expect(res.status).toBe(200);
    expect(fs.readdirSync(d)).toEqual([]);
  });

  test('/api/carregar-projeto numa pasta vazia pode ser repetido e a pasta segue aceita', async () => {
    const d = pastaNova('carregar2');
    await request(app).post('/api/carregar-projeto').send({ pasta: d });
    await request(app).post('/api/carregar-projeto').send({ pasta: d });
    expect(fs.readdirSync(d)).toEqual([]);
    expect(app.validarPastaProjeto(d).ok).toBe(true);
  });

  test.each(['/api/tokens', '/api/consumo', '/api/orcamento', '/api/estimativa?etapa=conteudo', '/api/aulas', '/api/sessao'])(
    'GET %s não recria o scr/',
    async (rota) => {
      const d = pastaNova('get');
      const agente = await sessaoSemScr(d);
      const res = await agente.get(rota);
      expect(res.status).toBe(200);
      expect(fs.existsSync(path.join(d, 'scr'))).toBe(false);
    }
  );

  test('/api/pesquisa-modulos/status não recria o scr/', async () => {
    const d = pastaNova('status');
    const agente = await sessaoSemScr(d);
    await agente.get('/api/pesquisa-modulos/status');
    expect(fs.existsSync(path.join(d, 'scr'))).toBe(false);
  });
});

describe('gravação continua criando o que precisa', () => {
  test('/api/config cria scr/projeto.json na pasta nova', async () => {
    const d = pastaNova('config');
    const res = await request(app).post('/api/config').send({ ...CONFIG_BASE, pastaProjeto: d });
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(d, 'scr', 'projeto.json'))).toBe(true);
  });

  test('/api/config cria a pasta do projeto quando ela ainda não existe', async () => {
    const d = path.join(raiz, 'inexistente', 'ainda-nao-criada');
    const res = await request(app).post('/api/config').send({ ...CONFIG_BASE, pastaProjeto: d });
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(d, 'scr', 'projeto.json'))).toBe(true);
  });

  test('courseScrDir cria o scr/ apagado; scrPath apenas devolve o caminho', () => {
    const d = pastaNova('helpers');
    const sess = { config: { nome: 'Curso de Teste', pastaProjeto: d } };
    expect(app.scrPath(sess)).toBe(path.join(d, 'scr'));
    expect(fs.existsSync(path.join(d, 'scr'))).toBe(false);
    expect(app.courseScrDir(sess)).toBe(path.join(d, 'scr'));
    expect(fs.existsSync(path.join(d, 'scr'))).toBe(true);
  });

  test('scrPath exige projeto, como courseScrDir', () => {
    expect(() => app.scrPath({ config: {} })).toThrow(/Projeto não configurado/);
  });
});
