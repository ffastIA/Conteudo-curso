'use strict';

/**
 * @file A extração da curadoria lê o texto que a pesquisa realmente gravou
 * (change objetivos-governam-o-conteudo, tarefa 6.7).
 *
 * `/api/search` grava cada achado como `{ tema, consultaId, eixo, resumo, fonteIds }`.
 * A extração lia `achado.texto` — campo que nunca existiu — e mandava ao modelo
 * `conteudo_pesquisa: ''`. Sem nada para analisar, o modelo inventava os tópicos a
 * partir do nome do curso e da própria persona ("especialista em design
 * instrucional"), com URLs de exemplo no lugar das fontes. Era a maior fonte de
 * ruído do catálogo: tópicos de outro assunto, com aparência de pesquisa.
 *
 * Duas garantias aqui: o texto gravado chega ao prompt, e um achado sem texto NÃO
 * vira chamada ao modelo — pedir extração de nada é pedir invenção.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'extracao-texto');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso de Alfa',
  publico: 'Iniciantes',
  carga: '20',
  duracao: '60',
  nivel: 'basico',
  objetivos: 'Conceitos de alfa',
  modalidade: 'online',
  proporcaoTeoricoPratico: '50% teórico / 50% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};

const TEXTO_C1 = 'ACHADO REAL DA PESQUISA: alfa é usado em tal contexto, segundo a fonte.';
const PESQUISA_META = {
  status: 'web', fonte: 'ia', modelo: 'gpt-4o', geradoEm: '2026-12-08T00:00:00.000Z',
  consultas: [{ id: 'c1', texto: 'foco 1' }, { id: 'c2', texto: 'foco 2' }],
  fontes: [{ id: 'f1', url: 'https://exemplo.org/a', titulo: 'A', dominio: 'exemplo.org', consultaId: 'c1' }],
  achados: [
    { tema: 'Mercado', consultaId: 'c1', eixo: 'conteudo', resumo: TEXTO_C1, fonteIds: ['f1'] },
    { tema: 'Referências didáticas', consultaId: 'c2', eixo: 'didatica', resumo: '', fonteIds: [] }
  ]
};
const TOPICOS = JSON.stringify({
  pesquisa_id: 'c1',
  topicos: [{ nome: 'Alfa', descricao: 'd', evidencia: 'e', url_fonte: 'https://exemplo.org/a', eixo: 'conteudo' }]
});

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
  OpenAI.__setResponder((params) => {
    const schema = params.response_format?.json_schema?.name;
    if (schema === 'temas_objetivos') return JSON.stringify({ assunto: 'alfa', temas: ['alfa'], divergencias: [] });
    if (schema === 'topicos') return TOPICOS;
    return 'mock response text';
  });
});

function parseSSE(body) {
  return String(body)
    .split('\n\n')
    .filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

async function extrair(ag) {
  const res = await ag.get('/api/curadoria/extrair').buffer(true).parse((r, cb) => {
    let data = '';
    r.on('data', c => { data += c.toString(); });
    r.on('end', () => cb(null, data));
  });
  return parseSSE(res.body);
}

async function sessaoComPesquisa() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'pesquisa.txt'), 'relatório da pesquisa', 'utf-8');
  fs.writeFileSync(path.join(SCR, 'pesquisa.json'), JSON.stringify(PESQUISA_META), 'utf-8');
  return ag;
}

// Prompts de extração enviados ao modelo (ignora a leitura dos temas e a pesquisa web).
const promptsDeExtracao = () => OpenAI.__getMock().mock.calls
  .map(c => c[0] || {})
  .filter(p => p.response_format?.json_schema?.name === 'topicos')
  .map(p => p.messages.map(m => m.content).join('\n'));

describe('GET /api/curadoria/extrair', () => {
  test('o texto gravado pela pesquisa chega ao prompt da extração', async () => {
    const ag = await sessaoComPesquisa();

    await extrair(ag);

    const daConsultaC1 = promptsDeExtracao().filter(p => p.includes('consulta "c1"'));
    expect(daConsultaC1).toHaveLength(1);
    expect(daConsultaC1[0]).toContain(TEXTO_C1);
    // e o prompt leva os objetivos e o eixo da consulta
    expect(daConsultaC1[0]).toContain('Conceitos de alfa');
    expect(daConsultaC1[0]).toContain('eixo "conteudo"');
  });

  test('achado sem texto não vira chamada ao modelo — nada é inventado', async () => {
    const ag = await sessaoComPesquisa();

    const eventos = await extrair(ag);

    expect(promptsDeExtracao().some(p => p.includes('consulta "c2"'))).toBe(false);
    const avisos = eventos.filter(e => e.type === 'progress' && /sem texto de pesquisa/.test(e.message || ''));
    expect(avisos).toHaveLength(1);
    expect(avisos[0].message).toContain('c2');
  });

  test('a consulta sem texto segue no arquivo, com lista vazia e o eixo preservado', async () => {
    const ag = await sessaoComPesquisa();

    await extrair(ag);

    const entradas = JSON.parse(fs.readFileSync(path.join(SCR, 'topicos_por_pesquisa.json'), 'utf-8'));
    const c2 = entradas.find(e => e.pesquisa_id === 'c2');
    expect(c2).toEqual({ pesquisa_id: 'c2', eixo: 'didatica', topicos: [] });
    const c1 = entradas.find(e => e.pesquisa_id === 'c1');
    expect(c1.eixo).toBe('conteudo');
    expect(c1.topicos).toHaveLength(1);
  });

  test('um achado no formato antigo (campo texto) continua sendo lido', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(path.join(SCR, 'pesquisa.txt'), 'relatório', 'utf-8');
    fs.writeFileSync(path.join(SCR, 'pesquisa.json'), JSON.stringify({
      ...PESQUISA_META,
      achados: [{ tema: 'Mercado', texto: 'TEXTO NO FORMATO ANTIGO', fonteIds: [] }]
    }), 'utf-8');

    await extrair(ag);

    expect(promptsDeExtracao()[0]).toContain('TEXTO NO FORMATO ANTIGO');
  });

  test('uma consulta por tema dos objetivos, identificada como c_obj1', async () => {
    const ag = await sessaoComPesquisa();

    await extrair(ag);

    const entradas = JSON.parse(fs.readFileSync(path.join(SCR, 'topicos_por_pesquisa.json'), 'utf-8'));
    const dosObjetivos = entradas.filter(e => String(e.pesquisa_id).startsWith('c_obj'));
    expect(dosObjetivos).toHaveLength(1);
    expect(dosObjetivos[0].eixo).toBe('conteudo');
    const focos = OpenAI.__getResponsesMock().mock.calls.map(c => JSON.stringify(c[0]));
    expect(focos.some(f => f.includes('alfa'))).toBe(true);
  });
});
