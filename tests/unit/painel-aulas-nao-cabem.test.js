'use strict';

/**
 * @file Painel de decisão da Etapa 4 quando a divisão em aulas não fecha a carga
 * horária — evento SSE `aulas_nao_cabem`.
 *
 * O painel entregue na change `aulas-cabem-na-carga-horaria` mandava sempre
 * RETIRAR um tema. Quando o curso sai com MENOS aulas do que cabem (19 para um
 * curso de 20) falta conteúdo, e o conselho certo é o inverso: acrescentar. Estes
 * testes fixam os dois sentidos, porque o texto é a única instrução que o usuário
 * recebe nesse ponto — e um conselho invertido faz o curso piorar.
 *
 * Sem jsdom (ver tests/unit/exemplos-controle-ui.test.js): a função é extraída de
 * `app.js` e executada contra um DOM mínimo, e o que se afirma é o HTML que ela
 * produz.
 */

const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');

/** Executa `mostrarPainelAulasNaoCabem` e devolve o painel criado. */
function montarPainel(msg) {
  const ini = APP.indexOf('function mostrarPainelAulasNaoCabem(');
  expect(ini).toBeGreaterThan(-1);
  const fonte = APP.slice(ini, APP.indexOf('\n}', ini) + 2);

  const criados = [];
  const botoes = {};
  const elemento = (id) => {
    if (!botoes[id]) botoes[id] = { id, cliques: [], addEventListener: (_e, fn) => botoes[id].cliques.push(fn) };
    return botoes[id];
  };
  const doc = {
    createElement: () => {
      const el = { style: {}, innerHTML: '', id: '' };
      criados.push(el);
      return el;
    },
    getElementById: (id) => id === 'logAula' ? { after: () => {} } : elemento(id)
  };

  const travados = [];
  // eslint-disable-next-line no-new-func
  new Function('document', 'travarBotoes', 'BOTOES_DA_ETAPA', 'goStep', 'executarPlanoAula',
    `${fonte}; return mostrarPainelAulasNaoCabem;`)(
    doc,
    (ids, t) => travados.push([ids, t]),
    { planoAula: ['btnPlanoAula', 'btnPlanoAulaRefazer'] },
    () => {}, () => {})(msg);

  return { html: criados[0].innerHTML, painel: criados[0], travados, botoes };
}

describe('sobram aulas (obtido > esperado)', () => {
  const { html } = montarPainel({ obtido: 22, esperado: 20, temasAprovados: 14 });

  test('diz quantas aulas sobram', () => {
    expect(html).toMatch(/2 aulas a mais do que cabe/);
  });

  test('manda retirar um tema', () => {
    expect(html).toMatch(/retire um tema na Etapa 2\.5/);
    expect(html).not.toMatch(/acrescente um tema/);
  });

  test('explica que o excesso vem do plano de ensino', () => {
    expect(html).toMatch(/temas demais para as aulas dispon/i);
  });

  test('informa quantos temas a curadoria aprovou', () => {
    expect(html).toMatch(/14 tema\(s\)/);
  });
});

describe('faltam aulas (obtido < esperado) — o caso que o painel aconselhava ao contrário', () => {
  const { html } = montarPainel({ obtido: 19, esperado: 20, temasAprovados: 11 });

  test('diz quantas aulas faltam, no singular', () => {
    expect(html).toMatch(/1 aula a menos do que o curso contratou/);
  });

  test('manda acrescentar um tema', () => {
    expect(html).toMatch(/acrescente um tema na Etapa 2\.5/);
  });

  test('NÃO manda retirar tema', () => {
    expect(html).not.toMatch(/retire um tema/);
  });

  test('NÃO afirma que há temas demais para as aulas disponíveis', () => {
    expect(html).not.toMatch(/temas demais/i);
  });

  test('explica que o plano cobre menos do que a carga comporta', () => {
    expect(html).toMatch(/cobrem menos do que a carga hor/i);
  });
});

describe('plural e ausência de curadoria', () => {
  test('uma aula a mais fica no singular', () => {
    expect(montarPainel({ obtido: 21, esperado: 20 }).html).toMatch(/1 aula a mais/);
  });

  test('três aulas a menos ficam no plural', () => {
    expect(montarPainel({ obtido: 17, esperado: 20 }).html).toMatch(/3 aulas a menos/);
  });

  test('sem curadoria não inventa número de temas e mantém o sentido', () => {
    const { html } = montarPainel({ obtido: 19, esperado: 20 });
    expect(html).not.toMatch(/tema\(s\)/);
    expect(html).toMatch(/refazer a divisão não cria conteúdo/);
    expect(html).toMatch(/acrescente um tema/);
  });

  test('sem curadoria e sobrando aulas mantém o sentido de excesso', () => {
    const { html } = montarPainel({ obtido: 22, esperado: 20 });
    expect(html).toMatch(/refazer a divisão não resolve/);
    expect(html).toMatch(/retire um tema/);
  });
});

describe('comportamento comum aos dois sentidos', () => {
  const { html, painel, travados } = montarPainel({ obtido: 19, esperado: 20, temasAprovados: 11 });

  test('reabilita os botões da Etapa 4', () => {
    expect(travados).toEqual([[['btnPlanoAula', 'btnPlanoAulaRefazer'], false]]);
  });

  test('diz que nada foi gasto com os planos de aula', () => {
    expect(html).toMatch(/Nada foi gasto com os planos de aula/);
  });

  test('exige regerar o plano de ensino antes de voltar', () => {
    expect(html).toMatch(/regere o plano de ensino \(Etapa 3\)/);
  });

  test('o rótulo do botão serve aos dois sentidos', () => {
    expect(html).toMatch(/Ajustar temas na Etapa 2\.5/);
    expect(html).not.toMatch(/Retirar tema/);
  });

  test('o painel tem o id que executarPlanoAula remove antes de reexecutar', () => {
    expect(painel.id).toBe('aulaNaoCabem');
  });
});
