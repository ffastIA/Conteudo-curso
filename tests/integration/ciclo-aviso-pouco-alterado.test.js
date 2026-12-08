'use strict';

/**
 * @module ciclo-aviso-pouco-alterado.test
 * Efeito visível da change `deteccao-de-mudanca-no-ciclo` (plano 017): o aviso
 * "conteúdo pouco alterado" da Etapa 6.
 *
 * Cobre os DOIS sentidos, porque a correção muda quais aulas disparam o aviso:
 * uma aula genuinamente pouco alterada continua avisando, e uma aula reescrita
 * por inteiro com a introdução intacta deixa de avisar. Testar só o segundo
 * deixaria passar uma correção que simplesmente desligou o aviso.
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

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-aviso-ciclo');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso Aviso Ciclo',
  publico: 'Desenvolvedores júnior',
  carga: '1',
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};
const AULAS = [{ titulo: 'Variáveis', modulo: 'Fundamentos', objetivos: 'declarar variáveis' }];

// Introdução longa o bastante para ocupar sozinha a amostra padrão de 120 palavras.
const INTRO = Array.from({ length: 130 }, (_, i) => `introducao${i}`).join(' ');
const CORPO_ORIGINAL = Array.from({ length: 300 }, (_, i) => `original${i}`).join(' ');
const CORPO_REESCRITO = Array.from({ length: 300 }, (_, i) => `reescrito${i}`).join(' ');
const MELHORIAS = '\n\n### Melhorias Aplicadas\n- Exemplos ampliados (item 1).';

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  // A fixture prepara UMA resposta do mock por aula. O que está sob teste é a
  // métrica do ciclo (Etapa 6), que não depende do modo de geração.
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

/** Curso de 1 aula, cujo conteúdo é `INTRO` + `CORPO_ORIGINAL`. */
async function cursoComUmaAula() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'catalogo_temas.json'), JSON.stringify({
    temas: [{ id: 'T01', tema: 'Tema', sinonimos: [], fontes: ['c1'], frequencia: 1, nivel: 'basico', sugerido: true, justificativa: 'x', origem: 'pesquisa', selecionado: true }]
  }), 'utf-8');

  OpenAI.__setResponder((p) => (p.response_format ? JSON.stringify({ aulas: AULAS }) : 'Plano da aula 1.'));
  await sse(ag, '/api/plano-aula');

  OpenAI.__reset();
  OpenAI.__setResponder(() => `${INTRO} ${CORPO_ORIGINAL}`);
  await sse(ag, '/api/conteudo');
  OpenAI.__reset();
  return ag;
}

/**
 * Roda o ciclo de melhorias devolvendo `novoTexto` e devolve os eventos SSE.
 *
 * Usa a seção estruturada com o marcador `[user]`: nela o gate de score é
 * desativado, e o juiz não é invocado. Sem isso o julgamento falharia (o mock
 * devolveria o texto da aula onde se espera o JSON do score), a aula seria
 * descartada antes da métrica, e o teste passaria sem nunca exercitar a
 * similaridade — exatamente o falso verde que ele existe para evitar.
 */
async function cicloCom(ag, novoTexto) {
  mammoth.extractRawText.mockResolvedValue({
    value: 'Melhorias a serem Aplicadas\n\nAula 01\nAmpliar os exemplos\n[user]\n\n'
  });
  const up = await ag.post('/api/aplicar-melhorias')
    .attach('arquivo', Buffer.from('fake'), 'revisao.docx');
  expect(up.status).toBe(200);
  expect(up.body.modoLegado).toBe(false);

  OpenAI.__setResponder(() => novoTexto + MELHORIAS);
  return sse(ag, '/api/aplicar-melhorias/confirmar');
}

const avisoPoucoAlterado = (eventos) => eventos.find(e =>
  e.type === 'progress' && /pouco alterado/i.test(e.message || ''));

describe('aviso de "conteúdo pouco alterado" na Etapa 6', () => {
  test('aula reescrita por inteiro com a introdução intacta NÃO é relatada como pouco alterada', async () => {
    const ag = await cursoComUmaAula();
    // A introdução sozinha preenche a amostra de 120 palavras: com a medida
    // antiga, esta aula media ≈ 1,00 e disparava o aviso apesar da reescrita.
    const eventos = await cicloCom(ag, `${INTRO} ${CORPO_REESCRITO}`);

    expect(eventos.find(e => e.type === 'error')).toBeUndefined();
    expect(avisoPoucoAlterado(eventos)).toBeUndefined();
  });

  test('aula de fato quase idêntica CONTINUA sendo relatada como pouco alterada', async () => {
    const ag = await cursoComUmaAula();
    // Mesma introdução e mesmo corpo, com um acréscimo mínimo no fim.
    const eventos = await cicloCom(ag, `${INTRO} ${CORPO_ORIGINAL} acrescimo minimo`);

    expect(eventos.find(e => e.type === 'error')).toBeUndefined();
    expect(avisoPoucoAlterado(eventos)).toBeDefined();
  });
});
