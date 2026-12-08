'use strict';

/**
 * @module consolidado-reflete-disco.test
 * Cobre a change `consolidado-reflete-o-disco` (planos 007 e 012).
 *
 * `sess.conteudo` é um derivado de `conteudoPorAula`, e é dele que saem o
 * `conteudo_final.docx` e o export da Etapa 5. Dois caminhos o faziam divergir
 * do disco em silêncio: a desconexão no meio do ciclo de melhorias o reduzia às
 * aulas processadas, e o import de uma aula editada não o reconstruía.
 *
 * As asserções comparam **aula a aula**. Procurar só a substring importada
 * passaria mesmo com a ordem trocada ou uma aula faltando — que é exatamente o
 * defeito sob teste.
 */

jest.mock('openai');
jest.mock('mammoth');

const request = require('supertest');
const OpenAI = require('openai');
const mammoth = require('mammoth');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-consolidado');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso Consolidado',
  publico: 'Desenvolvedores júnior',
  carga: '3',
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
  // A fixture prepara UMA resposta do mock por aula (passada única). O que está
  // sob teste é o consolidado em memória, que não depende do modo de geração.
  process.env.CONTEUDO_MODO = 'unico';
});

afterAll(() => {
  delete process.env.CONTEUDO_MODO;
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
const numeroDaAula = (p) => prompt(p).match(/Aula (\d) de 3/)?.[1] || '?';

/** Curso com plano e conteúdo das 3 aulas gerados, cada aula identificável. */
async function cursoComConteudo() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'catalogo_temas.json'), JSON.stringify({
    temas: [{ id: 'T01', tema: 'Tema', sinonimos: [], fontes: ['c1'], frequencia: 1, nivel: 'basico', sugerido: true, justificativa: 'x', origem: 'pesquisa', selecionado: true }]
  }), 'utf-8');

  OpenAI.__setResponder((p) => (p.response_format
    ? JSON.stringify({ aulas: AULAS })
    : `Plano da aula ${numeroDaAula(p)}.`));
  await sse(ag, '/api/plano-aula');

  OpenAI.__reset();
  OpenAI.__setResponder((p) => `Conteúdo original da aula ${numeroDaAula(p)}.`);
  await sse(ag, '/api/conteudo');
  OpenAI.__reset();
  return ag;
}

/** O consolidado, quebrado por aula — para comparar posição a posição. */
async function aulasDoConsolidado(ag) {
  const res = await ag.get('/api/aulas');
  const texto = fs.existsSync(path.join(SCR, 'conteudo_final.txt'))
    ? fs.readFileSync(path.join(SCR, 'conteudo_final.txt'), 'utf-8')
    : '';
  return { estado: res.body, consolidado: texto };
}

describe('o consolidado em memória reflete o disco', () => {
  test('o import de uma aula editada chega ao entregável final (plano 012)', async () => {
    const ag = await cursoComConteudo();

    // O usuário edita a aula 2 fora do sistema e reimporta.
    mammoth.extractRawText.mockResolvedValue({ value: 'ignorado' });
    const r = await ag.post('/api/importar/confirmar')
      .send({ stage: 'aula02_conteudo', texto: 'Versão EDITADA pelo usuário da aula 2.' });
    expect(r.status).toBe(200);

    // O entregável final é gerado a partir do consolidado em memória.
    const fin = await ag.post('/api/finalizar-conteudo');
    expect(fin.status).toBe(200);
    const { consolidado } = await aulasDoConsolidado(ag);

    // Comparação aula a aula: ordem, títulos e corpo de cada uma.
    const blocos = consolidado.split(/^# Aula /m).filter(Boolean);
    expect(blocos).toHaveLength(3);
    expect(blocos[0]).toContain('1: Variáveis');
    expect(blocos[0]).toContain('Conteúdo original da aula 1.');
    expect(blocos[1]).toContain('2: Funções');
    expect(blocos[1]).toContain('Versão EDITADA pelo usuário da aula 2.');
    expect(blocos[1]).not.toContain('Conteúdo original da aula 2.');
    expect(blocos[2]).toContain('3: Objetos');
    expect(blocos[2]).toContain('Conteúdo original da aula 3.');
  });

  // VERIFICAÇÃO ESTRUTURAL, e a razão precisa estar dita: o mock da OpenAI
  // resolve sem I/O real, então o laço das 3 aulas termina antes de a
  // desconexão do socket propagar — forçá-la exatamente no meio não é
  // determinístico. É a mesma limitação registrada em
  // tests/integration/reconexao-sse.test.js:133-136 e tests/integration/sse.test.js,
  // e a mesma saída: afirmar a garantia sobre a estrutura do código.
  //
  // O que importa aqui é a ORDEM: a guarda de desconexão tem de vir ANTES da
  // atribuição de `sess.conteudo`. Um teste que só verificasse a existência da
  // guarda passaria com ela colocada depois — que é o bug.
  test('a guarda de desconexão precede a atribuição do consolidado (plano 007)', () => {
    const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
    const inicio = FONTE.indexOf("app.get('/api/aplicar-melhorias/confirmar'");
    expect(inicio).toBeGreaterThan(-1);
    const trecho = FONTE.slice(inicio);

    // A rota tem várias guardas `if (client.disconnected)` dentro do laço — a
    // que importa aqui é a de depois dele. Ancorar na primeira ocorrência faria
    // o teste passar mesmo com a guarda certa colocada DEPOIS da atribuição,
    // que é justamente o bug. Por isso a âncora é a mensagem de log dela.
    const posAtribuicao = trecho.indexOf('sess.conteudoPorAula = novasPorAula;');
    const posGuarda = trecho.indexOf('[melhorias] cliente desconectou após');
    expect(posAtribuicao).toBeGreaterThan(-1);
    expect(posGuarda).toBeGreaterThan(-1);
    expect(posGuarda).toBeLessThan(posAtribuicao);

    // E a guarda devolve sem seguir adiante, em vez de só avisar.
    const ramo = trecho.slice(posGuarda, posAtribuicao);
    expect(ramo).toContain('return;');
  });
});
