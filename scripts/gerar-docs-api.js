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
const r = spawnSync('jsdoc', ['-c', 'jsdoc.json', '-d', pasta], { stdio: 'inherit', shell: true });
if (r.status !== 0) process.exit(r.status || 1);
console.log(`Documentação técnica em ${pasta}`);
