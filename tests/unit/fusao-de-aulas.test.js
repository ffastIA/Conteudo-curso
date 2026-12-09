'use strict';

/**
 * @module tests/unit/fusao-de-aulas
 * @description Rede de segurança da Etapa 4: fundir o excesso pequeno em vez de
 * bloquear o usuário.
 *
 * Um curso de 20 que a IA divide em 21 tem UMA aula de fragmentação. Mandar o
 * usuário à curadoria retirar um tema por isso é desproporcional — e quando os
 * temas aprovados cabem folgadamente nas aulas, é também o diagnóstico errado.
 *
 * O que a fusão NÃO pode fazer é perder conteúdo. Por isso ela une títulos e
 * objetivos das duas aulas, preserva o módulo, e nunca atravessa a fronteira
 * entre módulos do plano de ensino.
 */

jest.mock('openai');
const { fundirAulasExcedentes, toleranciaFusaoAulas } = require('../../server');

const aula = (titulo, modulo, objetivos = '') => ({ titulo, modulo, objetivos });

describe('fundirAulasExcedentes', () => {
  test('sem excesso não mexe em nada', () => {
    const entrada = [aula('A', 'M1'), aula('B', 'M1')];
    const r = fundirAulasExcedentes(entrada, 2);
    expect(r.aulas).toEqual(entrada);
    expect(r.fusoes).toEqual([]);
  });

  test('uma aula a mais vira uma fusão', () => {
    const r = fundirAulasExcedentes([aula('A', 'M1'), aula('B', 'M1'), aula('C', 'M1')], 2);
    expect(r.aulas).toHaveLength(2);
    expect(r.fusoes).toHaveLength(1);
  });

  test('duas a mais viram duas fusões', () => {
    const entrada = Array.from({ length: 6 }, (_, i) => aula(`A${i}`, 'M1'));
    const r = fundirAulasExcedentes(entrada, 4);
    expect(r.aulas).toHaveLength(4);
    expect(r.fusoes).toHaveLength(2);
  });

  test('o título resultante carrega os dois títulos', () => {
    const r = fundirAulasExcedentes([aula('Rotas', 'M1'), aula('Views', 'M1')], 1);
    expect(r.aulas[0].titulo).toBe('Rotas e Views');
  });

  test('os objetivos das duas sobrevivem', () => {
    const r = fundirAulasExcedentes([
      aula('Rotas', 'M1', 'declarar rotas'),
      aula('Views', 'M1', 'escrever views')
    ], 1);
    expect(r.aulas[0].objetivos).toBe('declarar rotas; escrever views');
  });

  test('o módulo é preservado', () => {
    const r = fundirAulasExcedentes([aula('A', 'Fundamentos'), aula('B', 'Fundamentos')], 1);
    expect(r.aulas[0].modulo).toBe('Fundamentos');
  });

  test('o relato nomeia o que foi fundido', () => {
    const r = fundirAulasExcedentes([aula('Rotas', 'M1'), aula('Views', 'M1')], 1);
    expect(r.fusoes[0]).toBe('"Rotas" + "Views" → "Rotas e Views"');
  });

  test('não atravessa a fronteira de módulo', () => {
    // Só M2 tem par adjacente: a fusão tem de cair ali.
    const r = fundirAulasExcedentes([
      aula('A', 'M1'), aula('B', 'M2'), aula('C', 'M2')
    ], 2);
    expect(r.aulas).toHaveLength(2);
    expect(r.aulas.map(a => a.titulo)).toEqual(['A', 'B e C']);
  });

  test('sem nenhum par no mesmo módulo, não funde e devolve o que recebeu', () => {
    const entrada = [aula('A', 'M1'), aula('B', 'M2'), aula('C', 'M3')];
    const r = fundirAulasExcedentes(entrada, 2);
    expect(r.aulas).toHaveLength(3); // continua divergente: quem decide é o usuário
    expect(r.fusoes).toEqual([]);
  });

  test('escolhe o par mais parecido dentro do módulo', () => {
    const r = fundirAulasExcedentes([
      aula('Infraestrutura de rede', 'M1', 'cabeamento e switches'),
      aula('Culinária italiana', 'M1', 'massas e molhos'),
      aula('Culinária italiana avançada', 'M1', 'massas e molhos recheados')
    ], 2);
    expect(r.aulas.map(a => a.titulo))
      .toEqual(['Infraestrutura de rede', 'Culinária italiana e Culinária italiana avançada']);
  });

  test('aulas sem módulo contam como o mesmo módulo', () => {
    const r = fundirAulasExcedentes([{ titulo: 'A' }, { titulo: 'B' }], 1);
    expect(r.aulas).toHaveLength(1);
    expect(r.aulas[0].titulo).toBe('A e B');
  });
});

describe('toleranciaFusaoAulas', () => {
  const original = process.env.PLANO_AULA_TOLERANCIA_FUSAO;
  afterEach(() => {
    if (original === undefined) delete process.env.PLANO_AULA_TOLERANCIA_FUSAO;
    else process.env.PLANO_AULA_TOLERANCIA_FUSAO = original;
  });

  test('padrão 2 sem variável', () => {
    delete process.env.PLANO_AULA_TOLERANCIA_FUSAO;
    expect(toleranciaFusaoAulas()).toBe(2);
  });

  test('zero é respeitado — desliga a fusão', () => {
    process.env.PLANO_AULA_TOLERANCIA_FUSAO = '0';
    expect(toleranciaFusaoAulas()).toBe(0);
  });

  test('valor inválido cai no padrão', () => {
    process.env.PLANO_AULA_TOLERANCIA_FUSAO = 'muitas';
    expect(toleranciaFusaoAulas()).toBe(2);
  });

  test('negativo cai no padrão', () => {
    process.env.PLANO_AULA_TOLERANCIA_FUSAO = '-1';
    expect(toleranciaFusaoAulas()).toBe(2);
  });

  test('lido por chamada, não na carga do módulo', () => {
    process.env.PLANO_AULA_TOLERANCIA_FUSAO = '5';
    expect(toleranciaFusaoAulas()).toBe(5);
    process.env.PLANO_AULA_TOLERANCIA_FUSAO = '1';
    expect(toleranciaFusaoAulas()).toBe(1);
  });
});
