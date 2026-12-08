'use strict';

/**
 * @module preview-aprovar-refaz.test
 * Testa a lógica de detecção de aulas existentes usada pelo handler btnAprovarPreview
 * (public/app.js) para decidir se deve chamar executarConteudo({ refazer: true }).
 */

const fs = require('node:fs');
const path = require('node:path');
const APP = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'app.js'), 'utf-8');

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

describe('trava de duplo clique do botão de aprovar a prévia', () => {
  // O handler desabilita o botão ao aprovar. Enquanto nada o reabilitava, quem
  // aprovasse uma prévia e pedisse outra ("Gerar Novo Exemplo", "Pré-visualizar"
  // de novo, ou voltando à Etapa 5) via o botão reaparecer MORTO: as ações da
  // prévia voltavam a ser exibidas, mas `disabled` continuava `true` da rodada
  // anterior, e só recarregar a página devolvia a etapa.
  test('o botão é desabilitado exatamente uma vez — ao ser clicado', () => {
    const desabilita = APP.match(/getElementById\('btnAprovarPreview'\)\.disabled = true/g) || [];
    expect(desabilita).toHaveLength(1);
  });

  test('a conclusão da prévia reabilita o botão antes de exibir as ações', () => {
    const reabilita = APP.indexOf("getElementById('btnAprovarPreview').disabled = false");
    const exibeAcoes = APP.indexOf("getElementById('previewAcoes').style.display = ''");
    expect(reabilita).toBeGreaterThan(-1);
    expect(exibeAcoes).toBeGreaterThan(reabilita); // reabilitar antes de mostrar
  });

  test('a reabilitação está dentro de executarPreview, não em outro fluxo', () => {
    const daPrevia = APP.slice(APP.indexOf('async function executarPreview'));
    const trecho = daPrevia.slice(0, daPrevia.indexOf('onError()'));
    expect(trecho).toContain("getElementById('btnAprovarPreview').disabled = false");
  });
});
