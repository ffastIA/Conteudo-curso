'use strict';

/**
 * @file Estimativa das Etapas 2 e 2.5 na interface.
 *
 * Sem jsdom (ver `tests/unit/exemplos-controle-ui.test.js`), a fiação é conferida
 * no fonte e a LÓGICA que decide o texto é extraída e executada de verdade. O que
 * precisa ficar preso aqui não é o layout: é que as duas etapas sejam perguntadas
 * ao servidor, que a confirmação de saldo venha antes de acender a tela, e que a
 * curadoria sem pesquisa diga por quê em vez de ficar muda.
 */

const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');
const HTML = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf-8');

/** Corpo de uma função/handler a partir de uma âncora, até o fecho de coluna zero. */
function trecho(ancora) {
  const ini = APP.indexOf(ancora);
  if (ini < 0) throw new Error(`âncora não encontrada em app.js: ${ancora}`);
  const fim = APP.indexOf('\n}', ini);
  return APP.slice(ini, fim + 2);
}

/** A tabela ESTIMATIVAS, avaliada de verdade. */
function lerTabela() {
  const ini = APP.indexOf('const ESTIMATIVAS = [');
  const fim = APP.indexOf('];', ini);
  // eslint-disable-next-line no-new-func
  return new Function(`return ${APP.slice(ini + 'const ESTIMATIVAS = '.length, fim + 1)};`)();
}

describe('as duas etapas entram na tabela de estimativas', () => {
  const tabela = lerTabela();
  const porEtapa = Object.fromEntries(tabela.map(l => [l[0], l]));

  test('pesquisa-curso e curadoria estão lá', () => {
    expect(Object.keys(porEtapa)).toEqual(expect.arrayContaining(['pesquisa-curso', 'curadoria']));
  });

  test('cada linha aponta um elemento que existe no HTML', () => {
    for (const [, id] of tabela) expect(HTML).toContain(`id="${id}"`);
  });

  test('o elemento de cada etapa nova fica na seção daquela etapa', () => {
    const secaoDe = (id) => {
      const ate = HTML.slice(0, HTML.indexOf(`id="${id}"`));
      return [...ate.matchAll(/id="step(\d+)"/g)].pop()?.[1];
    };
    expect(secaoDe('estimativaPesquisaCurso')).toBe('2');
    expect(secaoDe('estimativaCuradoria')).toBe('25');
  });
});

describe('o portão de atualização', () => {
  const steps = (() => {
    const m = APP.match(/const STEPS_COM_ESTIMATIVA = new Set\(\[([^\]]*)\]\)/);
    return m[1].split(',').map(s => Number(s.trim()));
  })();

  // `n >= 5` pegava a Etapa 2.5 por acidente (25 ≥ 5) e deixava a Etapa 2 fora.
  test('inclui a Etapa 2, que a comparação numérica antiga deixava de fora', () => {
    expect(steps).toContain(2);
  });

  test('inclui a Etapa 2.5 por decisão, não por acidente aritmético', () => {
    expect(steps).toContain(25);
    expect(APP).not.toMatch(/if \(n >= 5\) atualizarEstimativas\(\)/);
  });

  test('toda seção com elemento de estimativa tem o seu step no portão', () => {
    for (const [, id] of lerTabela()) {
      const ate = HTML.slice(0, HTML.indexOf(`id="${id}"`));
      const step = Number([...ate.matchAll(/id="step(\d+)"/g)].pop()[1]);
      expect(steps).toContain(step);
    }
  });
});

describe('zero unidades é resposta, não silêncio', () => {
  const linha = lerTabela().find(l => l[0] === 'curadoria');

  test('a curadoria traz um aviso para o caso de zero', () => {
    expect(typeof linha[3]).toBe('string');
    expect(linha[3]).toMatch(/Etapa 2/);
  });

  test('o aviso é usado antes do ramo que apaga o texto', () => {
    const corpo = trecho('async function atualizarEstimativas()');
    const usoDoAviso = corpo.indexOf('avisoZero');
    const ramoQueApaga = corpo.indexOf("if (!r.ok || !e.unidades)");
    expect(usoDoAviso).toBeGreaterThan(-1);
    expect(usoDoAviso).toBeLessThan(ramoQueApaga);
  });

  test('etapa sem aviso continua apagando o texto, como antes', () => {
    expect(lerTabela().find(l => l[0] === 'conteudo')[3]).toBeUndefined();
  });
});

describe('confirmação de saldo nas duas etapas', () => {
  test('a Etapa 2 confirma antes de qualquer toque na tela', () => {
    const corpo = trecho('async function executarPesquisa(');
    const confirma = corpo.indexOf("confirmarEstimativa('pesquisa-curso')");
    expect(confirma).toBeGreaterThan(-1);
    // initLog e display acendem a etapa: perguntar depois deixaria a tela
    // dizendo que começou algo que o usuário cancelou.
    for (const efeito of ['initLog(', "style.display = 'block'", '.disabled = true']) {
      const i = corpo.indexOf(efeito);
      if (i > -1) expect(confirma).toBeLessThan(i);
    }
  });

  test('a Etapa 2.5 confirma antes de acender o log e travar os botões', () => {
    const corpo = trecho("document.getElementById('btnGerarCatalogo').addEventListener(");
    const confirma = corpo.indexOf("confirmarEstimativa('curadoria')");
    expect(confirma).toBeGreaterThan(-1);
    expect(confirma).toBeLessThan(corpo.indexOf('initLog('));
    expect(confirma).toBeLessThan(corpo.indexOf('.disabled = true'));
  });

  test('regenerar o catálogo também confirma: gasta igual', () => {
    const corpo = trecho("document.getElementById('btnRegenerarCatalogo').addEventListener(");
    expect(corpo).toContain("confirmarEstimativa('curadoria')");
  });

  test('cancelar interrompe: a confirmação é guardada por return', () => {
    for (const ancora of ['async function executarPesquisa(',
      "document.getElementById('btnGerarCatalogo').addEventListener("]) {
      expect(trecho(ancora)).toMatch(/if \(!\(await confirmarEstimativa\([^)]*\)\)\) return;/);
    }
  });

  test('quem espera a confirmação é async', () => {
    expect(APP).toMatch(/async function executarPesquisa\(/);
    expect(trecho("document.getElementById('btnGerarCatalogo').addEventListener(")).toMatch(/async \(\) =>/);
  });
});
