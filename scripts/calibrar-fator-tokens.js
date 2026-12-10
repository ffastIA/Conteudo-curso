#!/usr/bin/env node
'use strict';

/**
 * @file Mede o fator de conversão palavra→token com dados reais e compara com o
 * valor configurado (`TOKENS_POR_PALAVRA` em `conteudo-secoes.js`).
 *
 * Esse fator é o que dimensiona o `max_tokens` de cada chamada de geração
 * (change `orcamento-de-saida-derivado-da-meta`). Se o fator real subir acima do
 * configurado, a margem de segurança encolhe em silêncio e o truncamento volta
 * — por isso ele precisa sair de medição, não de chute.
 *
 * A fonte é a linha de base em `docs/baseline/<curso>/`: os tokens de saída
 * registrados em `geracao_log.json` contra as palavras efetivamente escritas nos
 * `aula{NN}_conteudo.txt`.
 *
 * Uso:
 *   node scripts/calibrar-fator-tokens.js
 *
 * Saída: o fator medido por curso e no agregado, e um aviso quando o medido
 * ultrapassa o configurado. Não chama a OpenAI nem lê dados de projetos reais.
 */

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const BASELINE_DIR = path.join(RAIZ, 'docs', 'baseline');
const { contarPalavras, TOKENS_POR_PALAVRA, MARGEM_ORCAMENTO } = require(path.join(RAIZ, 'conteudo-secoes'));

/**
 * Mede tokens de saída e palavras geradas de um curso da linha de base.
 * @param {string} dir - Pasta do curso em `docs/baseline/`.
 * @returns {?{curso: string, tokens: number, palavras: number, fator: number}}
 *   `null` quando a pasta não tem os dois lados da conta.
 */
/**
 * Lê o log de geração de uma pasta, aceitando os dois formatos.
 *
 * `.jsonl` é o formato de acréscimo adotado em 10/12/2026; `.json` é o array
 * anterior, que segue nos projetos dos usuários e na linha de base versionada.
 * Linha ilegível é ignorada: numa escrita por acréscimo, uma interrupção corrompe
 * a última linha, não o arquivo.
 * @param {string} dir - Pasta que contém o log.
 * @returns {Array<Object>} Entradas na ordem em que foram gravadas.
 * @example lerGeracaoLog('docs/baseline/capcut') // => [{ etapa: 'conteudo', ... }]
 */
function lerGeracaoLog(dir) {
  const jsonl = path.join(dir, 'geracao_log.jsonl');
  if (fs.existsSync(jsonl)) {
    const entradas = [];
    for (const linha of fs.readFileSync(jsonl, 'utf-8').split('\n')) {
      if (!linha.trim()) continue;
      try { entradas.push(JSON.parse(linha)); } catch { /* linha truncada */ }
    }
    return entradas;
  }
  try {
    const bruto = JSON.parse(fs.readFileSync(path.join(dir, 'geracao_log.json'), 'utf-8'));
    return Array.isArray(bruto) ? bruto : (bruto.chamadas || bruto.linhas || []);
  } catch { return []; }
}

function medirCurso(dir) {
  const registros = lerGeracaoLog(dir);
  if (!registros.length) return null;

  const tokens = registros
    .filter(r => r.etapa === 'conteudo')
    .reduce((soma, r) => soma + (r.tokens?.saida || 0), 0);

  const palavras = fs.readdirSync(dir)
    .filter(f => /^aula\d+_conteudo\.txt$/.test(f))
    .reduce((soma, f) => soma + contarPalavras(fs.readFileSync(path.join(dir, f), 'utf-8')), 0);

  if (!tokens || !palavras) return null;
  return { curso: path.basename(dir), tokens, palavras, fator: tokens / palavras };
}

/**
 * Mede o fator em todos os cursos da linha de base.
 * @param {string} [baselineDir=docs/baseline] - Pasta raiz da linha de base.
 * @returns {{cursos: Object[], fatorAgregado: ?number}}
 */
function calibrar(baselineDir = BASELINE_DIR) {
  if (!fs.existsSync(baselineDir)) return { cursos: [], fatorAgregado: null };
  const cursos = fs.readdirSync(baselineDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => medirCurso(path.join(baselineDir, d.name)))
    .filter(Boolean);

  const tokens = cursos.reduce((s, c) => s + c.tokens, 0);
  const palavras = cursos.reduce((s, c) => s + c.palavras, 0);
  return { cursos, fatorAgregado: palavras ? tokens / palavras : null };
}

function main() {
  const { cursos, fatorAgregado } = calibrar();

  if (!cursos.length) {
    console.error('Nenhuma linha de base utilizável em docs/baseline/<curso>/ ' +
      '(é preciso geracao_log.json com etapa "conteudo" e os aula{NN}_conteudo.txt).');
    process.exit(1);
  }

  console.log('Fator de conversão palavra→token — medido na linha de base\n');
  for (const c of cursos) {
    console.log(`  ${c.curso.padEnd(20)} ${String(c.tokens).padStart(7)} tokens / ` +
      `${String(c.palavras).padStart(6)} palavras = ${c.fator.toFixed(3)}`);
  }
  console.log(`\n  agregado: ${fatorAgregado.toFixed(3)} tokens/palavra`);
  console.log(`  configurado (TOKENS_POR_PALAVRA): ${TOKENS_POR_PALAVRA}`);

  if (fatorAgregado > TOKENS_POR_PALAVRA) {
    const margemReal = (TOKENS_POR_PALAVRA / fatorAgregado) * MARGEM_ORCAMENTO;
    console.log(`\n⚠️  O fator medido superou o configurado. A margem efetiva caiu de ` +
      `${MARGEM_ORCAMENTO} para ${margemReal.toFixed(2)} — eleve TOKENS_POR_PALAVRA ` +
      `antes que o truncamento volte.`);
    process.exitCode = 1;
    return;
  }

  const margemReal = (TOKENS_POR_PALAVRA / fatorAgregado) * MARGEM_ORCAMENTO;
  console.log(`\n✅ Configurado acima do medido — margem efetiva de ${margemReal.toFixed(2)} ` +
    `(nominal ${MARGEM_ORCAMENTO}). Errar para cima é o lado seguro.`);
}

module.exports = { calibrar, medirCurso };

if (require.main === module) main();
