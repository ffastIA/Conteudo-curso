'use strict';

/**
 * @file Estado inicial da interface (plano 029).
 *
 * O que se prova aqui é uma propriedade ESTÁTICA do HTML: numa carga fria,
 * exatamente uma seção de etapa nasce visível, e é a mesma etapa da pill que
 * nasce realçada. Asserção estrutural é legítima neste caso — o objeto da prova
 * é o próprio markup, não um comportamento.
 *
 * `public/style.css:299-300` define `.step-section { display: none }` e
 * `.step-section.active { display: block }`, e `goStep()` (`public/app.js`) é o
 * único lugar que limpa o `active`. Como não há bootstrap (nenhum
 * `DOMContentLoaded`, nenhum `goStep` em nível superior, e os três `<script>`
 * são `defer`), o que o HTML traz é o que o usuário vê até clicar em algo.
 *
 * Limite declarado: isto NÃO cobre a navegação em tempo de execução. O projeto
 * não tem jsdom nem ferramenta de DOM, então a transição entre etapas continua
 * sem teste automatizado. Dizer isso vale mais do que deixar a impressão de que
 * a navegação está coberta.
 */

const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf-8');

describe('a carga fria mostra uma etapa só', () => {
  test('exatamente uma seção de etapa nasce visível, e é a step0', () => {
    const visiveis = [...HTML.matchAll(/<section class="step-section active" id="(\w+)">/g)]
      .map(m => m[1]);
    expect(visiveis).toEqual(['step0']);
  });

  // Acrescentar uma etapa nova mexe em duas listas escritas à mão. Se só uma
  // for atualizada, a barra de navegação e as seções saem de sincronia.
  test('há uma pill para cada seção de etapa', () => {
    const secoes = [...HTML.matchAll(/<section class="step-section[^"]*" id="step(\w+)">/g)]
      .map(m => m[1]);
    const pills = [...HTML.matchAll(/<button class="step-pill[^"]*" data-step="(\w+)">/g)]
      .map(m => m[1]);
    expect(secoes).toHaveLength(9);
    expect(pills).toEqual(secoes);
  });

  // ESTA é a invariante de verdade, e não depende de 0 continuar sendo o início:
  // a etapa que a barra diz que estamos é a etapa que está na tela.
  test('a pill realçada é a mesma etapa da seção visível', () => {
    // Todas as ocorrências, não a primeira: com duas seções visíveis a barra
    // continuaria apontando uma só, e é exatamente essa discordância que o
    // usuário vê. Comparar só o primeiro casamento esconderia o defeito.
    const secoes = [...HTML.matchAll(/<section class="step-section active" id="step(\w+)">/g)]
      .map(m => m[1]);
    const pills = [...HTML.matchAll(/<button class="step-pill active" data-step="(\w+)">/g)]
      .map(m => m[1]);
    expect(secoes).toEqual(pills);
  });
});
