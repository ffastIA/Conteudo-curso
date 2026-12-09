'use strict';

/**
 * @file Uma etapa geradora por sessão, e nenhuma a mais.
 *
 * As etapas geradoras gravam na pasta do projeto com nomes fixos
 * (`plano_aula{NN}.txt`, `conteudo_aula{NN}.txt`, manifestos). Duas execuções
 * simultâneas da mesma sessão escrevem nos mesmos caminhos sem se enxergar.
 *
 * Em 09/12/2026 a Etapa 4 entregou um documento montado a partir de DUAS
 * divisões diferentes do mesmo curso — uma de 21 aulas e outra de 22. A segunda
 * execução encontrou os arquivos que a primeira acabara de escrever, achou que
 * eram seus ("Plano da aula 10 de 22 já gerado — reaproveitado") e os adotou
 * sob os próprios títulos. Como aula reaproveitada não é paga, nem o custo
 * denunciou a troca.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'uma-geracao-por-vez');
const CONFIG = {
  nome: 'Curso com Trava',
  publico: 'Equipe',
  carga: '2',
  duracao: '60',
  nivel: 'basico',
  objetivos: 'Objetivos do curso',
  modalidade: 'online',
  proporcaoTeoricoPratico: '50% teórico / 50% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};

// As doze rotas SSE geradoras. A lista é o contrato: uma rota nova que gaste
// API e não esteja aqui passa despercebida pela trava.
const ROTAS = [
  '/api/qualidade',
  '/api/ppc',
  '/api/search',
  '/api/curadoria/extrair',
  '/api/curadoria/consolidar',
  '/api/curadoria/pesquisa-complementar?tema=x',
  '/api/plano-ensino',
  '/api/plano-aula',
  '/api/pesquisa-modulos',
  '/api/conteudo',
  '/api/revisao-qualidade',
  '/api/aplicar-melhorias/confirmar'
];

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
  fs.rmSync(PASTA, { recursive: true, force: true });
});

beforeEach(() => {
  OpenAI.__reset();
  OpenAI.__setResponse('texto que NUNCA deveria ser pedido com outra etapa em curso');
  fs.rmSync(PASTA, { recursive: true, force: true });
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

const chamadasAoModelo = () =>
  OpenAI.__getMock().mock.calls.length + OpenAI.__getResponsesMock().mock.calls.length;

/** Cria uma sessão com projeto e devolve o agente e o objeto de sessão do servidor. */
async function sessaoComProjeto() {
  const agente = request.agent(app);
  await agente.post('/api/config').send(CONFIG).expect(200);
  const ids = Object.keys(app.sessions);
  const sess = app.sessions[ids[ids.length - 1]];
  return { agente, sess };
}

/** Finge uma etapa em curso: trava tomada por uma conexão que ainda está viva. */
const ocupar = (sess, etapa = 'plano de aula') => {
  sess.etapaEmCurso = { etapa, conexao: { disconnected: false } };
};

describe('recusa enquanto outra etapa roda', () => {
  test.each(ROTAS)('%s é recusada com evento SSE, sem chamar o modelo', async (rota) => {
    const { agente, sess } = await sessaoComProjeto();
    ocupar(sess);
    OpenAI.__reset();

    const res = await coletar(agente.get(rota));
    const eventos = parseSSE(res.body);
    const erro = eventos.find(e => e.type === 'error');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    expect(erro).toBeDefined();
    expect(erro.etapaEmCurso).toBe('plano de aula');
    expect(erro.message).toContain('plano de aula');
    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
    expect(eventos.find(e => e.type === 'token')).toBeUndefined();
    expect(chamadasAoModelo()).toBe(0);
  });

  test('a etapa em curso é nomeada na mensagem, para o usuário saber o que esperar', async () => {
    const { agente, sess } = await sessaoComProjeto();
    ocupar(sess, 'conteúdo das aulas');

    const eventos = parseSSE((await coletar(agente.get('/api/plano-aula'))).body);
    expect(eventos.find(e => e.type === 'error').message).toContain('conteúdo das aulas');
  });
});

// O caminho `refazer=1` apaga o manifesto e TODOS os `plano_aula{NN}.txt` antes
// de começar. Era o que mais estragava: apagava o que a outra execução ainda
// estava escrevendo. A recusa tem de vir antes de encostar no disco.
describe('refazer do zero recusado não encosta no disco', () => {
  test('manifesto e arquivos de aula sobrevivem à recusa', async () => {
    const { agente, sess } = await sessaoComProjeto();
    const scr = path.join(PASTA, 'scr');
    fs.mkdirSync(scr, { recursive: true });
    const manifesto = path.join(scr, 'plano_aula_progresso.json');
    const aula = path.join(scr, 'plano_aula01.txt');
    fs.writeFileSync(manifesto, JSON.stringify({ aulas: [{ titulo: 'Aula 1' }] }), 'utf-8');
    fs.writeFileSync(aula, 'plano já gerado pela execução que está rodando', 'utf-8');

    ocupar(sess);
    const eventos = parseSSE((await coletar(agente.get('/api/plano-aula?refazer=1'))).body);

    expect(eventos.find(e => e.type === 'error')).toBeDefined();
    expect(fs.existsSync(manifesto)).toBe(true);
    expect(fs.readFileSync(aula, 'utf-8')).toBe('plano já gerado pela execução que está rodando');
  });
});

describe('escopo e liberação da trava', () => {
  test('sessões diferentes não se bloqueiam', async () => {
    const a = await sessaoComProjeto();
    const b = await sessaoComProjeto();
    ocupar(a.sess);

    const eventos = parseSSE((await coletar(b.agente.get('/api/qualidade'))).body);
    const erro = eventos.find(e => e.type === 'error');

    // Recusa só pode ser a de pré-condição da própria etapa, nunca a da trava.
    expect(erro?.etapaEmCurso).toBeUndefined();
    expect(b.sess.etapaEmCurso).toBeNull();
  });

  test('a trava é solta no encerramento da resposta, e a chamada seguinte passa', async () => {
    const { agente, sess } = await sessaoComProjeto();

    // Uma requisição completa de verdade (recusada por pré-condição, mas que
    // passou pela trava): ao fim dela a sessão tem de estar destravada.
    await coletar(agente.get('/api/qualidade'));
    expect(sess.etapaEmCurso).toBeNull();

    const eventos = parseSSE((await coletar(agente.get('/api/qualidade'))).body);
    expect(eventos.find(e => e.type === 'error')?.etapaEmCurso).toBeUndefined();
  });

  // A Etapa 5 refaz a MESMA URL depois de uma queda de conexão (ver
  // `retomar-geracao-ui`). Entre a morte do socket e o `close` que solta a
  // trava há uma janela; recusar a retomada nela transformaria uma queda
  // recuperável em falha definitiva, e com a mensagem errada ("etapa em curso"
  // sobre uma etapa que não está mais rodando).
  test('dono já desconectado perde a posse para a nova requisição', async () => {
    const { agente, sess } = await sessaoComProjeto();
    sess.etapaEmCurso = { etapa: 'conteúdo das aulas', conexao: { disconnected: true } };

    const eventos = parseSSE((await coletar(agente.get('/api/conteudo'))).body);
    expect(eventos.find(e => e.type === 'error')?.etapaEmCurso).toBeUndefined();
  });

  test('dono vivo mantém a posse', async () => {
    const { agente, sess } = await sessaoComProjeto();
    sess.etapaEmCurso = { etapa: 'conteúdo das aulas', conexao: { disconnected: false } };

    const eventos = parseSSE((await coletar(agente.get('/api/conteudo'))).body);
    expect(eventos.find(e => e.type === 'error')?.etapaEmCurso).toBe('conteúdo das aulas');
  });

  // Sem a checagem de identidade, o `close` tardio da conexão que JÁ perdeu a
  // posse soltaria a trava do sucessor, e o buraco voltaria a existir.
  test('close tardio do dono anterior não solta a trava do sucessor', () => {
    const criarRes = () => {
      const aoFechar = [];
      return {
        aoFechar,
        res: {
          headersSent: true,
          write() {}, end() {},
          on(evento, fn) { if (evento === 'close') aoFechar.push(fn); }
        }
      };
    };
    const sess = { etapaEmCurso: null };

    const a = criarRes();
    expect(app.barrarEtapaEmCurso(sess, a.res, 'pesquisa web')).toBe(false);
    expect(sess.etapaEmCurso.etapa).toBe('pesquisa web');

    // A conexão de A encerra: o `close` dela solta a trava.
    a.aoFechar.forEach(fn => fn());
    expect(sess.etapaEmCurso).toBeNull();

    // B toma a trava, e um `close` atrasado de A não pode derrubá-la.
    const b = criarRes();
    expect(app.barrarEtapaEmCurso(sess, b.res, 'plano de aula')).toBe(false);
    a.aoFechar.forEach(fn => fn());
    expect(sess.etapaEmCurso?.etapa).toBe('plano de aula');
  });

  test('etapas em sequência não são bloqueadas', async () => {
    const { agente, sess } = await sessaoComProjeto();

    await coletar(agente.get('/api/plano-aula'));
    expect(sess.etapaEmCurso).toBeNull();
    const eventos = parseSSE((await coletar(agente.get('/api/ppc'))).body);
    expect(eventos.find(e => e.type === 'error')?.etapaEmCurso).toBeUndefined();
  });
});
