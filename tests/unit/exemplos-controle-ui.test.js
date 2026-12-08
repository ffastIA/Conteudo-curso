'use strict';

/**
 * @file Controle de exemplos da Etapa 5 (change exemplos-como-artefato).
 *
 * O projeto não tem jsdom e a suíte roda em `testEnvironment: 'node'`, então a
 * PRESENÇA do controle no HTML é conferida estruturalmente — como já se faz com
 * `server.js` em tests/integration/orcamento-no-servidor.test.js. Toda a LÓGICA,
 * essa sim, é executada: as funções são extraídas de `app.js` e rodadas contra um
 * DOM mínimo, porque "escolha única", "a escolha vai junto do envio" e "a
 * restauração sincroniza" são comportamento, não texto.
 *
 * Limite declarado: sem ferramenta de DOM nenhum teste aqui prova que um clique
 * real dispara `sincronizarEscopoExemplos` — a fiação de eventos de `app.js`
 * continua sem cobertura. O que está provado é que as funções fazem a coisa certa
 * quando chamadas, e que a restauração do projeto as chama.
 */

const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf-8');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');

// DOM mínimo: só o que as funções sob teste tocam.
function montarDom(escopoMarcado = 'objetivo', qtd = '1', orientacoes = '') {
  const caixas = ['objetivo', 'aula'].map(value => ({ value, checked: value === escopoMarcado }));
  const elementos = {
    exemplosQtd: { value: String(qtd) },
    exemplosHint: { textContent: '' },
    orientacoes: { value: orientacoes }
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

/**
 * Extrai funções de `app.js` por nome e as executa contra o DOM falso.
 * `extras` injeta no escopo o que a função depende e não é função extraída
 * (hoje só `state`, de que `precisaPreview` precisa).
 */
function carregar(dom, nomes = ['lerExemplos', 'sincronizarEscopoExemplos'], extras = {}) {
  const extrai = (nome) => {
    const ini = APP.indexOf(`function ${nome}(`);
    expect(ini).toBeGreaterThan(-1);
    return APP.slice(ini, APP.indexOf('\n}', ini) + 2);
  };
  const fonte = nomes.map(extrai).join('\n') + `\nreturn { ${nomes.join(', ')} };`;
  const chaves = Object.keys(extras);
  // eslint-disable-next-line no-new-func
  return new Function('document', ...chaves, fonte)(dom.document, ...chaves.map(k => extras[k]));
}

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
    const dom = montarDom('aula', '3', '  Use exemplos do varejo.  ');
    const api = carregar(dom, ['lerExemplos', 'corpoDasOrientacoes']);
    expect(api.corpoDasOrientacoes()).toEqual({
      orientacoes: 'Use exemplos do varejo.',
      exemplosEscopo: 'aula',
      exemplosQtd: 3
    });
  });

  // Mudar de 1 para 3 artefatos muda o material tanto quanto mudar o tom: a
  // prévia aprovada deixa de representar o que será gerado. As duas direções
  // importam — uma comparação sempre verdadeira passaria só na primeira.
  test('mudar a quantidade invalida a prévia aprovada', () => {
    const dom = montarDom('objetivo', '3', 'texto');
    const state = {
      estadoAulas: {},
      previewAprovado: { orientacoes: 'texto', exemplosEscopo: 'objetivo', exemplosQtd: 1 }
    };
    const api = carregar(dom, ['lerExemplos', 'precisaPreview'], { state });
    expect(api.precisaPreview()).toBe(true);
  });

  test('prévia aprovada com a mesma escolha continua valendo', () => {
    const dom = montarDom('objetivo', '1', 'texto');
    const state = {
      estadoAulas: {},
      previewAprovado: { orientacoes: 'texto', exemplosEscopo: 'objetivo', exemplosQtd: 1 }
    };
    const api = carregar(dom, ['lerExemplos', 'precisaPreview'], { state });
    expect(api.precisaPreview()).toBe(false);
  });

  // A dica atualizada é a prova de que `sincronizarEscopoExemplos()` foi chamada:
  // sem ela as duas caixas podem ficar marcadas (a de "objetivo" vem `checked` do
  // HTML) e o instrutor confirma a Etapa 5 vendo uma escolha que não será usada.
  test('a restauração repõe a escolha e sincroniza', () => {
    const dom = montarDom('objetivo', '1');
    const api = carregar(dom, ['lerExemplos', 'sincronizarEscopoExemplos', 'restaurarExemplos']);
    api.restaurarExemplos({ exemplosEscopo: 'aula', exemplosQtd: 2 });
    expect(dom.caixas.map(c => c.checked)).toEqual([false, true]);
    expect(dom.elementos.exemplosQtd.value).toBe('2');
    expect(dom.elementos.exemplosHint.textContent).toContain('aula inteira');
  });
});
