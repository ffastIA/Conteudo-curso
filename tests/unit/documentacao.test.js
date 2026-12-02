'use strict';

// Mantém a documentação técnica em dia com o código (ver CLAUDE.md, "Documentação"):
// 1. toda função exportada tem comentário JSDoc válido (mesmo critério de `npm run lint:docs`);
// 2. o catálogo de prompts (docs/tutoriais/catalogo-de-prompts.md) corresponde ao skills.js atual.
// Para corrigir uma falha: comente o que faltou e/ou rode `npm run docs:prompts`.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const raiz = path.join(__dirname, '../..');

describe('documentação técnica', () => {
  test('comentários JSDoc: nenhuma função exportada sem documentação nem bloco inválido', () => {
    const eslint = path.join(raiz, 'node_modules', 'eslint', 'bin', 'eslint.js');
    if (!fs.existsSync(eslint)) throw new Error('ESLint não instalado — rode `npm install`.');
    let saida;
    try {
      saida = execFileSync(process.execPath, [eslint, '.', '--format', 'json'], { cwd: raiz, encoding: 'utf-8', maxBuffer: 50 * 1024 * 1024 });
    } catch (err) {
      saida = err.stdout; // o ESLint sai com código ≠ 0 quando há erros; o JSON vem no stdout
      if (!saida) throw err;
    }
    const problemas = JSON.parse(saida).flatMap(r => r.messages.map(m =>
      `${path.relative(raiz, r.filePath)}:${m.line} ${m.message} (${m.ruleId})`));
    expect(problemas).toEqual([]);
  }, 60000);

  test('catálogo de prompts atualizado em relação ao skills.js', () => {
    const { gerarCatalogo, DESTINO } = require('../../scripts/gerar-catalogo-prompts');
    const gravado = fs.existsSync(DESTINO) ? fs.readFileSync(DESTINO, 'utf-8') : '';
    // Comparação sem diferença de quebra de linha (CRLF no Windows).
    const norm = (t) => t.replace(/\r\n/g, '\n');
    if (norm(gravado) !== norm(gerarCatalogo())) {
      throw new Error('Catálogo de prompts desatualizado — rode `npm run docs:prompts` e inclua o arquivo no commit.');
    }
  });
});
