/**
 * @module tests/unit/assinatura-cobre-o-dimensionamento
 * Testes da change `assinatura-cobre-o-dimensionamento`.
 *
 * A assinatura de completude decide se uma aula de execução anterior ainda
 * vale. Até 11/12/2026 ela não cobria o dimensionamento: recalibrada a meta de
 * palavras, as 20 aulas de um curso continuavam passando por prontas — inclusive
 * as marcadas `curta`, que `aulaJaCompleta` aceita por desenho — e a
 * recalibração não chegava ao material.
 *
 * Fixam as duas metades da correção: a assinatura muda quando o dimensionamento
 * muda, e a tela diz em números por que a aula está sendo refeita.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const app = require('../../server');

const { assinaturaAula, aulaJaCompleta, dimensionamentoAula, motivoDeRefazerPorDimensionamento } = app;

const AULA = { titulo: 'Variáveis', modulo: 'M1', objetivos: 'Declarar variáveis' };

/** Sessão mínima para as funções sob teste; `estadoAulas` começa vazio. */
const sessao = (extra = {}) => ({
  config: { nome: 'Curso', nivel: 'basico', publico: 'Público', duracao: 60, ...extra },
  estadoAulas: {}
});

/** Roda `fn` com as variáveis de ambiente dadas e devolve ao estado anterior. */
function comAmbiente(vars, fn) {
  const antes = {};
  for (const [k, v] of Object.entries(vars)) {
    antes[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = String(v);
  }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}

describe('dimensionamentoAula', () => {
  test('devolve os números aplicados, não as constantes do ambiente', () => {
    const d = comAmbiente({ PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 2 },
      () => dimensionamentoAula(sessao()));
    // Nível básico: fator 0,9 sobre o teto; e o teto cai pelo desconto dos
    // artefatos. Nenhum dos dois valores é o 1200 configurado.
    expect(d.objetivo).toBeLessThan(1200);
    expect(d.consolidacao).toBeLessThanOrEqual(1200);
    expect(d.objetivo).toBeLessThan(d.consolidacao); // 2 artefatos custam prosa
    expect(d).toMatchObject({ exemplos: 2, escopo: expect.any(String) });
  });

  test('configurações diferentes que dão a mesma meta aplicada não divergem', () => {
    // O piso META_PALAVRAS_MIN vence tetos muito baixos: 300 e 400 colapsam no
    // mesmo número. Hashear a constante bruta refaria o curso à toa.
    const a = comAmbiente({ PALAVRAS_MAX_POR_OBJETIVO: 300, EXEMPLOS_QTD_PADRAO: 0 }, () => dimensionamentoAula(sessao()));
    const b = comAmbiente({ PALAVRAS_MAX_POR_OBJETIVO: 400, EXEMPLOS_QTD_PADRAO: 0 }, () => dimensionamentoAula(sessao()));
    expect(a).toEqual(b);
  });
});

describe('a assinatura cobre o dimensionamento', () => {
  const assinar = (vars, extraConfig) => comAmbiente(vars, () => assinaturaAula(sessao(extraConfig), AULA));

  test('mudar a meta de prosa muda a assinatura', () => {
    const antes = assinar({ PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 });
    const depois = assinar({ PALAVRAS_MAX_POR_OBJETIVO: 900, EXEMPLOS_QTD_PADRAO: 1 });
    expect(depois).not.toBe(antes);
  });

  test('mudar a quantidade de exemplos muda a assinatura', () => {
    const um = assinar({ PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 });
    const dois = assinar({ PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 2 });
    expect(dois).not.toBe(um);
  });

  test('mudar o escopo dos exemplos muda a assinatura', () => {
    const vars = { PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 };
    const porObjetivo = assinar({ ...vars, EXEMPLOS_ESCOPO_PADRAO: 'objetivo' });
    const porAula = assinar({ ...vars, EXEMPLOS_ESCOPO_PADRAO: 'aula' });
    expect(porAula).not.toBe(porObjetivo);
  });

  test('sem mudança nenhuma, a assinatura é estável', () => {
    const vars = { PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 };
    expect(assinar(vars)).toBe(assinar(vars));
  });

  test('o que já estava na assinatura continua nela', () => {
    const vars = { PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 };
    expect(assinar(vars, { publico: 'Outro público' })).not.toBe(assinar(vars));
    expect(comAmbiente(vars, () => assinaturaAula(sessao(), { ...AULA, objetivos: 'Outro objetivo' })))
      .not.toBe(assinar(vars));
  });
});

describe('aulaJaCompleta não aceita aula de outro dimensionamento', () => {
  let dir;
  const VARS = { PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 };

  // `aulaJaCompleta` exige o .txt oficial em disco, então a sessão precisa de
  // uma pasta de projeto de verdade.
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assinatura-dim-'));
    // `readMemory` lê de `<pastaProjeto>/scr/`, não da raiz do projeto.
    fs.mkdirSync(path.join(dir, 'scr'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'scr', 'aula01_conteudo.txt'), 'conteúdo da aula', 'utf-8');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const sessaoComAula = (estadoExtra) => {
    const s = sessao();
    s.pastaProjeto = dir;
    s.config.pastaProjeto = dir;
    s.estadoAulas = { '01': { estado: 'curta', ...estadoExtra } };
    return s;
  };

  test('aula gravada com o dimensionamento atual continua pronta', () => {
    comAmbiente(VARS, () => {
      const s = sessao();
      const pronta = sessaoComAula({ assinatura: assinaturaAula(s, AULA), dimensionamento: dimensionamentoAula(s) });
      expect(aulaJaCompleta(pronta, AULA, 0)).toBe(true);
    });
  });

  test('aula gravada sob outra meta deixa de contar como pronta', () => {
    // 900 e não 2000: acima de ~1.050 o limite da entrega medida corta tudo no
    // mesmo número, e aí não há diferença de dimensionamento para detectar.
    const { assinatura, dimensionamento } = comAmbiente({ ...VARS, PALAVRAS_MAX_POR_OBJETIVO: 900 }, () => {
      const s = sessao();
      return { assinatura: assinaturaAula(s, AULA), dimensionamento: dimensionamentoAula(s) };
    });
    comAmbiente(VARS, () => {
      expect(aulaJaCompleta(sessaoComAula({ assinatura, dimensionamento }), AULA, 0)).toBe(false);
    });
  });

  test('aula gravada antes do registro do dimensionamento não conta como pronta', () => {
    comAmbiente(VARS, () => {
      // Assinatura antiga: o hash sem o dimensionamento jamais coincide com o atual.
      expect(aulaJaCompleta(sessaoComAula({ assinatura: 'aacc11bb2233' }), AULA, 0)).toBe(false);
    });
  });
});

describe('a tela diz por que a aula está sendo refeita', () => {
  const VARS = { PALAVRAS_MAX_POR_OBJETIVO: 1200, EXEMPLOS_QTD_PADRAO: 1 };

  test('nomeia o valor anterior e o atual da meta por objetivo', () => {
    const antigo = comAmbiente({ ...VARS, PALAVRAS_MAX_POR_OBJETIVO: 900 }, () => dimensionamentoAula(sessao()));
    const msg = comAmbiente(VARS, () => {
      const s = sessao();
      s.estadoAulas = { '03': { estado: 'curta', dimensionamento: antigo } };
      return motivoDeRefazerPorDimensionamento(s, 2);
    });
    const atual = comAmbiente(VARS, () => dimensionamentoAula(sessao()));
    expect(msg).toContain('Aula 3');
    expect(msg).toContain(String(antigo.objetivo));
    expect(msg).toContain(String(atual.objetivo));
    expect(msg).toContain('será refeita');
  });

  test('mudança de exemplos e de escopo também é nomeada', () => {
    const antigo = comAmbiente({ ...VARS, EXEMPLOS_QTD_PADRAO: 3, EXEMPLOS_ESCOPO_PADRAO: 'aula' },
      () => dimensionamentoAula(sessao()));
    const msg = comAmbiente({ ...VARS, EXEMPLOS_ESCOPO_PADRAO: 'objetivo' }, () => {
      const s = sessao();
      s.estadoAulas = { '01': { estado: 'curta', dimensionamento: antigo } };
      return motivoDeRefazerPorDimensionamento(s, 0);
    });
    expect(msg).toContain('exemplos por seção de 3 para 1');
    expect(msg).toContain('escopo dos exemplos de "aula" para "objetivo"');
  });

  test('dimensionamento igual não produz mensagem — nada mudou', () => {
    const msg = comAmbiente(VARS, () => {
      const s = sessao();
      s.estadoAulas = { '01': { estado: 'curta', dimensionamento: dimensionamentoAula(s) } };
      return motivoDeRefazerPorDimensionamento(s, 0);
    });
    expect(msg).toBeNull();
  });

  test('aula inexistente não produz mensagem — é geração nova, não refação', () => {
    expect(comAmbiente(VARS, () => motivoDeRefazerPorDimensionamento(sessao(), 0))).toBeNull();
  });

  test('aula sem dimensionamento registrado é anunciada sem inventar número', () => {
    const msg = comAmbiente(VARS, () => {
      const s = sessao();
      s.estadoAulas = { '02': { estado: 'curta', assinatura: 'aacc11bb2233' } };
      return motivoDeRefazerPorDimensionamento(s, 1);
    });
    const atual = comAmbiente(VARS, () => dimensionamentoAula(sessao()));
    expect(msg).toContain('antes de o dimensionamento passar a ser registrado');
    expect(msg).toContain(String(atual.objetivo));
  });
});

describe('o servidor grava e anuncia', () => {
  const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');

  test('o dimensionamento entra na assinatura, junto do fingerprint da pesquisa', () => {
    expect(FONTE).toMatch(/pesquisaModulosFingerprint\(sess\), dimensionamentoAula\(sess\)/);
  });

  test('o dimensionamento é gravado em estadoAulas', () => {
    expect(FONTE).toMatch(/assinatura: assinaturaAula\(sess, aula\),\s*\n\s*dimensionamento: dimensionamentoAula\(sess\)/);
  });

  test('a mensagem sai antes de gerar, e não em pré-visualização nem em refazer tudo', () => {
    expect(FONTE).toMatch(/if \(!preview && !refazer\) \{[\s\S]{0,220}motivoDeRefazerPorDimensionamento\(sess, i\)[\s\S]{0,160}type: 'warning'/);
  });
});
