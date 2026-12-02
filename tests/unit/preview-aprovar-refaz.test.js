'use strict';

/**
 * @module preview-aprovar-refaz.test
 * Testa a lógica de detecção de aulas existentes usada pelo handler btnAprovarPreview
 * (public/app.js) para decidir se deve chamar executarConteudo({ refazer: true }).
 */

// Lógica extraída do handler btnAprovarPreview:
// const temAulasCompletas = Object.values(state.estadoAulas || {}).some(e => ['completa', 'curta'].includes(e.estado));
function temAulasCompletas(estadoAulas) {
  return Object.values(estadoAulas || {}).some(e => ['completa', 'curta'].includes(e.estado));
}

describe('detecção de aulas existentes ao aprovar preview', () => {
  test('retorna false para estadoAulas vazio (primeira geração)', () => {
    expect(temAulasCompletas({})).toBe(false);
  });

  test('retorna false quando estadoAulas é null ou undefined', () => {
    expect(temAulasCompletas(null)).toBe(false);
    expect(temAulasCompletas(undefined)).toBe(false);
  });

  test('retorna true quando há aula com estado completa', () => {
    const estadoAulas = { '01': { estado: 'completa', palavras: 1200 } };
    expect(temAulasCompletas(estadoAulas)).toBe(true);
  });

  test('retorna true quando há aula com estado curta', () => {
    const estadoAulas = { '01': { estado: 'curta', palavras: 400 } };
    expect(temAulasCompletas(estadoAulas)).toBe(true);
  });

  test('retorna false quando todas as aulas estão incompletas', () => {
    const estadoAulas = {
      '01': { estado: 'incompleta', palavras: 200 },
      '02': { estado: 'incompleta', palavras: 150 },
    };
    expect(temAulasCompletas(estadoAulas)).toBe(false);
  });

  test('retorna true quando há mistura de completa e incompleta', () => {
    const estadoAulas = {
      '01': { estado: 'completa', palavras: 1200 },
      '02': { estado: 'incompleta', palavras: 200 },
    };
    expect(temAulasCompletas(estadoAulas)).toBe(true);
  });
});
