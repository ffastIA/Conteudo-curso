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

  // A perda deixou de acender a faixa direto: quem decide é `avisarSessaoPerdida`,
  // que restaura sozinha quando o navegador sabe a pasta (change
  // `sessao-perdida-se-restaura-sozinha`). O que não mudou é o gatilho — só é
  // perda se a TELA mostra um projeto.
  test('a verificação consulta o servidor e só reage se a TELA mostra um projeto', () => {
    const fonte = APP.slice(APP.indexOf('async function verificarSessao'));
    const corpo = fonte.slice(0, fonte.indexOf('\n}'));
    expect(corpo).toContain("fetch('/api/sessao')");
    expect(corpo).toContain('telaComProjeto');
    expect(corpo).toContain('if (data.configurado || !telaComProjeto)');
    expect(corpo).toContain('mostrarAvisoSessao(false)');
    expect(corpo).toContain('return await avisarSessaoPerdida();');
  });

  test('a verificação roda quando a aba volta ao foco', () => {
    expect(APP).toContain("window.addEventListener('focus', () => { verificarSessao(); })");
    expect(APP).toContain("document.addEventListener('visibilitychange'");
  });

  test('erro de SSE marcado com semProjeto dispara a recuperação', () => {
    expect(APP).toContain('if (msg.semProjeto) avisarSessaoPerdida();');
  });

  test('carregar um projeto reavalia a sessão (o aviso se apaga sozinho)', () => {
    const trecho = APP.slice(APP.indexOf('async function carregarProjetoPorPasta'));
    expect(trecho.slice(0, trecho.indexOf('\n}'))).toContain('verificarSessao()');
  });
});

// ── Sessão perdida: anunciada no ponto de uso e recuperável em um clique ────
// O aviso existia, mas só era reavaliado quando a janela ganhava foco. Um
// reinício no meio do trabalho não tira o foco de ninguém: em 09/12/2026 o
// usuário recebeu "Verifique se a Etapa 4 foi concluída" — falso — enquanto o
// banner certo permanecia escondido.

/**
 * Executa uma função de `app.js` contra um DOM falso mínimo.
 * @param {string} nome - Função a extrair.
 * @param {Object} elementos - id → elemento falso.
 * @param {Object} [extra] - Globais adicionais (localStorage, alert…).
 * @returns {Function}
 */
function comDomFalso(nome, elementos, extra = {}) {
  let inicio = APP.indexOf(`function ${nome}(`);
  if (inicio < 0) throw new Error(`função ${nome} não encontrada`);
  if (APP.slice(inicio - 6, inicio) === 'async ') inicio -= 6;
  const fim = APP.indexOf('\n}', inicio);
  const fonte = APP.slice(inicio, fim + 2);
  const nomes = ['document', ...Object.keys(extra)];
  const valores = [{ getElementById: (id) => elementos[id] || null }, ...Object.values(extra)];
  // eslint-disable-next-line no-new-func
  return new Function(...nomes, `${fonte}; return ${nome};`)(...valores);
}

const armazenamentoFalso = (inicial = {}) => {
  const dados = { ...inicial };
  return {
    getItem: (k) => (k in dados ? dados[k] : null),
    setItem: (k, v) => { dados[k] = String(v); },
    _dados: dados
  };
};

describe('banner de sessão perdida com ação de recarregar', () => {
  test('o botão existe, escondido, e usa o despachante (a CSP proíbe onclick inline)', () => {
    expect(HTML).toMatch(/id="acaoRecarregarProjeto"/);
    expect(HTML).toMatch(/data-acao="recarregarProjetoLembrado"/);
    expect(HTML).not.toMatch(/id="acaoRecarregarProjeto"[^>]*onclick=/);
    const botao = HTML.slice(HTML.indexOf('id="acaoRecarregarProjeto"'));
    expect(botao.slice(0, botao.indexOf('>'))).toMatch(/display:none/);
  });

  test('a ação está registrada em ACOES', () => {
    const acoes = APP.slice(APP.indexOf('const ACOES = {'), APP.indexOf('};', APP.indexOf('const ACOES = {')));
    expect(acoes).toContain('recarregarProjetoLembrado');
  });

  test('o botão aparece quando há banner E pasta guardada', () => {
    const banner = { style: { display: 'none' } };
    const acao = { style: { display: 'none' } };
    const mostrar = comDomFalso('mostrarAvisoSessao',
      { bannerSessaoPerdida: banner, acaoRecarregarProjeto: acao },
      { pastaProjetoLembrada: () => 'D:/cursos/x' });

    mostrar(true);

    expect(banner.style.display).toBe('');
    expect(acao.style.display).toBe('');
  });

  // Um botão sem destino é pior que nenhum botão.
  test('sem pasta guardada o botão não aparece, mesmo com o banner aceso', () => {
    const banner = { style: { display: 'none' } };
    const acao = { style: { display: 'none' } };
    const mostrar = comDomFalso('mostrarAvisoSessao',
      { bannerSessaoPerdida: banner, acaoRecarregarProjeto: acao },
      { pastaProjetoLembrada: () => '' });

    mostrar(true);

    expect(banner.style.display).toBe('');
    expect(acao.style.display).toBe('none');
  });

  test('esconder o banner esconde o botão junto', () => {
    const banner = { style: { display: '' } };
    const acao = { style: { display: '' } };
    const mostrar = comDomFalso('mostrarAvisoSessao',
      { bannerSessaoPerdida: banner, acaoRecarregarProjeto: acao },
      { pastaProjetoLembrada: () => 'D:/cursos/x' });

    mostrar(false);

    expect(banner.style.display).toBe('none');
    expect(acao.style.display).toBe('none');
  });

  // Em 09/12/2026 o aviso acendeu com o botão pronto — e invisível. O usuário
  // estava na Etapa 4, a uma página inteira do topo, lendo o erro no log.
  // Acender fora da área visível não é avisar.
  test('a faixa gruda no topo da janela enquanto estiver acesa', () => {
    const banner = HTML.slice(HTML.indexOf('id="bannerSessaoPerdida"'));
    const estilo = banner.slice(0, banner.indexOf('>'));
    expect(estilo).toMatch(/position:\s*sticky/);
    expect(estilo).toMatch(/top:\s*0/);
    expect(estilo).toMatch(/z-index:/);
  });

  // `sticky` só cola na janela se nenhum ancestral rolar por conta própria.
  test('nada no caminho tem overflow que quebraria o sticky', () => {
    const CSS = fs.readFileSync(path.join(raiz, 'public', 'style.css'), 'utf-8');
    const regra = (sel) => {
      const i = CSS.indexOf(sel + ' {');
      return i < 0 ? '' : CSS.slice(i, CSS.indexOf('}', i));
    };
    for (const sel of ['html', 'body', '.main']) {
      expect(regra(sel)).not.toMatch(/overflow\s*:\s*(auto|scroll|hidden)/);
    }
  });

  // A recusa da recarga automática tem três parágrafos, e `.log-line` colapsa
  // quebras de linha: sem a classe o texto vira um bloco corrido.
  test('erro com parágrafos preserva as quebras no painel de log', () => {
    const i = APP.indexOf('function errLog(');
    const fonte = APP.slice(i, APP.indexOf('\\n}', i));
    expect(fonte).toContain("includes('\\n')");
    expect(fonte).toMatch(/multilinha/);

    const CSS = fs.readFileSync(path.join(raiz, 'public', 'style.css'), 'utf-8');
    const i2 = CSS.indexOf('.log-line.multilinha');
    expect(i2).toBeGreaterThan(-1);
    expect(CSS.slice(i2, CSS.indexOf('}', i2))).toMatch(/white-space:\s*pre-wrap/);
  });

  // Rolar a página sozinha tiraria o usuário de onde ele estava lendo.
  test('a página NÃO rola sozinha ao acender o aviso', () => {
    const i = APP.indexOf('function mostrarAvisoSessao(');
    const fonte = APP.slice(i, APP.indexOf('\n}', i));
    expect(fonte).not.toMatch(/scrollIntoView|scrollTo|window\.scroll/);
  });

  test('o texto do banner diz que nada se perdeu', () => {
    const banner = HTML.slice(HTML.indexOf('id="bannerSessaoPerdida"'));
    expect(banner.slice(0, banner.indexOf('</div>'))).toMatch(/Nada se perdeu/i);
  });
});

describe('a pasta do projeto fica no navegador, não no servidor', () => {
  test('lembrar e ler usam a mesma chave', () => {
    const loja = armazenamentoFalso();
    const lembrar = comDomFalso('lembrarPastaProjeto', {}, { localStorage: loja, CHAVE_PASTA: 'k' });
    lembrar('D:/cursos/x');
    expect(loja._dados.k).toBe('D:/cursos/x');
  });

  test('pasta vazia não grava nada', () => {
    const loja = armazenamentoFalso();
    const lembrar = comDomFalso('lembrarPastaProjeto', {}, { localStorage: loja, CHAVE_PASTA: 'k' });
    lembrar('');
    expect(Object.keys(loja._dados)).toHaveLength(0);
  });

  // `localStorage` lança em janela privada: lembrar é conforto, não pode derrubar.
  test('armazenamento indisponível não propaga erro', () => {
    const explode = { setItem() { throw new Error('bloqueado'); } };
    const lembrar = comDomFalso('lembrarPastaProjeto', {}, { localStorage: explode, CHAVE_PASTA: 'k' });
    expect(() => lembrar('D:/x')).not.toThrow();

    const ler = comDomFalso('pastaProjetoLembrada', {},
      { localStorage: { getItem() { throw new Error('bloqueado'); } }, CHAVE_PASTA: 'k' });
    expect(ler()).toBe('');
  });

  test('a pasta é guardada ao salvar a Etapa 1 e ao carregar projeto', () => {
    expect(APP).toContain('lembrarPastaProjeto(config.pastaProjeto)');
    expect(APP).toContain('lembrarPastaProjeto(pasta)');
  });

  // O servidor TEM um `.ultima-pasta.json`, anterior a esta mudança: ele guarda
  // a última pasta escolhida no seletor NATIVO, só para o diálogo do Windows
  // reabrir no lugar certo. Não é "último projeto aberto", não é escrito quando
  // o caminho é digitado à mão, e está no `.gitignore`. A recuperação aqui não
  // depende dele nem acrescenta ponteiro nenhum do lado do servidor.
  test('a recuperação lê a pasta do navegador, não do servidor', () => {
    const i = APP.indexOf('async function recarregarProjetoLembrado(');
    const fonte = APP.slice(i, APP.indexOf('\n}', i));
    expect(fonte).toContain('pastaProjetoLembrada()');
    expect(fonte).toContain('carregarProjetoPorPasta(pasta)');
    // Sem pasta guardada não há a quem recorrer: a função desiste em silêncio.
    expect(fonte).toContain('if (!pasta) return;');
  });

  test('a mudança não criou rota nem arquivo novo de "último projeto"', () => {
    const SERVER = fs.readFileSync(path.join(raiz, 'server.js'), 'utf-8');
    expect(SERVER).not.toMatch(/ultimoProjeto|ultimo-projeto|last-?project/i);
    expect(fs.readFileSync(path.join(raiz, '.gitignore'), 'utf-8')).toContain('.ultima-pasta.json');
  });
});

describe('o modal da prévia separa as três causas de lista vazia', () => {
  const fonteDoModal = () => {
    const i = APP.indexOf('async function abrirModalSelecionarAula(');
    return APP.slice(i, APP.indexOf('\n}', i));
  };

  // A sessão perdida tenta se restaurar antes de qualquer alerta; o alerta
  // ficou para quando a restauração não foi possível. Quem acende a faixa é
  // `avisarSessaoPerdida`, não mais este ramo.
  test('sessão sem projeto: tenta restaurar e NÃO manda refazer a Etapa 4', () => {
    const fonte = fonteDoModal();
    expect(fonte).toContain('if (semProjeto && await avisarSessaoPerdida())');
    const ramo = fonte.slice(fonte.indexOf('if (semProjeto) {'), fonte.indexOf('} else if'));
    expect(ramo).toMatch(/reiniciou|expirou/i);
    expect(ramo).not.toMatch(/Etapa 4/);
  });

  test('falha de comunicação é o seu próprio diagnóstico', () => {
    const fonte = fonteDoModal();
    const ramo = fonte.slice(fonte.indexOf('} else if (falhaDeComunicacao)'), fonte.indexOf('} else {'));
    expect(ramo).toMatch(/falar com o servidor/i);
    expect(ramo).not.toMatch(/Etapa 4/);
  });

  test('só o terceiro caso aponta a Etapa 4', () => {
    const fonte = fonteDoModal();
    const ramo = fonte.slice(fonte.indexOf('} else {'));
    expect(ramo).toMatch(/Etapa 4/);
    expect(ramo).not.toContain('mostrarAvisoSessao(true)');
  });

  test('status de erro HTTP conta como falha de comunicação', () => {
    expect(fonteDoModal()).toContain('if (!r.ok) falhaDeComunicacao = true;');
  });

  test('a mensagem antiga, que acusava a etapa errada, não existe mais', () => {
    expect(APP).not.toContain('Verifique se a Etapa 4 (plano de aula) foi concluída e tente de novo.');
  });
});

describe('o aviso acende durante o uso, não só ao voltar o foco', () => {
  test('buscarEstadoAulas reage ao semProjeto da resposta', () => {
    const i = APP.indexOf('async function buscarEstadoAulas(');
    const fonte = APP.slice(i, APP.indexOf('\n}', i));
    expect(fonte).toContain('await avisarSessaoPerdida();');
    // O `estadoAulas` dessa resposta é o de uma sessão vazia: usá-lo apagaria o
    // que a restauração acabou de trazer do disco.
    expect(fonte).toMatch(/await avisarSessaoPerdida\(\);[\s\S]*return state\.estadoAulas \|\| \{\};\s*\n\s*\}/);
  });

  // Polling é proibido pelo PROJECT.md §8: a UI reage ao que a resposta traz.
  test('nenhum temporizador passou a consultar /api/sessao', () => {
    expect(APP).not.toMatch(/setInterval\([^)]*verificarSessao/);
    expect(APP).not.toMatch(/setInterval\([^)]*\/api\/sessao/);
  });

  test('carregar projeto apaga o aviso', () => {
    const i = APP.indexOf('async function carregarProjetoPorPasta(');
    expect(APP.slice(i, i + 1200)).toContain('mostrarAvisoSessao(false)');
  });
});
