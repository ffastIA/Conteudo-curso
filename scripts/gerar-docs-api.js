'use strict';

/**
 * @module scripts/gerar-docs-api
 * @description Gera o site da documentação técnica com o JSDoc, no destino que
 * {@link module:scripts/destino-docs} resolve. Existe para que o `-d` do JSDoc
 * respeite `DOCS_API_DIR`: a `destination` do `jsdoc.json` é fixa.
 * Uso: `npm run docs` (junto do catálogo de prompts) ou `npm run docs:api`.
 */
const { spawnSync } = require('node:child_process');
const { destinoDocs } = require('./destino-docs');

const pasta = destinoDocs();
// Sem `shell: true`, e chamando o entry point do JSDoc pelo próprio Node: no
// Windows o shell reparte os argumentos nos espaços, e o caminho padrão
// (`docs/api` dentro de uma pasta como "Engine Tecnologia/Gerador de conteudo")
// chegava picado. O JSDoc tratava os pedaços como arquivos de entrada e saía
// com "There are no input files to process" — sem gerar nada e sem erro visível.
const r = spawnSync(process.execPath, [require.resolve('jsdoc/jsdoc.js'), '-c', 'jsdoc.json', '-d', pasta], { stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status || 1);
console.log(`Documentação técnica em ${pasta}`);
