'use strict';

/**
 * @file CSP e ações sem handler inline (plano 032).
 *
 * As duas metades são inseparáveis: a CSP com `script-src 'self'` só vale alguma
 * coisa se não houver `onclick=` no HTML, e tirar os `onclick=` só é seguro se
 * todo `data-acao` tiver destino no mapa `ACOES`.
 *
 * Limite declarado: sem ferramenta de DOM nenhum teste aqui prova que um clique
 * real dispara a ação. O caso do mapa prova que o nome existe — não que o
 * elemento é clicável.
 */

jest.mock('openai');
jest.mock('mammoth');

const request = require('supertest');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf-8');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');
const app = require(path.join(raiz, 'server'));

/** Nomes declarados no mapa `ACOES` de `public/app.js`. */
function chavesDeAcoes() {
  const ini = APP.indexOf('const ACOES = {');
  expect(ini).toBeGreaterThan(-1);
  const corpo = APP.slice(APP.indexOf('{', ini) + 1, APP.indexOf('\n};', ini));
  return corpo.split(',')
    .map(parte => parte.split(':')[0].trim())
    .filter(nome => /^[A-Za-z_$][\w$]*$/.test(nome));
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

describe('nenhum handler inline sobrou', () => {
  test('public/index.html não tem atributo on*=', () => {
    const achados = [...HTML.matchAll(/\son[a-z]+\s*=\s*"/g)].map(m => m[0].trim());
    expect(achados).toEqual([]);
  });

  test('public/app.js não gera handler inline por innerHTML', () => {
    // As ocorrências em comentário de JSDoc (escHtml) não contam: são exemplo
    // do ataque que a função previne, não handler.
    const semComentarios = APP.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(semComentarios).not.toMatch(/\son(click|error|load|change|input|submit)\s*=\s*["']/);
  });
});

// O risco real desta conversão é o botão morto e silencioso: um `data-acao`
// escrito errado não dá erro nenhum, só deixa de funcionar.
describe('todo data-acao tem destino no mapa ACOES', () => {
  test('as ações do HTML existem em app.js', () => {
    const usadas = [...new Set([...HTML.matchAll(/data-acao="([^"]+)"/g)].map(m => m[1]))];
    expect(usadas.length).toBeGreaterThan(0);

    const declaradas = chavesDeAcoes();
    const orfas = usadas.filter(a => !declaradas.includes(a));
    expect(orfas).toEqual([]);
  });

  test('toda ação do mapa está definida em app.js', () => {
    const declaradas = chavesDeAcoes();
    expect(declaradas.length).toBeGreaterThan(0);

    // Uma função que some (foi o que houve com exportDocx e copyResult no
    // commit 6a2470d) derruba o arquivo inteiro ao montar o mapa.
    const semDefinicao = declaradas.filter(nome =>
      !new RegExp(`(?:^|\\n)(?:async )?function ${nome}\\(`).test(APP));
    expect(semDefinicao).toEqual([]);
  });
});

describe('a resposta traz os headers defensivos', () => {
  test('GET / emite CSP com script-src self e sem unsafe-inline', async () => {
    const r = await request(app).get('/');
    const csp = r.headers['content-security-policy'];
    expect(csp).toBeDefined();

    const scriptSrc = csp.split(';').map(s => s.trim()).find(d => d.startsWith('script-src'));
    expect(scriptSrc).toBe("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");

    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
  });
});
