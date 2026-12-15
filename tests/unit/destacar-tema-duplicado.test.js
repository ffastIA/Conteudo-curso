'use strict';

/**
 * @file Realce da linha do tema já existente ao recusar a pesquisa complementar
 * (change destacar-tema-duplicado).
 *
 * O servidor sempre devolveu o tema inteiro na recusa por duplicata —
 * `sseError(..., { status: 409, tema: duplicata })` —, e a tabela sempre
 * identificou cada linha por `tr[data-id]`. A tela, porém, só escrevia "já
 * existe": achar o tema numa tabela de dezenas de linhas ficava com o usuário.
 * Duas specs discordavam sobre isso, uma mandando destacar a linha e a outra
 * mandando recusar com 409; estes testes travam as duas coisas juntas.
 *
 * Limite declarado: teste estático sobre `public/app.js` e `public/style.css`,
 * como os demais testes de interface deste repositório. O que se prova é que o
 * ramo do 409 procura a linha pelo `id` que veio no evento, rola até ela, aplica
 * a classe e a remove depois — não que o navegador role de fato.
 */

const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');
const CSS = fs.readFileSync(path.join(raiz, 'public', 'style.css'), 'utf-8');

/** Corpo da função `realcarTema`, para asserções sobre o que ela faz. */
function corpoDeRealcarTema() {
  const ini = APP.indexOf('function realcarTema(');
  expect(ini).toBeGreaterThan(-1);
  const fim = APP.indexOf('\n}\n', ini);
  expect(fim).toBeGreaterThan(ini);
  return APP.slice(ini, fim);
}

describe('o ramo do 409 aponta a linha do tema existente', () => {
  test('o handler da pesquisa complementar chama o realce com o id vindo do evento', () => {
    // O id tem de vir do evento (`msg.tema.id`), e não do nome digitado nem de
    // um índice de linha: é o servidor que sabe qual entrada do catálogo casou.
    expect(APP).toContain('realcarTema(msg.tema?.id)');
  });

  test('o realce acontece no mesmo ramo em que a mensagem de duplicata é escrita', () => {
    const ini = APP.indexOf("if (msg.status === 409)");
    expect(ini).toBeGreaterThan(-1);
    const ramo = APP.slice(ini, APP.indexOf('} else {', ini));
    expect(ramo).toContain('Tema já existe no catálogo');
    expect(ramo).toContain('realcarTema(');
  });

  test('a linha é procurada por `data-id` dentro do corpo do catálogo', () => {
    const corpo = corpoDeRealcarTema();
    expect(corpo).toMatch(/#tbodyCatalogo tr\[data-id=/);
    expect(corpo).toContain('CSS.escape(id)');
  });

  test('a tela rola até a linha encontrada', () => {
    expect(corpoDeRealcarTema()).toContain('scrollIntoView(');
  });

  test('a linha recebe a classe de realce', () => {
    expect(corpoDeRealcarTema()).toContain("classList.add('tema-realcado')");
  });

  test('o realce é removido depois, e não fica preso na linha', () => {
    const corpo = corpoDeRealcarTema();
    expect(corpo).toMatch(/setTimeout\(.*classList\.remove\('tema-realcado'\)/);
    expect(corpo).toContain('REALCE_TEMA_MS');
  });

  test('id ausente ou linha inexistente não quebram o handler', () => {
    const corpo = corpoDeRealcarTema();
    expect(corpo).toContain('if (!id) return false');
    expect(corpo).toContain('if (!tr) return false');
  });
});

describe('a classe de realce existe no CSS, não no script', () => {
  test('`.tema-realcado` está definida em style.css', () => {
    expect(CSS).toContain('.tema-realcado');
  });

  test('a animação do realce está no CSS', () => {
    expect(CSS).toMatch(/@keyframes\s+realce-tema/);
  });

  test('o script não aplica o realce por estilo inline', () => {
    // A CSP do projeto barra estilo inline; o realce tem de sair da classe.
    expect(corpoDeRealcarTema()).not.toMatch(/style\.background/);
  });
});

describe('a duração do script e a do CSS falam da mesma coisa', () => {
  test('a constante do script é declarada junto da classe que ela espelha', () => {
    expect(APP).toMatch(/REALCE_TEMA_MS\s*=\s*\d+/);
    // O comentário da constante aponta para a classe, para que mexer numa
    // lembre da outra.
    const ini = APP.indexOf('REALCE_TEMA_MS');
    expect(APP.slice(Math.max(0, ini - 200), ini)).toContain('tema-realcado');
  });
});
