'use strict';

const { calcularCusto } = require('../../observabilidade');
const custo = require('../../custo');

const PRECOS = { porMilhaoDeTokens: { 'gpt-4o': { entrada: 2.5, saida: 10 }, 'gpt-4o-mini': { entrada: 0.15, saida: 0.6 } } };

describe('custo = tabela × usage', () => {
  test('calcularCusto usa entrada e saída por milhão de tokens', () => {
    expect(calcularCusto({ prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }, 'gpt-4o', PRECOS)).toBeCloseTo(12.5, 6);
    expect(calcularCusto({ prompt_tokens: 2000, completion_tokens: 500 }, 'gpt-4o-mini', PRECOS)).toBeCloseTo(0.0006, 6);
  });
  test('modelo sem preço → null', () => {
    expect(calcularCusto({ prompt_tokens: 10, completion_tokens: 10 }, 'modelo-x', PRECOS)).toBeNull();
  });
});

// A soma de perfis existe porque as Etapas 2 e 2.5 gastam em dois papéis. O que
// precisa ficar preso é que compor não inventa número: o total tem de ser o mesmo
// que somar as partes na mão.
describe('estimarEtapaComposta', () => {
  const modelos = { pesquisa: 'gpt-4o', economia: 'gpt-4o-mini' };
  const opts = { modelos, precos: PRECOS };

  test('duas partes com modelos diferentes somam as duas estimativas isoladas', () => {
    const a = custo.estimarEtapa('temas-objetivos', { unidades: 1, ...opts });
    const b = custo.estimarEtapa('pesquisa-curso', { unidades: 4, ...opts });
    const total = custo.estimarEtapaComposta('pesquisa-curso', {
      partes: [{ etapa: 'temas-objetivos', unidades: 1 }, { etapa: 'pesquisa-curso', unidades: 4 }], ...opts
    });
    expect(a.modelo).not.toBe(b.modelo); // senão o teste não prova nada sobre papéis
    expect(total.tokens.total).toBe(a.tokens.total + b.tokens.total);
    expect(total.custoUsd.esperado).toBeCloseTo(a.custoUsd.esperado + b.custoUsd.esperado, 4);
  });

  test('a faixa é a do total, não a soma das faixas arredondadas', () => {
    const t = custo.estimarEtapaComposta('curadoria', {
      partes: [{ etapa: 'curadoria-extracao', unidades: 4 }, { etapa: 'curadoria-consolidacao', unidades: 1 }], ...opts
    });
    expect(t.custoUsd.minimo).toBeCloseTo(t.custoUsd.esperado * 0.7, 4);
    expect(t.custoUsd.maximo).toBeCloseTo(t.custoUsd.esperado * 1.6, 4);
    expect(t.tokens.minimo).toBe(Math.round(t.tokens.total * 0.7));
  });

  test('parte com zero unidades não altera o total nem quebra a faixa', () => {
    const base = { partes: [{ etapa: 'curadoria-consolidacao', unidades: 1 }], ...opts };
    const so = custo.estimarEtapaComposta('curadoria', base);
    const comZero = custo.estimarEtapaComposta('curadoria', {
      partes: [{ etapa: 'curadoria-extracao', unidades: 0 }, { etapa: 'curadoria-consolidacao', unidades: 1 }], ...opts
    });
    expect(comZero.tokens.total).toBe(so.tokens.total);
    expect(comZero.custoUsd.esperado).toBeCloseTo(so.custoUsd.esperado, 4);
    expect(comZero.custoUsd.minimo).toBeLessThanOrEqual(comZero.custoUsd.esperado);
  });

  test('todas as partes com zero unidades é total zero, e não null', () => {
    const t = custo.estimarEtapaComposta('curadoria', {
      partes: [{ etapa: 'curadoria-extracao', unidades: 0 }, { etapa: 'curadoria-consolidacao', unidades: 0 }], ...opts
    });
    expect(t).not.toBeNull();
    expect(t.tokens.total).toBe(0);
    expect(t.custoUsd.esperado).toBe(0);
  });

  test('perfil inexistente é ignorado; só nenhuma parte válida dá null', () => {
    const t = custo.estimarEtapaComposta('x', {
      partes: [{ etapa: 'nao-existe', unidades: 3 }, { etapa: 'curadoria-consolidacao', unidades: 1 }], ...opts
    });
    expect(t.partes).toHaveLength(1);
    expect(custo.estimarEtapaComposta('x', { partes: [{ etapa: 'nao-existe', unidades: 3 }], ...opts })).toBeNull();
    expect(custo.estimarEtapaComposta('x', { partes: [], ...opts })).toBeNull();
  });

  // Somar zero por um modelo sem preço entregaria um número menor com cara de
  // completo — pior que não ter número, porque o usuário não tem como desconfiar.
  test('uma parte sem preço anula o custo do total inteiro', () => {
    const t = custo.estimarEtapaComposta('pesquisa-curso', {
      partes: [{ etapa: 'temas-objetivos', unidades: 1 }, { etapa: 'pesquisa-curso', unidades: 2 }],
      modelos: { pesquisa: 'modelo-sem-preco', economia: 'gpt-4o-mini' }, precos: PRECOS
    });
    expect(t.custoUsd).toBeNull();
    expect(t.tokens.total).toBeGreaterThan(0); // tokens continuam contados
  });

  test('a unidade exibida é a da parte que domina o gasto', () => {
    const t = custo.estimarEtapaComposta('pesquisa-curso', {
      partes: [{ etapa: 'temas-objetivos', unidades: 1 }, { etapa: 'pesquisa-curso', unidades: 4 }], ...opts
    });
    expect(t.unidade).toBe('consulta');
    expect(t.unidades).toBe(4);
  });
});

describe('estimarEtapa', () => {
  const modelos = { pesquisa: 'gpt-4o', economia: 'gpt-4o-mini' };

  test('faixa mínimo ≤ esperado ≤ máximo e escala com as unidades', () => {
    const e3 = custo.estimarEtapa('conteudo', { unidades: 3, modelos, precos: PRECOS });
    const e6 = custo.estimarEtapa('conteudo', { unidades: 6, modelos, precos: PRECOS });
    expect(e3.estimativa).toBe(true);
    expect(e3.custoUsd.minimo).toBeLessThanOrEqual(e3.custoUsd.esperado);
    expect(e3.custoUsd.esperado).toBeLessThanOrEqual(e3.custoUsd.maximo);
    expect(e6.tokens.total).toBe(e3.tokens.total * 2);
  });

  test('estimativa de 3 aulas cobre o custo real da linha de base (US$ 0,056 de conteúdo)', () => {
    const e = custo.estimarEtapa('conteudo', { unidades: 3, modelos, precos: PRECOS });
    expect(e.custoUsd.minimo).toBeLessThanOrEqual(0.056);
    expect(e.custoUsd.maximo).toBeGreaterThanOrEqual(0.056);
  });

  test('pesquisa por módulo usa o modelo de pesquisa; zero unidades → zero', () => {
    const e = custo.estimarEtapa('pesquisa-modulos', { unidades: 3, modelos, precos: PRECOS });
    expect(e.modelo).toBe('gpt-4o');
    expect(e.custoUsd.esperado).toBeGreaterThan(0.1);
    expect(custo.estimarEtapa('revisao', { unidades: 0, modelos, precos: PRECOS }).tokens.total).toBe(0);
  });

  test('modelo sem preço → custo nulo; etapa desconhecida → null', () => {
    expect(custo.estimarEtapa('conteudo', { unidades: 1, modelos: { economia: 'x' }, precos: PRECOS }).custoUsd).toBeNull();
    expect(custo.estimarEtapa('outra', { unidades: 1, modelos, precos: PRECOS })).toBeNull();
  });
});

describe('orçamento', () => {
  test('sem ORCAMENTO_USD nenhuma trava é aplicada', () => {
    expect(custo.lerOrcamento({})).toBeNull();
    expect(custo.verificarOrcamento({ acumulado: 999, estimativa: 999, env: {} })).toBeNull();
  });
  test('valores inválidos ou zero desligam a trava', () => {
    expect(custo.lerOrcamento({ ORCAMENTO_USD: 'abc' })).toBeNull();
    expect(custo.lerOrcamento({ ORCAMENTO_USD: '0' })).toBeNull();
    expect(custo.lerOrcamento({ ORCAMENTO_USD: '5' })).toBe(5);
  });
  test('acumulado + estimativa acima do teto → erro com custo e teto na mensagem', () => {
    const err = custo.verificarOrcamento({ acumulado: 0.9, estimativa: 0.2, env: { ORCAMENTO_USD: '1' } });
    expect(err.code).toBe('ORCAMENTO_EXCEDIDO');
    expect(err.message).toMatch(/0\.9000/);
    expect(err.message).toMatch(/US\$ 1\.00/);
  });
  test('exatamente no teto passa', () => {
    expect(custo.verificarOrcamento({ acumulado: 0.8, estimativa: 0.2, env: { ORCAMENTO_USD: '1' } })).toBeNull();
  });
  test('estimarCustoChamada cresce com o prompt e com max_tokens', () => {
    const curto = custo.estimarCustoChamada({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'oi' }], max_tokens: 100 }, PRECOS);
    const longo = custo.estimarCustoChamada({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'x'.repeat(40_000) }], max_tokens: 8000 }, PRECOS);
    expect(longo).toBeGreaterThan(curto);
    expect(custo.estimarCustoChamada({ model: 'sem-preco', messages: [] }, PRECOS)).toBe(0);
  });
});

describe('disjuntor', () => {
  test('abre após N falhas consecutivas, fecha após a espera e zera com sucesso', () => {
    let t = 0;
    const d = custo.criarDisjuntor({ limite: 3, esperaMs: 1000, agora: () => t });
    d.falha(); d.falha();
    expect(d.verificar()).toBeNull();
    d.falha();
    expect(d.verificar().code).toBe('DISJUNTOR_ABERTO');
    t = 1001;
    expect(d.verificar()).toBeNull();
    d.falha(); d.falha(); d.sucesso(); d.falha(); d.falha();
    expect(d.verificar()).toBeNull();
  });
});
