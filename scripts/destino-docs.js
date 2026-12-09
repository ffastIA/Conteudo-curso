'use strict';

/**
 * @module scripts/destino-docs
 * @description Onde o site da documentação técnica (JSDoc) é gravado.
 *
 * Existe porque o repositório pode viver dentro de uma pasta sincronizada
 * (OneDrive, Dropbox): o site tem milhares de arquivos e é regerado a cada
 * mudança, então sincronizá-lo é puro tráfego — ele é gerado, está no
 * `.gitignore` e se refaz com `npm run docs`. `DOCS_API_DIR` tira esse peso da
 * pasta sincronizada sem mudar nada para quem não tem o problema.
 */
const path = require('node:path');

/**
 * Pasta de saída do site da documentação técnica.
 *
 * Sem `DOCS_API_DIR`, o padrão histórico `docs/api` dentro do repositório —
 * ninguém precisa configurar nada. Com ela, qualquer pasta da máquina, absoluta
 * ou relativa à raiz do projeto.
 * @returns {string} Caminho absoluto da pasta de saída.
 * @example
 * // DOCS_API_DIR=C:/local/docs-api
 * destinoDocs(); // 'C:\local\docs-api'
 */
function destinoDocs() {
  const raiz = path.join(__dirname, '..');
  const configurado = String(process.env.DOCS_API_DIR || '').trim();
  if (!configurado) return path.join(raiz, 'docs', 'api');
  return path.isAbsolute(configurado) ? configurado : path.join(raiz, configurado);
}

module.exports = { destinoDocs };
