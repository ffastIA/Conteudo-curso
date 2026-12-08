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

const { escHtml, urlSegura } = new Function(`${recortarFuncao('escHtml')}
   ${recortarFuncao('urlSegura')}
   return { escHtml, urlSegura };`)();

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

/**
 * Recorta e executa uma arrow function de uma linha (`const nome = (x) => …;`)
 * de um arquivo de `public/`.
 *
 * A versão anterior deste teste só perguntava se a string `&quot;` aparecia no
 * arquivo-fonte. Isso ficou verde com os três escapadores já divergentes, e
 * ficaria verde com a função inteira apagada — bastava um `@example` de JSDoc
 * mencionar a entidade. Executar é a única forma de comparar comportamento.
 * @param {string} arquivo - Nome do arquivo em `public/` (ex.: `markdown.js`).
 * @param {string} nome - Nome da constante que recebe a arrow function.
 * @returns {Function} A função, pronta para ser chamada.
 */
function recortarArrow(arquivo, nome) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', arquivo), 'utf-8');
  const achado = src.match(new RegExp(`const ${nome} = \\([\\s\\S]*?;$`, 'm'));
  if (!achado) throw new Error(`${nome} não encontrada em public/${arquivo}`);
  return new Function(`${achado[0]}\n   return ${nome};`)();
}

describe('os três escapadores do projeto continuam equivalentes', () => {
  // escHtml (public/app.js), esc (public/markdown.js) e orcEsc (public/orcamento.js)
  // escapam os mesmos caracteres. Se um divergir de novo, é por aqui que se descobre.
  const PERIGOSOS = '& < > " \'';
  const esc = recortarArrow('markdown.js', 'esc');
  const orcEsc = recortarArrow('orcamento.js', 'orcEsc');

  test('escHtml cobre todos os caracteres perigosos', () => {
    expect(escHtml(PERIGOSOS)).toBe('&amp; &lt; &gt; &quot; &#39;');
  });

  // A invariante que o JSDoc de `escHtml` promete, agora executada. O apóstrofo
  // é o que divergia: só `escHtml` o escapava, e hoje só não dói porque todo
  // atributo interpolado nesses dois arquivos usa aspas duplas.
  test('os três produzem saída idêntica para os caracteres perigosos', () => {
    expect({ esc: esc(PERIGOSOS), orcEsc: orcEsc(PERIGOSOS) })
      .toEqual({ esc: escHtml(PERIGOSOS), orcEsc: escHtml(PERIGOSOS) });
  });

  // `esc` fazia `String(t)` e `orcEsc` fazia `String(s ?? '')`: os dois também
  // divergiam entre si, e `esc(null)` devolvia a string "null" dentro do HTML.
  test('os três tratam null e undefined do mesmo jeito', () => {
    for (const v of [null, undefined]) {
      expect({ v: String(v), esc: esc(v), orcEsc: orcEsc(v) })
        .toEqual({ v: String(v), esc: escHtml(v), orcEsc: escHtml(v) });
    }
  });
});

describe('urlSegura', () => {
  // `escHtml` fecha o atributo, mas não decide o esquema: `javascript:alert(1)`
  // escapado continua sendo um link clicável na mesma origem que guarda o
  // cookie de sessão. São problemas diferentes, e por isso o sink do painel de
  // fontes aplica os dois.
  test('deixa passar http e https, em qualquer caixa', () => {
    for (const u of ['https://exemplo.com', 'http://exemplo.com/a?b=1', 'HTTPS://EXEMPLO.COM']) {
      expect(urlSegura(u)).toBe(u);
    }
  });

  test('bloqueia todo o resto', () => {
    for (const u of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>x</script>',
      'vbscript:msgbox', '/relativa', 'exemplo.com', '', null, undefined]) {
      expect(`${String(u)} => ${urlSegura(u)}`).toBe(`${String(u)} => #`);
    }
  });
});

describe('o painel de fontes não chama domínio de terceiro', () => {
  // Aqui a asserção de texto é legítima: o que se quer provar É a ausência da
  // string. A versão anterior buscava um favicon de 16px em
  // google.com/s2/favicons, uma requisição por fonte — ou seja, mandava ao
  // Google a sequência de domínios pesquisados, que é o tema do curso em
  // elaboração. Era a única requisição a terceiro da interface.
  test('public/app.js não busca favicon no Google', () => {
    // Comentários fora antes de buscar: o comentário que explica POR QUE o
    // favicon saiu cita o endereço, e seria absurdo que registrar o motivo
    // derrubasse o teste. O que se afirma aqui é que nenhum CÓDIGO chama o
    // domínio.
    const semComentarios = FONTE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(semComentarios).not.toContain('s2/favicons');
    expect(semComentarios).not.toContain('google.com');
  });
});
