'use strict';

/**
 * @file A sessão perdida se restaura sozinha — change
 * `sessao-perdida-se-restaura-sozinha`.
 *
 * A sessão do servidor vive só em memória: trocar o processo a esvazia, o
 * cookie sobrevive e a tela continua exibindo um projeto que o servidor não tem
 * mais. Até aqui isso acendia uma faixa vermelha e pedia um clique para fazer o
 * que a página já sabia fazer — a pasta está guardada no navegador, o projeto
 * está inteiro em disco e recarregar não custa nenhuma chamada paga.
 *
 * O clique existia por uma razão real: recarregar repõe os campos da tela e
 * apagaria texto digitado e não salvo. Por isso a restauração automática
 * preserva os campos editados, e por isso o registro desses campos é tão
 * testado aqui quanto a restauração em si.
 *
 * Sem jsdom (suíte em `testEnvironment: 'node'`), as funções são recortadas de
 * `app.js` e executadas contra um DOM mínimo; a fiação nos pontos de detecção é
 * conferida no fonte, como nos demais testes de UI do projeto.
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
    bannerSessaoPerdida: { style: { display: 'none' } },
    acaoRecarregarProjeto: { style: { display: 'none' } },
    bannerProjetoCarregado: { style: { display: 'none' }, textContent: '' }
  };
  return { elementos, document: { getElementById: (id) => elementos[id] || null } };
}

/**
 * Monta o módulo com as variáveis de restauração reais e um
 * `carregarProjetoPorPasta` falso, para contar chamadas e forçar falhas.
 */
function carregar(dom, { pasta = 'C:/cursos/exemplo', carga, editados = [] } = {}) {
  const fontes = [
    'esquecerCamposEditados', 'deveReporCampo', 'mostrarAvisoSessao',
    'anunciarSessaoRestaurada', 'avisarSessaoPerdida'
  ].map(fonteDe).join('\n');

  const corpo = `
    const camposEditados = new Set(editadosIniciais);
    let restauracaoEmCurso = null;
    let restauracaoFalhou = false;
    function pastaProjetoLembrada() { return pastaLembrada; }
    const carregarProjetoPorPasta = cargaFalsa;
    ${fontes}
    return {
      esquecerCamposEditados, deveReporCampo, avisarSessaoPerdida, mostrarAvisoSessao,
      camposEditados,
      get restauracaoFalhou() { return restauracaoFalhou; }
    };`;

  // eslint-disable-next-line no-new-func
  return new Function('document', 'pastaLembrada', 'cargaFalsa', 'editadosIniciais', corpo)(
    dom.document, pasta, carga || (async () => true), editados);
}

describe('avisarSessaoPerdida', () => {
  test('com pasta guardada, restaura sozinha e não acende a faixa', async () => {
    const dom = montarDom();
    const chamadas = [];
    const app = carregar(dom, { carga: async (p, o) => { chamadas.push([p, o]); return true; } });

    await expect(app.avisarSessaoPerdida()).resolves.toBe(true);

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0][0]).toBe('C:/cursos/exemplo');
    expect(chamadas[0][1]).toEqual({ silencioso: true, preservarCamposEditados: true });
    expect(dom.elementos.bannerSessaoPerdida.style.display).toBe('none');
  });

  test('a restauração se anuncia, dizendo que nada foi regerado', async () => {
    const dom = montarDom();
    const app = carregar(dom);

    await app.avisarSessaoPerdida();

    const banner = dom.elementos.bannerProjetoCarregado;
    expect(banner.style.display).toBe('block');
    expect(banner.textContent).toMatch(/recarregado do disco/i);
    expect(banner.textContent).toMatch(/nada foi regerado/i);
  });

  test('sem pasta guardada, acende a faixa sem botão e não tenta restaurar', async () => {
    const dom = montarDom();
    let chamou = false;
    const app = carregar(dom, { pasta: '', carga: async () => { chamou = true; return true; } });

    await expect(app.avisarSessaoPerdida()).resolves.toBe(false);

    expect(chamou).toBe(false);
    expect(dom.elementos.bannerSessaoPerdida.style.display).toBe('');
    expect(dom.elementos.acaoRecarregarProjeto.style.display).toBe('none');
  });

  test('restauração que falha acende a faixa com o botão e não é repetida sozinha', async () => {
    const dom = montarDom();
    let chamadas = 0;
    const app = carregar(dom, { carga: async () => { chamadas += 1; return false; } });

    await expect(app.avisarSessaoPerdida()).resolves.toBe(false);
    expect(dom.elementos.bannerSessaoPerdida.style.display).toBe('');
    expect(dom.elementos.acaoRecarregarProjeto.style.display).toBe('');
    expect(app.restauracaoFalhou).toBe(true);

    // Segunda detecção (um novo foco na janela, por exemplo): sem a trava, isto
    // viraria uma requisição por alternância de janela, para sempre.
    await expect(app.avisarSessaoPerdida()).resolves.toBe(false);
    expect(chamadas).toBe(1);
  });

  test('duas detecções simultâneas carregam o projeto uma vez só', async () => {
    const dom = montarDom();
    let chamadas = 0;
    let liberar;
    const espera = new Promise(resolve => { liberar = resolve; });
    const app = carregar(dom, { carga: async () => { chamadas += 1; await espera; return true; } });

    const a = app.avisarSessaoPerdida();
    const b = app.avisarSessaoPerdida();
    liberar();

    await expect(Promise.all([a, b])).resolves.toEqual([true, true]);
    expect(chamadas).toBe(1);
  });

  test('depois de uma restauração concluída, uma nova perda é atendida', async () => {
    // A coalescência não pode virar trava: a sessão pode cair de novo.
    const dom = montarDom();
    let chamadas = 0;
    const app = carregar(dom, { carga: async () => { chamadas += 1; return true; } });

    await app.avisarSessaoPerdida();
    await app.avisarSessaoPerdida();

    expect(chamadas).toBe(2);
  });
});

describe('campos editados', () => {
  test('a restauração automática não sobrescreve o que o usuário digitou', () => {
    const app = carregar(montarDom(), { editados: ['observacoesAula'] });

    expect(app.deveReporCampo('observacoesAula', true)).toBe(false);
    expect(app.deveReporCampo('topicos', true)).toBe(true);
  });

  test('a carga manual repõe tudo, inclusive o que foi digitado', () => {
    // Trocar de projeto não é recuperar: manter na tela o que se digitou para o
    // projeto anterior seria pior do que sobrescrever.
    const app = carregar(montarDom(), { editados: ['observacoesAula'] });

    expect(app.deveReporCampo('observacoesAula', false)).toBe(true);
  });

  test('esquecer sem argumento limpa todos os campos', () => {
    const app = carregar(montarDom(), { editados: ['nome', 'topicos'] });

    app.esquecerCamposEditados();

    expect(app.camposEditados.size).toBe(0);
  });

  test('esquecer uma lista preserva os campos de fora dela', () => {
    // `POST /api/config` grava a Etapa 1; os textos das Etapas 2–4 não foram a
    // disco e seguem protegidos.
    const app = carregar(montarDom(), { editados: ['nome', 'observacoesAula'] });

    app.esquecerCamposEditados(['nome']);

    expect(app.camposEditados.has('nome')).toBe(false);
    expect(app.camposEditados.has('observacoesAula')).toBe(true);
  });
});

describe('fiação em app.js', () => {
  test('os quatro pontos de detecção pedem a restauração, não a faixa', () => {
    expect(APP).toMatch(/if \(msg\.semProjeto\) avisarSessaoPerdida\(\)/);
    expect(APP).toMatch(/if \(data\?\.semProjeto\) \{\s*\n\s*await avisarSessaoPerdida\(\)/);
    expect(APP).toMatch(/if \(semProjeto && await avisarSessaoPerdida\(\)\)/);
    expect(APP).toMatch(/return await avisarSessaoPerdida\(\);/);
    // Nenhum ponto de detecção voltou a acender a faixa direto.
    expect(APP).not.toMatch(/semProjeto\) mostrarAvisoSessao\(true\)/);
  });

  test('a carga manual continua com os padrões de antes', () => {
    expect(APP).toMatch(/async function carregarProjetoPorPasta\(pasta, \{ silencioso = false, preservarCamposEditados = false \} = \{\}\)/);
    // O alerta é o que o usuário vê quando pede a carga: só o modo silencioso o cala.
    expect(APP).toMatch(/if \(!silencioso\) alert\(data\.error/);
    expect(APP).toMatch(/if \(!silencioso\) alert\('Erro ao carregar projeto: '/);
  });

  test('os dois laços de reposição consultam deveReporCampo', () => {
    const ocorrencias = APP.match(/if \(!deveReporCampo\(id, preservarCamposEditados\)\) return;/g) || [];
    expect(ocorrencias).toHaveLength(2);
  });

  test('o clique do aviso destrava uma falha anterior', () => {
    const ini = APP.indexOf('async function recarregarProjetoLembrado()');
    expect(ini).toBeGreaterThan(-1);
    const bloco = APP.slice(ini, APP.indexOf('\n}', ini));

    expect(bloco).toMatch(/restauracaoFalhou = false;/);
  });

  test('o registro de campos editados cobre tudo o que a carga repõe', () => {
    const ini = APP.indexOf("document.addEventListener('input'");
    expect(ini).toBeGreaterThan(-1);
    const bloco = APP.slice(ini, APP.indexOf('\n});', ini));

    expect(bloco).toMatch(/CAMPOS_CONFIG_RESTAURAVEIS\.includes\(id\)/);
    expect(bloco).toMatch(/CAMPOS_INPUT_RESTAURAVEIS\.includes\(id\)/);
  });
});
