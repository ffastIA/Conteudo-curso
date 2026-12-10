'use strict';

/**
 * @module tests/unit/testes-limpam-o-que-criam
 * Guarda de higiene da suíte: todo arquivo de teste que cria pasta temporária
 * tem de apagá-la.
 *
 * Em 09/12/2026 havia 3277 entradas em %TEMP%, quase todas deixadas pela
 * própria suíte — ~610 pastas `gc-ultima-pasta-*`, uma por caso de teste por
 * execução, porque o `afterEach` apagava a variável de ambiente e esquecia a
 * pasta. Vazamento assim não quebra nada no dia em que nasce: só engorda. Esta
 * varredura existe para que o próximo arquivo de teste não repita o descuido.
 */

const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..', '..');
const dirTestes = path.join(raiz, 'tests');

/**
 * Lista recursiva dos arquivos `.test.js` da suíte.
 * @param {string} dir - Pasta a varrer.
 * @returns {string[]} Caminhos absolutos dos arquivos de teste.
 * @example arquivosDeTeste(path.join(__dirname, '..')) // => [...]
 */
function arquivosDeTeste(dir) {
  const achados = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) achados.push(...arquivosDeTeste(p));
    else if (e.name.endsWith('.test.js')) achados.push(p);
  }
  return achados;
}

const TODOS = arquivosDeTeste(dirTestes);
const COM_PASTA_TEMP = TODOS
  // Este arquivo fala de `mkdtempSync` sem chamá-lo: senão ele se acusaria.
  .filter(p => p !== __filename)
  .map(p => ({ caminho: p, fonte: fs.readFileSync(p, 'utf-8') }))
  .filter(a => a.fonte.includes('mkdtempSync'))
  .map(a => [path.relative(raiz, a.caminho).split(path.sep).join('/'), a.fonte]);

describe('todo teste apaga a pasta temporária que cria', () => {
  test('a varredura encontra arquivos (senão ela não prova nada)', () => {
    expect(TODOS.length).toBeGreaterThan(50);
    expect(COM_PASTA_TEMP.length).toBeGreaterThan(5);
  });

  test.each(COM_PASTA_TEMP)('%s remove o que cria', (_nome, fonte) => {
    // `force: true` importa: sem ele um teste que já apagou a pasta derruba a
    // limpeza dos demais, e o vazamento volta pela porta dos fundos.
    expect(fonte).toMatch(/rmSync\([^)]*recursive:\s*true/);
    expect(fonte).toMatch(/force:\s*true/);
  });

  // Onde há registro de pastas, `mkdtempSync` só pode aparecer dentro do helper
  // que registra. Em 09/12/2026 uma chamada solta driblou o `novaPasta()` deste
  // arquivo e vazou `gc-atomico-*` mesmo com a limpeza no lugar: a varredura de
  // texto vê o `rmSync` e não vê quem deixou de passar por ele.
  test.each(COM_PASTA_TEMP.filter(([, f]) => f.includes('pastasCriadas')))(
    '%s cria pasta só pelo helper que registra', (_nome, fonte) => {
      const chamadas = fonte.match(/mkdtempSync\(/g) || [];
      expect(chamadas).toHaveLength(1);
    });

  // A limpeza tem de estar num gancho de encerramento. Um `rmSync` solto no meio
  // de um teste não roda quando o teste falha antes dele.
  test.each(COM_PASTA_TEMP)('%s limpa em afterEach ou afterAll', (_nome, fonte) => {
    expect(/afterEach\(|afterAll\(/.test(fonte)).toBe(true);
  });
});
