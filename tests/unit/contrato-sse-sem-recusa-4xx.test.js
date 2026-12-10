'use strict';

/**
 * @file Guarda do contrato SSE — change `recusa-sse-chega-ao-usuario`.
 *
 * `EventSource` não entrega o corpo de uma resposta não-200: um 400 chega ao
 * JavaScript como `onerror` sem dado nenhum, e a tela só sabe dizer "erro de
 * conexão". A capability `sse-error-contract` existe desde 2026 por causa
 * disso — e mesmo assim nove recusas em quatro rotas ficaram de fora dela sem
 * ninguém perceber, porque a conformidade dependia de lembrar.
 *
 * Por isso a verificação aqui é uma varredura do `server.js`, e não uma lista
 * de rotas: a rota nasce depois da lista, e a lista não acompanha.
 *
 * Limite declarado: o recorte é por linha de abertura de rota e por padrão de
 * texto. Uma recusa escrita de outra forma (`res.sendStatus`, `res.status().send`)
 * passa batido. Quem prova a mensagem de cada recusa é
 * tests/integration/recusa-sse-chega-ao-usuario.test.js.
 */

const fs = require('node:fs');
const path = require('node:path');

const SERVER = path.join(__dirname, '..', '..', 'server.js');

/**
 * Procura, em cada rota que abre stream SSE, recusa respondida como 4xx + JSON
 * antes de o stream abrir.
 * @param {string} fonte - Conteúdo de um arquivo de rotas Express.
 * @returns {Array<{rota: string, linha: number, trecho: string}>} Violações.
 * @example
 * recusas4xxAntesDoStream(fs.readFileSync('server.js', 'utf-8')); // => []
 */
function recusas4xxAntesDoStream(fonte) {
  const linhas = fonte.split(/\r?\n/);
  const rotas = [];
  let inicio = null;
  let nome = null;
  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(/^app\.(get|post)\('([^']+)'/);
    if (!m) continue;
    if (inicio !== null) rotas.push({ nome, inicio, fim: i - 1 });
    inicio = i;
    nome = `${m[1]} ${m[2]}`;
  }
  if (inicio !== null) rotas.push({ nome, inicio, fim: linhas.length - 1 });

  const achados = [];
  for (const r of rotas) {
    const corpo = linhas.slice(r.inicio, r.fim + 1);
    const abre = corpo.findIndex(l => /sseHeaders\(res\)/.test(l));
    if (abre < 0) continue; // rota não-SSE: 4xx + JSON é o contrato dela
    corpo.slice(0, abre).forEach((l, j) => {
      if (/res\.status\(\s*4\d\d\s*\)\.json/.test(l)) {
        achados.push({ rota: r.nome, linha: r.inicio + j + 1, trecho: l.trim() });
      }
    });
  }
  return achados;
}

describe('contrato SSE: recusa de pré-condição nunca é 4xx', () => {
  test('nenhuma rota do server.js recusa com 4xx antes de abrir o stream', () => {
    const achados = recusas4xxAntesDoStream(fs.readFileSync(SERVER, 'utf-8'));
    // A mensagem do erro nomeia rota e linha: quem quebrar o contrato descobre onde.
    expect(achados.map(a => `${a.rota} (linha ${a.linha}): ${a.trecho}`)).toEqual([]);
  });

  test('acusa a recusa 4xx escrita antes do sseHeaders, nomeando rota e linha', () => {
    const fonte = [
      "app.get('/api/exemplo', async (req, res) => {",
      "  if (!pronto) {",
      "    return res.status(400).json({ error: 'Faça a etapa anterior.' });",
      '  }',
      '  sseHeaders(res);',
      '});'
    ].join('\n');

    expect(recusas4xxAntesDoStream(fonte)).toEqual([
      { rota: 'get /api/exemplo', linha: 3, trecho: "return res.status(400).json({ error: 'Faça a etapa anterior.' });" }
    ]);
  });

  test('aceita a mesma recusa escrita com sseError', () => {
    const fonte = [
      "app.get('/api/exemplo', async (req, res) => {",
      "  if (!pronto) return sseError(res, 'Faça a etapa anterior.');",
      '  sseHeaders(res);',
      '});'
    ].join('\n');

    expect(recusas4xxAntesDoStream(fonte)).toEqual([]);
  });

  test('não acusa rota que nunca abre stream — ali 4xx + JSON é o contrato', () => {
    const fonte = [
      "app.post('/api/config', (req, res) => {",
      "  if (!req.body.nome) return res.status(400).json({ error: 'nome obrigatório' });",
      '  res.json({ ok: true });',
      '});'
    ].join('\n');

    expect(recusas4xxAntesDoStream(fonte)).toEqual([]);
  });
});
