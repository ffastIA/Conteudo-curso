'use strict';

/**
 * @file Serve a documentação técnica gerada pelo JSDoc (`docs/api`) em
 * http://localhost:4000. O tema usa caminhos absolutos (`/_assets/...`), então as
 * páginas precisam ser abertas por um servidor, não direto do disco.
 * Uso: `npm run docs` (gera) e `npm run docs:ver` (abre).
 */
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');

const pasta = path.join(__dirname, '..', 'docs', 'api');
const porta = Number(process.env.DOCS_PORT) || 4000;

if (!fs.existsSync(path.join(pasta, 'index.html'))) {
  console.error('Documentação não encontrada em docs/api. Rode antes: npm run docs');
  process.exit(1);
}

express()
  .use(express.static(pasta, { extensions: ['html'] }))
  .listen(porta, '127.0.0.1', () => {
    console.log(`Documentação técnica em http://localhost:${porta}`);
  });
