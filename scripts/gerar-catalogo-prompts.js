'use strict';

/**
 * @file Gera o "Catálogo de prompts" (docs/tutoriais/catalogo-de-prompts.md): para cada
 * skill de `skills.js`, a etapa a que se aplica, onde é usada no servidor, o modelo e o
 * texto completo dos prompts de sistema e do usuário.
 *
 * Tudo é extraído do código, então o catálogo nunca fica desatualizado:
 * - descrição: o comentário JSDoc acima da skill;
 * - "usado em": as chamadas `skills.<nome>(` em server.js e a rota ou função que as contém;
 * - prompts: a própria skill executada com campos de exemplo, exibidos como `{{campo}}`.
 *
 * Uso: `node scripts/gerar-catalogo-prompts.js` (já incluído em `npm run docs`). O teste
 * `tests/unit/documentacao.test.js` falha se o arquivo gravado estiver desatualizado.
 * Não chama a OpenAI nem lê dados de projetos.
 */
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const skills = require(path.join(raiz, 'skills.js'));
const fonteSkills = fs.readFileSync(path.join(raiz, 'skills.js'), 'utf-8');
const fonteServer = fs.readFileSync(path.join(raiz, 'server.js'), 'utf-8');
const destino = path.join(raiz, 'docs', 'tutoriais', 'catalogo-de-prompts.md');

// Grupos na ordem do pipeline. Skill nova sem grupo aparece em "Outros prompts".
const GRUPOS = [
  ['Etapa 1 — Configuração, metodologia e ementa', ['metodologiaSkill', 'ementaSkill']],
  ['Etapa 2 — Pesquisa web', ['temasDosObjetivosSkill', 'pesquisaWebSkill', 'pesquisaFallbackSkill', 'pesquisaModuloSkill']],
  ['Etapa 2.5 — Curadoria de temas', ['extrairTopicosSkill', 'consolidarCatalogoSkill']],
  ['Etapa 3 — Plano de ensino', ['planoEnsinoSkill']],
  ['Etapa 4 — Plano de aulas', ['planLessonsSkill', 'planoAulaSkill']],
  ['Etapa 5 — Conteúdo das aulas', ['roteiroAulaSkill', 'secaoConteudoSkill', 'expandirSecaoSkill', 'conteudoSkill']],
  ['Etapa 5★ — Revisão de qualidade', ['revisaoQualidadeSkill', 'revisaoSecaoSkill', 'coerenciaGlobalSkill']],
  ['Etapa 6 — Aplicação de melhorias', ['aplicarMelhoriasSkill', 'scoreAulaSkill', 'realinharPlanoAulaSkill']],
  ['Etapa 7 — Qualidade pedagógica e PPC', ['qualidadeSkill', 'qualidadeModuloSkill', 'recursosAulaSkill',
    'perfilEgressoSkill', 'competenciasSkill', 'perfilDocenteSkill', 'infraestruturaSkill', 'ppcAssemblySkill']]
];

// Valores numéricos de exemplo (somas como `index + 1` precisam de número).
// `exemplos` e `exemplosDaAula` entram aqui com valor > 0 de propósito: com 0 (ou
// com o proxy de texto, que vira NaN) as instruções de artefato somem do prompt e
// o catálogo documentaria um comportamento que não é o padrão do produto.
const NUMEROS = { index: 0, i: 0, aulaIndex: 0, indice: 0, total: 8, numAulas: 8, carga: 40, duracao: 90,
  metaPalavras: 2700, palavrasAtuais: 1500, exemplos: 1, exemplosDaAula: 1, exemplosPresentes: 0,
  ano: new Date().getFullYear() };

// Valor de exemplo que se comporta como texto, objeto ou lista e aparece como {{caminho}}.
function exemplo(caminho) {
  const texto = `{{${caminho}}}`;
  const alvo = function () {};
  return new Proxy(alvo, {
    get(_, prop) {
      if (prop === Symbol.toPrimitive) return () => texto;
      if (prop === 'toString' || prop === 'valueOf' || prop === 'toJSON') return () => texto;
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === 'length') return 1;
      if (prop in NUMEROS) return NUMEROS[prop];
      if (typeof String.prototype[prop] === 'function') return (...a) => String.prototype[prop].apply(texto, a);
      if (['map', 'filter', 'flatMap', 'slice', 'concat', 'sort'].includes(prop)) {
        return (fn) => [prop === 'map' || prop === 'flatMap' ? fn(exemplo(`${caminho}[0]`), 0) : exemplo(`${caminho}[0]`)];
      }
      if (prop === 'join') return () => texto;
      if (prop === 'forEach') return (fn) => fn(exemplo(`${caminho}[0]`), 0);
      if (prop === 'some' || prop === 'every') return () => true;
      if (prop === 'find') return () => exemplo(`${caminho}[0]`);
      if (prop === 'findIndex' || prop === 'indexOf') return () => 0;
      return exemplo(`${caminho}.${String(prop)}`);
    },
    // Chamado como função (ex.: callback opcional): devolve o próprio marcador.
    apply: () => texto,
    has: () => true
  });
}

// Blocos que o servidor monta já com quebra de linha inicial.
const BLOCOS = { pesquisaBloco: '\n\n{{pesquisaBloco}}' };

// Nomes de todos os parâmetros desestruturados nas skills. Necessário para skills que
// repassam o resto dos parâmetros (`...ctx`), já que o resto só copia chaves listadas.
const CHAVES = [...new Set([...fonteSkills.matchAll(/\(\{([^)]*?)\}\s*(?:=\s*\{\})?\)\s*(?:=>|\{)/g)]
  .flatMap(m => m[1].split(','))
  .map(p => p.trim().replace(/^\.\.\./, '').split(/[\s=:]/)[0])
  .filter(p => /^\w+$/.test(p)))];

function parametrosDeExemplo() {
  const valor = (prop) => (prop in NUMEROS ? NUMEROS[prop] : prop in BLOCOS ? BLOCOS[prop] : exemplo(String(prop)));
  return new Proxy({}, {
    get(_, prop) {
      if (typeof prop === 'symbol') return undefined;
      return valor(prop);
    },
    has: () => true,
    ownKeys: () => CHAVES,
    getOwnPropertyDescriptor: (_, prop) => ({ value: valor(prop), enumerable: true, configurable: true, writable: true })
  });
}

// Descrição = texto do bloco JSDoc acima de `const <nome> =`, sem as tags.
function descricao(nome) {
  const re = new RegExp(`/\\*\\*((?:(?!\\*/)[\\s\\S])*)\\*/\\s*(?://[^\\n]*\\n\\s*)*const ${nome} =`);
  const m = fonteSkills.match(re);
  if (!m) return '';
  const linhas = [];
  for (const l of m[1].split('\n').map(x => x.replace(/^\s*\*\s?/, ''))) {
    if (l.startsWith('@')) break;
    linhas.push(l);
  }
  return linhas.join(' ').replace(/\{@link ([^}]+)\}/g, '`$1`').replace(/\s+/g, ' ').trim();
}

// Rotas/funções do server.js que chamam a skill.
function usos(nome) {
  const linhas = fonteServer.split('\n');
  const achados = new Set();
  linhas.forEach((l, i) => {
    if (!l.includes(`skills.${nome}(`)) return;
    for (let j = i; j >= 0; j--) {
      const rota = linhas[j].match(/^app\.(get|post|put|delete|patch)\(\s*['"`]([^'"`]+)/);
      if (rota) { achados.add(`\`${rota[1].toUpperCase()} ${rota[2]}\``); break; }
      const fn = linhas[j].match(/^(?:async\s+)?function\s+(\w+)/);
      if (fn) { achados.add(`função \`${fn[1]}()\``); break; }
    }
  });
  return [...achados];
}

const cerca = (texto) => {
  const t = String(texto ?? '').trim();
  const crases = (t.match(/`{3,}/g) || []).reduce((n, s) => Math.max(n, s.length + 1), 3);
  return `${'`'.repeat(crases)}text\n${t}\n${'`'.repeat(crases)}`;
};

/**
 * Monta o Markdown do catálogo de prompts a partir do código atual.
 * @returns {string} Conteúdo de `docs/tutoriais/catalogo-de-prompts.md`.
 */
function gerarCatalogo() {
const nomes = Object.keys(skills).filter(k => /Skill$/.test(k) && typeof skills[k] === 'function');
const agrupados = new Set(GRUPOS.flatMap(([, lista]) => lista));
const grupos = GRUPOS
  .map(([titulo, lista]) => [titulo, lista.filter(n => nomes.includes(n))])
  .concat([['Outros prompts', nomes.filter(n => !agrupados.has(n))]])
  .filter(([, lista]) => lista.length);

// Âncora do título "Prompt `nome`" (o tema gera o id a partir do texto).
const ancora = (n) => `prompt-${n.toLowerCase()}`;
let md = `# Catálogo de prompts

Todos os prompts que o sistema envia à OpenAI, agrupados pela etapa a que se aplicam.
Cada prompt é uma *skill* de \`skills.js\`: a mensagem de **sistema** define o papel e as
regras do modelo; a mensagem do **usuário** leva os dados da etapa.

Os campos entre \`{{chaves}}\` são preenchidos em tempo de execução com os dados do curso
(ex.: \`{{nome}}\`, \`{{ementa}}\`, \`{{aula.titulo}}\`). Os blocos opcionais aparecem todos,
como se cada campo estivesse preenchido. Números de exemplo: aula 1 de 8, 90 minutos, 40 horas.

> Página gerada por \`scripts/gerar-catalogo-prompts.js\` a partir do código.
> Não edite à mão: altere a skill em \`skills.js\` e rode \`npm run docs\`.

## Resumo

| Prompt | Etapa | Usado em |
|---|---|---|
`;
for (const [titulo, lista] of grupos) {
  for (const n of lista) {
    md += `| [${n}](#${ancora(n)}) | ${titulo.split(' — ')[0]} | ${usos(n).join(', ') || '—'} |\n`;
  }
}

for (const [titulo, lista] of grupos) {
  md += `\n## ${titulo}\n`;
  lista.forEach((n, k) => {
    // Linha separando um prompt do anterior (estilizada no site por customCss em jsdoc.json).
    if (k > 0) md += '\n---\n';
    md += `\n### Prompt \`${n}\`\n\n`;
    const desc = descricao(n);
    if (desc) md += `**Aplica-se a:** ${desc}\n\n`;
    const u = usos(n);
    md += `**Usado em:** ${u.length ? u.join(', ') : 'não é chamado pelo servidor'}\n\n`;
    let s;
    try { s = skills[n](parametrosDeExemplo()); } catch (err) {
      md += `_Não foi possível montar o exemplo deste prompt (${err.message})._\n`;
      return;
    }
    md += `**Modelo padrão:** \`${s.model}\`${s.searchContextSize ? ` com busca web (contexto ${s.searchContextSize})` : ''}` +
      `${s.response_format ? ` · resposta em ${s.response_format.type === 'json_schema' ? 'JSON com schema' : 'JSON'}` : ''}\n\n`;
    md += `**Prompt de sistema**\n\n${cerca(s.system)}\n\n`;
    md += `**Prompt do usuário**\n\n${cerca(s.user)}\n`;
  });
}

return md;
}

module.exports = { gerarCatalogo, DESTINO: destino };

if (require.main === module) {
  const md = gerarCatalogo();
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, md, 'utf-8');
  const total = (md.match(/^### Prompt /gm) || []).length;
  console.log(`Catálogo de prompts: ${total} prompts → ${path.relative(raiz, destino)}`);
}
