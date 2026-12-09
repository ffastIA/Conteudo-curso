'use strict';

/**
 * @file Aviso de sessão sem projeto e validação da Etapa 1 na interface.
 *
 * Sem jsdom (ver tests/unit/exemplos-controle-ui.test.js), a PRESENÇA do aviso e
 * a fiação são conferidas no fonte, e a LÓGICA de validação é extraída e
 * executada de verdade — ela é o guarda que faltava: `required`, `min` e `max`
 * no HTML nunca rodam, porque a configuração é enviada por `fetch` e a validação
 * nativa só acontece no submit de um `<form>`.
 */

const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');
const HTML = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf-8');

/**
 * Extrai uma função declarada no topo de `app.js` e a devolve executável.
 * @param {string} nome
 * @returns {Function}
 */
function extrairFuncao(nome) {
  const inicio = APP.indexOf(`function ${nome}(`);
  if (inicio < 0) throw new Error(`função ${nome} não encontrada em app.js`);
  const fim = APP.indexOf('\n}', inicio);
  const fonte = APP.slice(inicio, fim + 2);
  // eslint-disable-next-line no-new-func
  return new Function(`${fonte}; return ${nome};`)();
}

describe('validação de carga e duração antes de enviar a Etapa 1', () => {
  const validar = extrairFuncao('validarCargaDuracao');

  test('6 h em aulas de 120 min passa', () => {
    expect(validar('6', '120')).toBeNull();
  });

  test('carga vazia é barrada — era ela que virava um curso de uma aula', () => {
    expect(validar('', '120')).toMatch(/carga horária total/i);
  });

  test.each([
    ['0', '120', /carga horária total/i],
    ['seis', '120', /carga horária total/i],
    ['1000', '120', /entre 1 e 999/i],
    ['6', '', /duração por aula/i],
    ['6', '0', /duração por aula/i],
    ['6', '10', /entre 15 e 480/i],
    ['6', '481', /entre 15 e 480/i]
  ])('carga=%s duracao=%s é recusado', (carga, duracao, mensagem) => {
    expect(validar(carga, duracao)).toMatch(mensagem);
  });

  test('a validação é chamada antes do envio da configuração', () => {
    const trecho = APP.slice(APP.indexOf('async function salvarConfigEGerarMetodologia'));
    const ateOEnvio = trecho.slice(0, trecho.indexOf("fetch('/api/config'"));
    expect(ateOEnvio).toContain('validarCargaDuracao(config.carga, config.duracao)');
  });
});

describe('aviso de sessão sem projeto', () => {
  test('a faixa existe no HTML, escondida', () => {
    expect(HTML).toContain('id="bannerSessaoPerdida"');
    expect(HTML).toMatch(/id="bannerSessaoPerdida"[^>]*display:none/);
    expect(HTML).toContain('role="alert"');
  });

  test('a verificação consulta o servidor e só acusa se a TELA mostra um projeto', () => {
    const fonte = APP.slice(APP.indexOf('async function verificarSessao'));
    const corpo = fonte.slice(0, fonte.indexOf('\n}'));
    expect(corpo).toContain("fetch('/api/sessao')");
    expect(corpo).toContain('telaComProjeto');
    expect(corpo).toContain('mostrarAvisoSessao(!data.configurado && telaComProjeto)');
  });

  test('a verificação roda quando a aba volta ao foco', () => {
    expect(APP).toContain("window.addEventListener('focus', () => { verificarSessao(); })");
    expect(APP).toContain("document.addEventListener('visibilitychange'");
  });

  test('erro de SSE marcado com semProjeto acende o aviso', () => {
    expect(APP).toContain('if (msg.semProjeto) mostrarAvisoSessao(true);');
  });

  test('carregar um projeto reavalia a sessão (o aviso se apaga sozinho)', () => {
    const trecho = APP.slice(APP.indexOf('async function carregarProjetoPorPasta'));
    expect(trecho.slice(0, trecho.indexOf('\n}'))).toContain('verificarSessao()');
  });
});
