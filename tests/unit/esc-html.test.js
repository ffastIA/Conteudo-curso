'use strict';

/**
 * @module esc-html.test
 * Testa `escHtml`, o escapador de HTML do frontend. A função é recortada do
 * próprio `public/app.js` — que o navegador carrega sem módulos e sem build —
 * para que o teste não vire uma cópia que envelhece sozinha (mesma técnica de
 * `tests/unit/reconexao-sse.test.js`).
 *
 * O que está em jogo: os valores que passam por `escHtml` são interpolados
 * dentro de atributos delimitados por aspas duplas, e vêm do modelo a partir de
 * resultados de busca na web. Uma aspa não escapada fecha o atributo e permite
 * introduzir um handler de evento na mesma origem que guarda o cookie de sessão.
 */

const fs = require('fs');
const path = require('path');

const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'app.js'), 'utf-8');

/**
 * Recorta o código de uma função de topo de `public/app.js` (da declaração até a
 * primeira chave de fechamento na coluna 0).
 * @param {string} nome - Nome da função.
 * @returns {string} Código-fonte da função.
 */
function recortarFuncao(nome) {
  const re = new RegExp(`^function ${nome}\\([\\s\\S]*?^}`, 'm');
  const achado = FONTE.match(re);
  if (!achado) throw new Error(`função ${nome} não encontrada em public/app.js`);
  return achado[0];
}

const { escHtml } = new Function(`${recortarFuncao('escHtml')}
   return { escHtml };`)();

describe('escHtml', () => {
  test('escapa aspas duplas — o valor é interpolado dentro de atributos', () => {
    expect(escHtml('a" onerror="x')).not.toContain('"');
    expect(escHtml('a" onerror="x')).toBe('a&quot; onerror=&quot;x');
  });

  test('escapa aspas simples', () => {
    expect(escHtml("a' b")).not.toContain("'");
  });

  test('escapa & < > como antes', () => {
    expect(escHtml('<a & b>')).toBe('&lt;a &amp; b&gt;');
  });

  test('o ampersand é escapado primeiro, sem duplicar entidades', () => {
    expect(escHtml('&lt;')).toBe('&amp;lt;');
  });

  test('não quebra com undefined, null ou número', () => {
    expect(escHtml(undefined)).toBe('');
    expect(escHtml(null)).toBe('');
    expect(escHtml(42)).toBe('42');
  });
});

describe('os três escapadores do projeto continuam equivalentes', () => {
  // escHtml (public/app.js), esc (public/markdown.js) e orcEsc (public/orcamento.js)
  // escapam os mesmos caracteres. Se um divergir de novo, é por aqui que se descobre.
  const PERIGOSOS = '& < > " \'';

  test('markdown.js e orcamento.js escapam ao menos & < > e aspas duplas', () => {
    const esperado = ['&amp;', '&lt;', '&gt;', '&quot;'];
    for (const arquivo of ['markdown.js', 'orcamento.js']) {
      const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', arquivo), 'utf-8');
      for (const ent of esperado) {
        expect(`${arquivo}: ${ent} ${src.includes(ent)}`).toBe(`${arquivo}: ${ent} true`);
      }
    }
  });

  test('escHtml cobre todos os caracteres perigosos', () => {
    expect(escHtml(PERIGOSOS)).toBe('&amp; &lt; &gt; &quot; &#39;');
  });
});
