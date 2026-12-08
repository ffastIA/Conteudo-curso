'use strict';

/**
 * @file Controle de exemplos da Etapa 5 (change exemplos-como-artefato).
 *
 * O projeto não tem jsdom e a suíte roda em `testEnvironment: 'node'`, então o
 * HTML é conferido estruturalmente — como já se faz com `server.js` em
 * tests/integration/orcamento-no-servidor.test.js. A LÓGICA de exclusividade,
 * essa sim, é executada: as duas funções são extraídas de `app.js` e rodadas
 * contra um DOM mínimo, porque "escolha única" é comportamento, não texto.
 */

const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf-8');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');

describe('o controle existe no HTML com os padrões pedidos', () => {
  test('duas opções de escopo, "por objetivo" marcada', () => {
    const caixas = [...HTML.matchAll(/<input type="checkbox" class="exemplos-escopo" value="(\w+)"([^>]*)>/g)];
    expect(caixas.map(m => m[1])).toEqual(['objetivo', 'aula']);
    expect(caixas[0][2]).toContain('checked');
    expect(caixas[1][2]).not.toContain('checked');
  });

  test('o seletor vai de 0 a 3, com 1 selecionado', () => {
    const bloco = HTML.slice(HTML.indexOf('id="exemplosQtd"'));
    const opcoes = [...bloco.slice(0, bloco.indexOf('</select>')).matchAll(/<option value="(\d)"([^>]*)>/g)];
    expect(opcoes.map(m => m[1])).toEqual(['0', '1', '2', '3']);
    expect(opcoes.find(m => m[1] === '1')[2]).toContain('selected');
    expect(opcoes.filter(m => m[2].includes('selected'))).toHaveLength(1);
  });

  // O controle precisa ficar na Etapa 5, junto das orientações, que é onde a
  // decisão age — e não na configuração do curso.
  test('fica logo abaixo de "Orientações ao Instrutor"', () => {
    expect(HTML.indexOf('id="orientacoes"')).toBeLessThan(HTML.indexOf('class="exemplos-escopo"'));
    expect(HTML.indexOf('class="exemplos-escopo"')).toBeLessThan(HTML.indexOf('id="pesquisaModulosBox"'));
  });
});

describe('escolha única — comportamento, não texto', () => {
  // DOM mínimo: só o que as duas funções tocam.
  function montarDom(escopoMarcado = 'objetivo', qtd = '1') {
    const caixas = ['objetivo', 'aula'].map(value => ({ value, checked: value === escopoMarcado }));
    const elementos = {
      exemplosQtd: { value: String(qtd) },
      exemplosHint: { textContent: '' }
    };
    return {
      caixas,
      elementos,
      document: {
        querySelectorAll: (sel) => sel === '.exemplos-escopo' ? caixas : [],
        querySelector: (sel) => sel === '.exemplos-escopo:checked' ? caixas.find(c => c.checked) : null,
        getElementById: (id) => elementos[id] || null
      }
    };
  }

  function carregar(dom) {
    const extrai = (nome) => {
      const ini = APP.indexOf(`function ${nome}(`);
      expect(ini).toBeGreaterThan(-1);
      return APP.slice(ini, APP.indexOf('\n}', ini) + 2);
    };
    const fonte = extrai('lerExemplos') + '\n' + extrai('sincronizarEscopoExemplos') +
      '\nreturn { lerExemplos, sincronizarEscopoExemplos };';
    // eslint-disable-next-line no-new-func
    return new Function('document', fonte)(dom.document);
  }

  test('marcar uma desmarca a outra', () => {
    const dom = montarDom('objetivo');
    const api = carregar(dom);
    dom.caixas[1].checked = true; // o clique do usuário
    api.sincronizarEscopoExemplos(dom.caixas[1]);
    expect(dom.caixas.map(c => c.checked)).toEqual([false, true]);
    expect(api.lerExemplos().exemplosEscopo).toBe('aula');
  });

  // Sem isto o usuário consegue deixar nenhuma marcada, e o escopo fica indefinido.
  test('desmarcar a única marcada a devolve marcada', () => {
    const dom = montarDom('objetivo');
    const api = carregar(dom);
    dom.caixas[0].checked = false;
    api.sincronizarEscopoExemplos(dom.caixas[0]);
    expect(dom.caixas[0].checked).toBe(true);
  });

  test('nenhuma marcada na carga cai na primeira', () => {
    const dom = montarDom('nenhuma');
    const api = carregar(dom);
    api.sincronizarEscopoExemplos();
    expect(dom.caixas[0].checked).toBe(true);
  });

  test('lerExemplos devolve a quantidade como número', () => {
    const dom = montarDom('objetivo', '3');
    expect(carregar(dom).lerExemplos()).toEqual({ exemplosEscopo: 'objetivo', exemplosQtd: 3 });
  });

  test('a dica explica o efeito de cada combinação', () => {
    for (const [escopo, qtd, trecho] of [
      ['objetivo', '0', 'segue em prosa'],
      ['objetivo', '2', 'CADA objetivo'],
      ['aula', '2', 'aula inteira']
    ]) {
      const dom = montarDom(escopo, qtd);
      carregar(dom).sincronizarEscopoExemplos();
      expect(dom.elementos.exemplosHint.textContent).toContain(trecho);
    }
  });
});

describe('o controle chega ao servidor e sobrevive ao recarregamento', () => {
  test('a escolha vai junto das orientações', () => {
    expect(APP).toContain("body: JSON.stringify({ orientacoes: orientacoesVal, ...lerExemplos() })");
  });

  // Mudar de 1 para 3 artefatos muda o material tanto quanto mudar o tom: a
  // prévia aprovada deixa de representar o que será gerado.
  test('mudar a escolha invalida a prévia aprovada', () => {
    const ini = APP.indexOf('function precisaPreview(');
    const corpo = APP.slice(ini, APP.indexOf('\n}', ini));
    expect(corpo).toContain('exemplosEscopo');
    expect(corpo).toContain('exemplosQtd');
  });

  test('a restauração do projeto repopula as duas opções', () => {
    expect(APP).toContain("cb.checked = cb.value === c.exemplosEscopo");
    expect(APP).toContain("sel.value = String(c.exemplosQtd)");
  });
});
