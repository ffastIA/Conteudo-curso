'use strict';

/**
 * @module similaridade-detector-mudanca.test
 * Cobre a change `deteccao-de-mudanca-no-ciclo` (plano 017).
 *
 * `textSimilarity` compara, por padrão, só as primeiras 120 palavras — amostra
 * adequada ao uso original (detectar duplicação ENTRE aulas, onde a abertura já
 * denuncia a cópia). Ela virou também o detector de "esta aula mudou" no ciclo
 * de melhorias, e aí a amostra inverte o resultado: uma aula longa com a
 * introdução preservada e o corpo inteiro reescrito mede ≈ 1,00.
 *
 * A consequência era o relatório declarar "Nenhuma nova implementação detectada
 * neste ciclo" depois de um ciclo que reescreveu o curso.
 */

jest.mock('openai');

const { textSimilarity } = require('../../server');

/** Introdução longa o bastante para ocupar sozinha a amostra padrão de 120 palavras. */
const INTRO = Array.from({ length: 130 }, (_, i) => `introducao${i}`).join(' ');
const CORPO_ANTIGO = Array.from({ length: 300 }, (_, i) => `antigo${i}`).join(' ');
const CORPO_NOVO = Array.from({ length: 300 }, (_, i) => `reescrito${i}`).join(' ');

describe('textSimilarity como detector de mudança', () => {
  test('a amostra padrão não enxerga reescrita além da abertura', () => {
    const antes = `${INTRO} ${CORPO_ANTIGO}`;
    const depois = `${INTRO} ${CORPO_NOVO}`;
    // Só a introdução entra nas 120 primeiras palavras — e ela não mudou.
    expect(textSimilarity(antes, depois)).toBeGreaterThan(0.9);
  });

  test('com o texto inteiro, a mesma reescrita aparece', () => {
    const antes = `${INTRO} ${CORPO_ANTIGO}`;
    const depois = `${INTRO} ${CORPO_NOVO}`;
    expect(textSimilarity(antes, depois, { limitePalavras: Infinity })).toBeLessThan(0.5);
  });

  test('texto realmente inalterado continua medindo 1 nos dois modos', () => {
    const texto = `${INTRO} ${CORPO_ANTIGO}`;
    expect(textSimilarity(texto, texto)).toBe(1);
    expect(textSimilarity(texto, texto, { limitePalavras: Infinity })).toBe(1);
  });

  test('o padrão continua sendo a amostra — nenhum chamador muda por omissão', () => {
    const antes = `${INTRO} ${CORPO_ANTIGO}`;
    const depois = `${INTRO} ${CORPO_NOVO}`;
    expect(textSimilarity(antes, depois))
      .toBe(textSimilarity(antes, depois, { limitePalavras: 120 }));
  });

  test('textos curtos medem igual nos dois modos (a amostra não os alcança)', () => {
    const a = 'conceito fundamental sobre variáveis declaradas no escopo global';
    const b = 'conceito fundamental sobre funções declaradas no escopo global';
    expect(textSimilarity(a, b)).toBe(textSimilarity(a, b, { limitePalavras: Infinity }));
  });
});

describe('os chamadores escolhem conscientemente', () => {
  const fs = require('fs');
  const path = require('path');
  const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');

  // Detectores de mudança (antes × depois do MESMO texto) precisam do inteiro;
  // detectores de duplicação (um texto × OUTRO) ficam na amostra, que é
  // suficiente e mais barata.
  //
  // Ancorado nas chamadas em si, não em contagem de ocorrências: contar
  // `textSimilarity(` no arquivo pegaria também os `@example` do JSDoc e
  // quebraria o teste a cada melhoria de comentário.
  test('a métrica do ciclo de melhorias compara a aula inteira', () => {
    expect(FONTE).toContain("textSimilarity(textoAntigo || '', textoMesclado, { limitePalavras: Infinity })");
  });

  test('a verificação de seção reescrita compara a seção inteira', () => {
    expect(FONTE).toContain('textSimilarity(corpoAntigo, corpoSanitizado, { limitePalavras: Infinity })');
  });

  test('o realinhamento do plano compara o trecho inteiro', () => {
    expect(FONTE).toContain('textSimilarity(planoAntigoSemHeading, corpo, { limitePalavras: Infinity })');
  });

  test('a detecção de duplicação entre aulas permanece na amostra', () => {
    expect(FONTE).toContain('textSimilarity(aula.texto, aulas[j].texto)');
    expect(FONTE).toContain('textSimilarity(texto1, outro)');
  });
});
