'use strict';

/**
 * @file O catálogo exibido é o do projeto carregado — change
 * `recusa-sse-chega-ao-usuario`.
 *
 * `carregarProjetoPorPasta` só acrescentava: restaurava o catálogo quando o
 * projeto tinha um e não fazia nada quando não tinha. Carregar um projeto novo
 * numa página que mostrava outro deixava na tela o catálogo do anterior,
 * clicável, sobre uma sessão que já era de outro projeto — foi assim que, em
 * 10/12/2026, um pedido de tema complementar saiu contra um catálogo que não
 * existia mais em disco.
 *
 * Sem jsdom (suíte em `testEnvironment: 'node'`), as funções são recortadas de
 * `app.js` e executadas contra um DOM mínimo; a fiação do `else` é conferida no
 * fonte, como nos demais testes de UI do projeto.
 */

const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');

/** Extrai o fonte de uma função declarada no topo de `app.js`. */
function fonteDe(nome) {
  let ini = APP.indexOf(`function ${nome}(`);
  expect(ini).toBeGreaterThan(-1);
  if (APP.slice(ini - 6, ini) === 'async ') ini -= 6;
  return APP.slice(ini, APP.indexOf('\n}', ini) + 2);
}

/** DOM mínimo: só os elementos que as funções sob teste tocam. */
function montarDom() {
  const elementos = {
    tbodyCatalogo: { innerHTML: '<tr data-id="T01"></tr>' },
    catalogoCard: { style: { display: 'block' } },
    btnRegenerarCatalogo: { style: { display: '' } },
    avisoTemasMudaram: { style: { display: 'block' } }
  };
  const pills = { 25: { classList: new Set() } };
  return {
    elementos,
    pills,
    document: {
      getElementById: (id) => elementos[id] || null,
      querySelector: (sel) => {
        const m = sel.match(/data-step="(\d+)"/);
        const pill = m && pills[m[1]];
        if (!pill) return null;
        return { classList: { add: (c) => pill.classList.add(c), remove: (c) => pill.classList.delete(c) } };
      }
    }
  };
}

/** Monta o módulo com `catalogoLocal`/`temasConfirmados` reais e `state` mínimo. */
function carregar(dom, catalogo = { T01: { selecionado: true, nivel: 'basico' } }, confirmados = new Set(['T01'])) {
  const fontes = ['markDone', 'unmarkDone', 'limparCatalogoDaTela'].map(fonteDe).join('\n');
  const corpo = `
    let catalogoLocal = catalogoInicial;
    let temasConfirmados = confirmadosInicial;
    ${fontes}
    return {
      markDone, unmarkDone, limparCatalogoDaTela,
      get catalogoLocal() { return catalogoLocal; },
      get temasConfirmados() { return temasConfirmados; }
    };`;
  // eslint-disable-next-line no-new-func
  return new Function('document', 'state', 'atualizarBotoesDependentesDaEtapa5',
    'catalogoInicial', 'confirmadosInicial', corpo)(
    dom.document, dom.state, () => {}, catalogo, confirmados);
}

describe('limparCatalogoDaTela', () => {
  test('apaga tabela, cartão, botão de regerar e a seleção em memória', () => {
    const dom = montarDom();
    dom.state = { doneSteps: new Set([1, 2, 25]) };
    dom.pills[25].classList.add('done');
    const app = carregar(dom);

    app.limparCatalogoDaTela();

    expect(dom.elementos.tbodyCatalogo.innerHTML).toBe('');
    expect(dom.elementos.catalogoCard.style.display).toBe('none');
    expect(dom.elementos.btnRegenerarCatalogo.style.display).toBe('none');
    expect(app.catalogoLocal).toEqual({});
  });

  test('a Etapa 2.5 deixa de constar como concluída', () => {
    const dom = montarDom();
    dom.state = { doneSteps: new Set([25]) };
    dom.pills[25].classList.add('done');
    const app = carregar(dom);

    app.limparCatalogoDaTela();

    expect(dom.state.doneSteps.has(25)).toBe(false);
    expect(dom.pills[25].classList.has('done')).toBe(false);
  });

  test('esquece a última confirmação, que é de outro projeto', () => {
    // Mantida, ela faria a primeira confirmação do projeto novo acusar que o
    // plano de ensino envelheceu, comparando seleções de cursos diferentes.
    const dom = montarDom();
    dom.state = { doneSteps: new Set() };
    const app = carregar(dom);

    app.limparCatalogoDaTela();

    expect(app.temasConfirmados).toBeNull();
  });

  test('não quebra quando a página não tem os elementos do catálogo', () => {
    const dom = montarDom();
    dom.state = { doneSteps: new Set() };
    // Trocar `dom.elementos` não bastaria: `getElementById` fecha sobre a lista
    // criada em `montarDom`, e o teste passaria sem exercitar nada.
    dom.document.getElementById = () => null;
    const app = carregar(dom);

    expect(() => app.limparCatalogoDaTela()).not.toThrow();
  });
});

describe('unmarkDone', () => {
  test('desfaz markDone na mesma etapa', () => {
    const dom = montarDom();
    dom.state = { doneSteps: new Set() };
    const app = carregar(dom);

    app.markDone(25);
    expect(dom.state.doneSteps.has(25)).toBe(true);
    expect(dom.pills[25].classList.has('done')).toBe(true);

    app.unmarkDone(25);
    expect(dom.state.doneSteps.has(25)).toBe(false);
    expect(dom.pills[25].classList.has('done')).toBe(false);
  });
});

describe('fiação no carregamento do projeto', () => {
  test('o ramo sem catálogo chama limparCatalogoDaTela', () => {
    const ini = APP.indexOf('if (data.catalogoTemas?.temas?.length) {');
    expect(ini).toBeGreaterThan(-1);
    const bloco = APP.slice(ini, ini + 1400);

    expect(bloco).toMatch(/\}\s*else\s*\{[\s\S]*limparCatalogoDaTela\(\)/);
  });

  test('o ramo com catálogo continua renderizando e marcando a Etapa 2.5', () => {
    const ini = APP.indexOf('if (data.catalogoTemas?.temas?.length) {');
    const bloco = APP.slice(ini, ini + 1400);

    expect(bloco).toMatch(/renderizarCatalogo\(data\.catalogoTemas\)/);
    expect(bloco).toMatch(/markDone\(25\)/);
  });
});
