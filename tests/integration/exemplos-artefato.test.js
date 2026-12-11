'use strict';

/**
 * @file Exemplos como artefato de primeira classe (change exemplos-como-artefato).
 *
 * Esta é a suíte que exercita o PADRÃO DE PRODUÇÃO (1 exemplo por objetivo). O
 * `tests/setup-env.js` fixa `EXEMPLOS_QTD_PADRAO=0` para a suíte herdada, cujas
 * fixtures nunca teriam artefato — o modelo simulado devolve texto enlatado e não
 * obedece a prompt. Aqui as fixtures trazem blocos `#### Exemplo N` de verdade.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');
const conteudoSecoes = require('../../conteudo-secoes');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-exemplos');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso de Exemplos',
  publico: 'Desenvolvedores júnior',
  carga: '1',
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender laços',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};

const palavras = (n, p = 'conteudo') => Array.from({ length: n }, () => p).join(' ');
const ROTEIRO = JSON.stringify({ secoes: [
  { titulo: 'Laços de repetição', objetivo: 'Usar for', tipo: 'teorica' },
  { titulo: 'Funções puras', objetivo: 'Escrever funções', tipo: 'pratica' }
] });

// Seção COM artefato: prosa suficiente para a meta, mais os blocos numerados.
const secCom = (titulo, exemplos = 1, prosa = 700) =>
  `## ${titulo}\n\n### Fundamentação técnica\n\n${palavras(prosa)}\n\n` +
  `### Exemplos práticos\n\nUma analogia em prosa.\n\n` +
  Array.from({ length: exemplos }, (_, i) =>
    `#### Exemplo ${i + 1} — Caso ${i + 1}\n\npasso um\npasso dois`).join('\n\n') +
  `\n\n### Erros comuns\n\n${palavras(40)}`;

// 600 palavras: acima do piso de 432 (80% de 540, que é PESO_SINTESE da
// capacidade da chamada depois da change meta-de-palavras-alcancavel).
const SINTESE = `## Síntese\n\n${palavras(600)}`;

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  process.env.CONTEUDO_MODO = 'secoes';
  // Mesmo motivo do arquivo de seções: o que está sob teste é o mecanismo dos
  // exemplos, não o tamanho escolhido para o produto.
  process.env.PALAVRAS_MAX_POR_OBJETIVO = '720';
  // A suíte global fixa 0; aqui o padrão de produção volta a valer.
  delete process.env.EXEMPLOS_QTD_PADRAO;
});

afterAll(() => {
  delete process.env.CONTEUDO_MODO;
  delete process.env.PALAVRAS_MAX_POR_OBJETIVO;
  process.env.EXEMPLOS_QTD_PADRAO = '0';
  jest.restoreAllMocks();
});

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
});

function parseSSE(body) {
  return String(body).split('\n\n').filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

async function sse(ag, rota) {
  const res = await ag.get(rota).buffer(true).parse((r, cb) => {
    let d = '';
    r.on('data', c => { d += c.toString(); });
    r.on('end', () => cb(null, d));
  });
  return parseSSE(res.body);
}

async function sessaoComPlano(exemplos) {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  if (exemplos) await ag.post('/api/orientacoes').send({ orientacoes: '', ...exemplos });
  OpenAI.__setResponses([
    JSON.stringify({ aulas: [{ titulo: 'Laços', modulo: 'Módulo 1', objetivos: 'Usar for; Escrever funções' }] }),
    'Plano detalhado.'
  ]);
  await sse(ag, '/api/plano-aula');
  OpenAI.__reset();
  return ag;
}

const projeto = () => JSON.parse(fs.readFileSync(path.join(SCR, 'projeto.json'), 'utf-8'));
const chamadas = () => OpenAI.__getMock().mock.calls.map(([params]) => params);

describe('escolha de exemplos persistida', () => {
  test('POST /api/orientacoes grava escopo e quantidade normalizados', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);
    await ag.post('/api/orientacoes').send({ orientacoes: 'tom', exemplosEscopo: 'aula', exemplosQtd: '9' });
    const c = projeto().config;
    expect(c.exemplosEscopo).toBe('aula');
    expect(c.exemplosQtd).toBe(3); // limitado ao máximo
    expect(c.orientacoes).toBe('tom');
  });

  test('zero é gravado como zero, não tratado como ausência', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);
    await ag.post('/api/orientacoes').send({ orientacoes: '', exemplosEscopo: 'objetivo', exemplosQtd: 0 });
    expect(projeto().config.exemplosQtd).toBe(0);
  });
});

describe('escopo por objetivo (padrão de produção)', () => {
  test('cada seção de objetivo pede 1 artefato; síntese não pede nenhum', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, secCom('Laços de repetição'), secCom('Funções puras'), SINTESE]);

    await sse(ag, '/api/conteudo');

    const c = chamadas();
    // O roteiro NÃO é consultado sobre exemplos no escopo por objetivo.
    expect(c[0].messages[1].content).not.toContain('no TOTAL');
    expect(c[1].messages[1].content).toContain('#### Exemplo 1');
    expect(c[2].messages[1].content).toContain('#### Exemplo 1');
    expect(c[3].messages[1].content).not.toContain('#### Exemplo'); // síntese
    expect(projeto().estadoAulas['01'].estado).toBe('completa');
  });

  // O coração da mudança: sem a contagem separada, esta seção seria marcada
  // curta e devolvida ao modelo para ser reescrita com mais prosa.
  test('seção que cumpre a meta em prosa e tem artefatos fecha completa', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'objetivo', exemplosQtd: 3 });
    OpenAI.__setResponses([
      ROTEIRO,
      secCom('Laços de repetição', 3, 700),
      secCom('Funções puras', 3, 700),
      SINTESE
    ]);

    await sse(ag, '/api/conteudo');

    expect(projeto().estadoAulas['01'].estado).toBe('completa');
    expect(chamadas()).toHaveLength(4); // nenhuma chamada de expansão
  });

  test('declara 2 e entrega 1: dispara expansão pedindo o que falta', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'objetivo', exemplosQtd: 2 });
    OpenAI.__setResponses([
      ROTEIRO,
      secCom('Laços de repetição', 1, 700),  // falta um
      secCom('Funções puras', 2, 700),
      SINTESE,
      secCom('Laços de repetição', 2, 700)   // expansão devolve completo
    ]);

    await sse(ag, '/api/conteudo');

    const expansao = chamadas()[4];
    expect(expansao).toBeDefined();
    expect(expansao.messages[1].content).toContain('FALTAM 1 exemplo(s)');
    expect(expansao.messages[1].content).toContain('tem 1');
    expect(projeto().estadoAulas['01'].estado).toBe('completa');
  });
});

describe('escopo por aula', () => {
  const ROTEIRO_DISTRIBUIDO = JSON.stringify({ secoes: [
    { titulo: 'Laços de repetição', objetivo: 'Usar for', tipo: 'teorica', exemplos: 1 },
    { titulo: 'Funções puras', objetivo: 'Escrever funções', tipo: 'pratica', exemplos: 0 }
  ] });
  const ROTEIRO_SOMA_ERRADA = JSON.stringify({ secoes: [
    { titulo: 'Laços de repetição', objetivo: 'Usar for', tipo: 'teorica', exemplos: 2 },
    { titulo: 'Funções puras', objetivo: 'Escrever funções', tipo: 'pratica', exemplos: 2 }
  ] });

  test('o roteiro é instruído a distribuir o total e só a seção escolhida recebe', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'aula', exemplosQtd: 1 });
    OpenAI.__setResponses([
      ROTEIRO_DISTRIBUIDO,
      secCom('Laços de repetição', 1, 700),
      `## Funções puras\n\n${palavras(700)}`, // sem artefato, e não é cobrada
      SINTESE
    ]);

    await sse(ag, '/api/conteudo');

    const c = chamadas();
    expect(c[0].messages[1].content).toContain('1 exemplo(s) no TOTAL');
    expect(c[1].messages[1].content).toContain('#### Exemplo 1');
    expect(c[2].messages[1].content).not.toContain('#### Exemplo');
    expect(projeto().estadoAulas['01'].estado).toBe('completa');
  });

  // Âncora no MODO registrado, não na contagem de chamadas: contar chamadas
  // passaria mesmo com o rebaixamento ao modo legado acontecendo.
  test('soma errada é corrigida na 2ª tentativa, sem cair na passada única', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'aula', exemplosQtd: 1 });
    OpenAI.__setResponses([
      ROTEIRO_SOMA_ERRADA,
      ROTEIRO_DISTRIBUIDO,
      secCom('Laços de repetição', 1, 700),
      `## Funções puras\n\n${palavras(700)}`,
      SINTESE
    ]);

    const eventos = await sse(ag, '/api/conteudo');

    expect(projeto().estadoAulas['01'].modo).toBe('secoes');
    expect(eventos.some(e => e.type === 'warning' && /passada única/.test(e.text))).toBe(false);
    const segundo = chamadas()[1].messages[1].content;
    expect(segundo).toContain('distribuiu 4 exemplo(s) no total');
    expect(segundo).toContain('exatamente 1');
    expect(chamadas()[0].messages[1].content).not.toContain('sua resposta anterior');
  });

  test('insistindo na soma errada, o aviso nomeia a divergência', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'aula', exemplosQtd: 1 });
    OpenAI.__setResponses([ROTEIRO_SOMA_ERRADA, ROTEIRO_SOMA_ERRADA, 'Conteúdo único da aula.']);

    const eventos = await sse(ag, '/api/conteudo');

    const aviso = eventos.find(e => e.type === 'warning' && /exemplo\(s\) em vez dos/.test(e.text));
    expect(aviso).toBeDefined();
    expect(aviso.text).toContain('4 exemplo(s)');
    expect(projeto().estadoAulas['01'].modo).toBe('unico');
  });
});

describe('orçamento com exemplos', () => {
  test('o teto da chamada cresce com os artefatos pedidos', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'objetivo', exemplosQtd: 2 });
    OpenAI.__setResponses([ROTEIRO, secCom('Laços de repetição', 2), secCom('Funções puras', 2), SINTESE]);

    await sse(ag, '/api/conteudo');

    const c = chamadas();
    const metaProsa = conteudoSecoes.metaPorObjetivo({ nivel: 'intermediario', maxPorObjetivo: 720 });
    const comExemplos = conteudoSecoes.orcamentoDeSaida(metaProsa + 2 * conteudoSecoes.PALAVRAS_POR_EXEMPLO);
    expect(c[1].max_tokens).toBe(comExemplos);
    // E o teto sem a parcela seria MENOR — é isso que faz o artefato não ser cortado.
    expect(c[1].max_tokens).toBeGreaterThan(conteudoSecoes.orcamentoDeSaida(metaProsa));
    // A síntese não pede artefato, então não recebe a parcela.
    expect(c[3].max_tokens).toBe(conteudoSecoes.orcamentoDeSaida(metaProsa * conteudoSecoes.PESO_SINTESE));
  });

  test('a invariante continua valendo: nenhuma chamada excede o teto do modelo', async () => {
    const ag = await sessaoComPlano({ exemplosEscopo: 'objetivo', exemplosQtd: 3 });
    OpenAI.__setResponses([ROTEIRO, secCom('Laços de repetição', 3), secCom('Funções puras', 3), SINTESE]);

    await sse(ag, '/api/conteudo');

    for (const c of chamadas().slice(1)) {
      expect(c.max_tokens).toBeLessThanOrEqual(conteudoSecoes.TETO_SAIDA_PADRAO);
    }
  });
});
