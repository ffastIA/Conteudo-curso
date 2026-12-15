'use strict';

/**
 * @file Cobertura dos temas aprovados no plano de ensino
 * (change cobertura-de-temas-no-plano-de-ensino).
 *
 * A curadoria existe para o usuário decidir o que o curso ensina. O prompt da
 * Etapa 3 pedia que todo tema aprovado aparecesse em ao menos um módulo, e nada
 * conferia se apareceu. Duas specs mandavam coisas diferentes — uma refazer, a
 * outra só logar aviso — e o código não fazia nenhuma das duas, nem o log.
 *
 * Um tema aprovado que some do plano de ensino some também do plano de aula e do
 * conteúdo, porque o plano é a referência oficial das Etapas 4 e 5. Estes testes
 * travam: a conferência por nome e sinônimo, a única nova tentativa, a guarda
 * contra uma segunda versão pior, e o aviso quando nem ela resolve.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');
const { temasNaoCobertos } = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-cobertura-temas');
const SCR = path.join(PASTA, 'scr');

const CONFIG = {
  nome: 'Curso de Front-end',
  publico: 'Desenvolvedores júnior',
  carga: '3',
  duracao: '60',
  nivel: 'basico',
  objetivos: 'Construir páginas responsivas',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};

/** Dois temas aprovados, um deles com sinônimo. */
const TEMAS = [
  { id: 'T01', tema: 'Flexbox', sinonimos: ['layout flexível'], fontes: ['c1'], frequencia: 0.8, nivel: 'basico', sugerido: true, justificativa: 'x', origem: 'pesquisa', eixo: 'conteudo', selecionado: true },
  { id: 'T02', tema: 'Grid', sinonimos: [], fontes: ['c1'], frequencia: 0.6, nivel: 'basico', sugerido: true, justificativa: 'x', origem: 'pesquisa', eixo: 'conteudo', selecionado: true },
  { id: 'T03', tema: 'Sass', sinonimos: [], fontes: ['c2'], frequencia: 0.2, nivel: 'avancado', sugerido: false, justificativa: 'x', origem: 'pesquisa', eixo: 'conteudo', selecionado: false }
];

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterAll(() => { jest.restoreAllMocks(); });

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

async function sessao() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'catalogo_temas.json'), JSON.stringify({ temas: TEMAS }), 'utf-8');
  return ag;
}

const chamadas = () => OpenAI.__getMock().mock.calls.map(([p]) => p);
const promptDe = (c) => c.messages[1].content;
const planoGravado = () => fs.readFileSync(path.join(SCR, 'plano_de_ensino.txt'), 'utf-8');

describe('temasNaoCobertos: o casamento é por palavra, não por pedaço de palavra', () => {
  const t = (tema, sinonimos = []) => ({ tema, sinonimos });

  test('tema nomeado no texto conta como coberto', () => {
    expect(temasNaoCobertos('## Módulo 1\nFlexbox e Grid', [t('Flexbox')])).toEqual([]);
  });

  test('tema ausente é devolvido', () => {
    expect(temasNaoCobertos('## Módulo 1\nFlexbox', [t('Sass')]).map(x => x.tema)).toEqual(['Sass']);
  });

  test('sinônimo conta como cobertura', () => {
    expect(temasNaoCobertos('Usaremos layout flexível', [t('Flexbox', ['layout flexível'])])).toEqual([]);
  });

  test('acento não impede o casamento', () => {
    expect(temasNaoCobertos('Programacao orientada a objetos', [t('Programação Orientada a Objetos')])).toEqual([]);
  });

  test('o termo não casa dentro de outra palavra', () => {
    // Sem a borda, "JS" se daria por coberto dentro de "JSON" — a conferência
    // passaria a aprovar qualquer coisa, pior que não conferir.
    expect(temasNaoCobertos('Usamos JSON por toda parte', [t('JS')]).map(x => x.tema)).toEqual(['JS']);
    expect(temasNaoCobertos('Introdução a JS moderno', [t('JS')])).toEqual([]);
  });

  test('plano vazio deixa todos os temas de fora', () => {
    expect(temasNaoCobertos('', [t('A'), t('B')])).toHaveLength(2);
  });

  test('tema de uma letra é ignorado, por não se distinguir de ruído', () => {
    expect(temasNaoCobertos('texto qualquer', [t('C')]).map(x => x.tema)).toEqual(['C']);
  });
});

describe('a rota confere a cobertura e, no máximo, refaz uma vez', () => {
  test('plano que cobre todos os temas aprovados não gera chamada extra', async () => {
    const ag = await sessao();
    OpenAI.__setResponse('## Conteúdo programático\nMódulo 1: Flexbox. Módulo 2: Grid.');

    const eventos = await sse(ag, '/api/plano-ensino');

    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    expect(chamadas()).toHaveLength(1);
    expect(eventos.filter(e => e.type === 'warning')).toHaveLength(0);
    expect(planoGravado()).toContain('Flexbox');
  });

  test('tema aprovado de fora: avisa, refaz uma vez e entrega a segunda versão', async () => {
    const ag = await sessao();
    OpenAI.__setResponses([
      '## Conteúdo programático\nMódulo 1: Flexbox apenas.',          // falta Grid
      '## Conteúdo programático\nMódulo 1: Flexbox. Módulo 2: Grid.'  // recobre
    ]);

    const eventos = await sse(ag, '/api/plano-ensino');

    const avisos = eventos.filter(e => e.type === 'warning');
    expect(avisos).toHaveLength(1);
    expect(avisos[0].text).toContain('Grid');
    expect(avisos[0].text).not.toContain('Flexbox'); // o que já estava coberto não é nomeado
    expect(chamadas()).toHaveLength(2);

    const done = eventos.find(e => e.type === 'done');
    expect(done.fullText).toContain('Módulo 2: Grid');
    expect(planoGravado()).toContain('Módulo 2: Grid');
  });

  test('o prompt da segunda tentativa nomeia o que faltou e proíbe trocar um tema por outro', async () => {
    const ag = await sessao();
    OpenAI.__setResponses([
      '## Conteúdo\nSó Flexbox aqui.',
      '## Conteúdo\nFlexbox e Grid.'
    ]);

    await sse(ag, '/api/plano-ensino');

    const segundo = promptDe(chamadas()[1]);
    expect(segundo).toContain('Temas que a tentativa anterior não cobriu');
    expect(segundo).toContain('- Grid');
    expect(segundo).toContain('não trocar uns pelos outros');
  });

  test('tema segue de fora na segunda: entrega mesmo assim, avisa e não tenta uma terceira vez', async () => {
    const ag = await sessao();
    OpenAI.__setResponses([
      '## Conteúdo\nSó Flexbox.',
      '## Conteúdo\nSó Flexbox de novo.'
    ]);

    const eventos = await sse(ag, '/api/plano-ensino');

    expect(chamadas()).toHaveLength(2); // duas, nunca três
    const avisos = eventos.filter(e => e.type === 'warning');
    expect(avisos).toHaveLength(2);
    expect(avisos[1].text).toContain('Grid');
    expect(avisos[1].text).toMatch(/Curadoria|ajustes/);
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    expect(fs.existsSync(path.join(SCR, 'plano_de_ensino.txt'))).toBe(true);
  });

  test('segunda versão que cobre menos que a primeira é descartada', async () => {
    const ag = await sessao();
    OpenAI.__setResponses([
      '## Conteúdo\nFlexbox e Grid, mas sem o terceiro.',  // cobre os dois aprovados
      '## Conteúdo\nApenas Flexbox.'                        // regrediria
    ]);
    // Força a primeira a parecer incompleta acrescentando um tema aprovado que
    // ela não cobre: assim a segunda tentativa acontece e pode ser julgada.
    fs.writeFileSync(path.join(SCR, 'catalogo_temas.json'), JSON.stringify({
      temas: [...TEMAS, { id: 'T04', tema: 'Container Queries', sinonimos: [], nivel: 'basico', sugerido: true, origem: 'pesquisa', selecionado: true }]
    }), 'utf-8');

    const eventos = await sse(ag, '/api/plano-ensino');

    const done = eventos.find(e => e.type === 'done');
    expect(done.fullText).toContain('Grid');          // ficou a primeira
    expect(done.fullText).not.toBe('## Conteúdo\nApenas Flexbox.');
    expect(planoGravado()).toContain('Grid');
  });

  test('tema não aprovado não entra na conferência', async () => {
    const ag = await sessao();
    // "Sass" tem selecionado: false — não pode disparar nova tentativa.
    OpenAI.__setResponse('## Conteúdo\nFlexbox e Grid.');

    const eventos = await sse(ag, '/api/plano-ensino');

    expect(chamadas()).toHaveLength(1);
    expect(eventos.filter(e => e.type === 'warning')).toHaveLength(0);
  });
});
