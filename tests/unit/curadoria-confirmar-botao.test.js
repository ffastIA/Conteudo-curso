'use strict';

/**
 * @file Estado do botão "Confirmar Temas selecionados" (Etapa 2.5) e aviso de
 * plano de ensino desatualizado — change `reconfirmar-temas-sem-nova-pesquisa`.
 *
 * O projeto não tem jsdom e a suíte roda em `testEnvironment: 'node'` (ver
 * tests/unit/exemplos-controle-ui.test.js), então as funções são extraídas de
 * `app.js` e executadas contra um DOM mínimo. O que está sob teste é
 * comportamento, não texto: o botão travava para sempre depois de uma
 * confirmação bem-sucedida, e quem voltava à Etapa 2.5 para ajustar os temas só
 * saía de lá refazendo a consolidação, que é pesquisa web paga.
 *
 * Limite declarado: sem ferramenta de DOM, nenhum teste aqui prova que um clique
 * real no checkbox dispara `liberarConfirmacaoDeTemas` — a fiação de eventos de
 * `app.js` continua sem cobertura. A presença dessa fiação é conferida no fonte.
 */

const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');
const HTML = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf-8');

/**
 * Extrai o fonte de uma função declarada no topo de `app.js`.
 * Recua sobre um `async ` à frente: sem isso `confirmarTemas` sai sem o `async`
 * e o `await` do corpo deixa de ser válido.
 */
function fonteDe(nome) {
  let ini = APP.indexOf(`function ${nome}(`);
  expect(ini).toBeGreaterThan(-1);
  if (APP.slice(ini - 6, ini) === 'async ') ini -= 6;
  return APP.slice(ini, APP.indexOf('\n}', ini) + 2);
}

/** DOM mínimo: só os elementos que as funções sob teste tocam. */
function montarDom() {
  const elementos = {
    btnConfirmarTemas: { disabled: true },
    alertaCuradoria: { style: { display: 'none' }, textContent: '' },
    avisoTemasMudaram: { style: { display: 'none' }, textContent: '' }
  };
  return { elementos, document: { getElementById: (id) => elementos[id] || null } };
}

/**
 * Monta o módulo sob teste com `catalogoLocal` e `temasConfirmados` reais
 * (declarados no escopo gerado), para que a reatribuição feita dentro de
 * `avisarSePlanoDeEnsinoEnvelheceu` seja observável.
 */
function carregar(dom, catalogo = {}, confirmados = null) {
  const fontes = ['liberarConfirmacaoDeTemas', 'idsSelecionadosDaCuradoria',
    'avisarSePlanoDeEnsinoEnvelheceu', 'confirmarTemas'].map(fonteDe).join('\n');
  const corpo = `
    let catalogoLocal = catalogoInicial;
    let temasConfirmados = confirmadosInicial;
    ${fontes}
    return {
      liberarConfirmacaoDeTemas, idsSelecionadosDaCuradoria,
      avisarSePlanoDeEnsinoEnvelheceu, confirmarTemas,
      get temasConfirmados() { return temasConfirmados; },
      set catalogo(v) { catalogoLocal = v; }
    };`;
  // eslint-disable-next-line no-new-func
  return new Function('document', 'fetch', 'markDone', 'goStep',
    'catalogoInicial', 'confirmadosInicial', corpo)(
    dom.document, dom.fetch, dom.markDone || (() => {}), dom.goStep || (() => {}),
    catalogo, confirmados);
}

const OK = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, temas_selecionados: 2 }) });
const ERRO = () => Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'Catálogo não encontrado.' }) });
const sel = (...ids) => Object.fromEntries(ids.map(id => [id, { selecionado: true, nivel: 'basico' }]));

describe('estado do botão de confirmar temas', () => {
  test('o botão nasce desabilitado no HTML', () => {
    expect(HTML).toMatch(/id="btnConfirmarTemas"[^>]*disabled/);
  });

  test('confirmação bem-sucedida devolve o botão habilitado — era o defeito', async () => {
    const dom = montarDom();
    dom.fetch = OK;
    const m = carregar(dom, sel('T01', 'T02'));
    dom.elementos.btnConfirmarTemas.disabled = false;
    await m.confirmarTemas();
    expect(dom.elementos.btnConfirmarTemas.disabled).toBe(false);
  });

  test('confirmação com erro também devolve o botão habilitado', async () => {
    const dom = montarDom();
    dom.fetch = ERRO;
    const m = carregar(dom, sel('T01'));
    await m.confirmarTemas();
    expect(dom.elementos.btnConfirmarTemas.disabled).toBe(false);
    expect(dom.elementos.alertaCuradoria.style.display).toBe('block');
    expect(dom.elementos.alertaCuradoria.textContent).toMatch(/Catálogo não encontrado/);
  });

  test('exceção de rede não deixa o botão travado', async () => {
    const dom = montarDom();
    dom.fetch = () => Promise.reject(new Error('Failed to fetch'));
    const m = carregar(dom, sel('T01'));
    await m.confirmarTemas();
    expect(dom.elementos.btnConfirmarTemas.disabled).toBe(false);
  });

  test('nenhum tema selecionado não envia o POST e não mexe no botão', async () => {
    const dom = montarDom();
    let chamou = false;
    dom.fetch = () => { chamou = true; return OK(); };
    const m = carregar(dom, { T01: { selecionado: false, nivel: 'basico' } });
    await m.confirmarTemas();
    expect(chamou).toBe(false);
    expect(dom.elementos.alertaCuradoria.textContent).toMatch(/ao menos um tema/i);
  });

  test('a liberação habilita o botão e limpa o erro pendente', () => {
    const dom = montarDom();
    dom.elementos.alertaCuradoria.style.display = 'block';
    dom.elementos.alertaCuradoria.textContent = 'Selecione ao menos um tema antes de confirmar.';
    const m = carregar(dom);
    m.liberarConfirmacaoDeTemas();
    expect(dom.elementos.btnConfirmarTemas.disabled).toBe(false);
    expect(dom.elementos.alertaCuradoria.style.display).toBe('none');
  });

  test('a liberação não quebra quando os elementos não existem', () => {
    const m = carregar({ document: { getElementById: () => null } });
    expect(() => m.liberarConfirmacaoDeTemas()).not.toThrow();
  });
});

describe('fiação da liberação em app.js', () => {
  test('marcar ou desmarcar um tema libera a confirmação', () => {
    const trecho = APP.slice(APP.indexOf("const cb = e.target.closest('.curadoria-check')"));
    expect(trecho.slice(0, 600)).toContain('liberarConfirmacaoDeTemas()');
  });

  test('trocar o nível de um tema libera a confirmação', () => {
    const trecho = APP.slice(APP.indexOf("const sel = e.target.closest('.curadoria-nivel')"));
    expect(trecho.slice(0, 400)).toContain('liberarConfirmacaoDeTemas()');
  });

  test('acrescentar tema complementar libera a confirmação', () => {
    const trecho = APP.slice(APP.indexOf('// adicionar nova linha na tabela sem re-renderizar tudo'));
    expect(trecho.slice(0, 500)).toContain('liberarConfirmacaoDeTemas()');
  });

  test('a seleção vinda do disco é tratada como a última confirmada', () => {
    const trecho = APP.slice(APP.indexOf('function renderizarCatalogo('));
    expect(trecho.slice(0, 2600)).toContain('temasConfirmados = idsSelecionadosDaCuradoria()');
  });
});

describe('aviso de plano de ensino desatualizado', () => {
  test('o parágrafo de aviso existe na Etapa 3 e começa oculto', () => {
    const i = HTML.indexOf('id="avisoTemasMudaram"');
    expect(i).toBeGreaterThan(-1);
    expect(HTML.slice(i, i + 120)).toMatch(/display:none/);
    // Precisa estar na Etapa 3: é para lá que `confirmarTemas` navega.
    const step3 = HTML.indexOf('id="step3"');
    const step4 = HTML.indexOf('id="step4"');
    expect(i).toBeGreaterThan(step3);
    expect(i).toBeLessThan(step4);
  });

  test('primeira confirmação da sessão não avisa', () => {
    const dom = montarDom();
    const m = carregar(dom, {}, null);
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('none');
    expect(m.temasConfirmados).toEqual(new Set(['T01']));
  });

  test('um tema a mais avisa', () => {
    const dom = montarDom();
    const m = carregar(dom, {}, new Set(['T01']));
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01', 'T02']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('block');
    expect(dom.elementos.avisoTemasMudaram.textContent).toMatch(/plano de ensino/i);
    expect(dom.elementos.avisoTemasMudaram.textContent).toMatch(/Etapa 4/);
  });

  test('um tema a menos avisa', () => {
    const dom = montarDom();
    const m = carregar(dom, {}, new Set(['T01', 'T02']));
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('block');
  });

  test('trocar um tema por outro avisa, mesmo mantendo o total', () => {
    const dom = montarDom();
    const m = carregar(dom, {}, new Set(['T01', 'T02']));
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01', 'T03']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('block');
  });

  test('confirmar a mesma seleção não avisa', () => {
    const dom = montarDom();
    const m = carregar(dom, {}, new Set(['T02', 'T01']));
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01', 'T02']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('none');
  });

  test('o aviso não se repete na confirmação seguinte sem mudança', () => {
    const dom = montarDom();
    const m = carregar(dom, {}, new Set(['T01']));
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01', 'T02']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('block');
    m.avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01', 'T02']));
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('none');
  });

  test('confirmar com seleção mudada avisa pelo caminho de confirmarTemas', async () => {
    const dom = montarDom();
    dom.fetch = OK;
    const m = carregar(dom, sel('T01', 'T02'), new Set(['T01']));
    await m.confirmarTemas();
    expect(dom.elementos.avisoTemasMudaram.style.display).toBe('block');
  });

  test('idsSelecionadosDaCuradoria ignora os temas descartados', () => {
    const dom = montarDom();
    const m = carregar(dom, {
      T01: { selecionado: true, nivel: 'basico' },
      T02: { selecionado: false, nivel: 'basico' },
      T03: { selecionado: true, nivel: 'avancado' }
    });
    expect(m.idsSelecionadosDaCuradoria()).toEqual(new Set(['T01', 'T03']));
  });
});
