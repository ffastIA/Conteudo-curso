'use strict';

/**
 * @file A quantidade de aulas é alvo exato, não aproximação.
 *
 * Até esta mudança, `planLessons` ficava com "o resultado mais próximo" e
 * retornava como se tivesse dado certo. A tela anunciava "22 aula(s)
 * identificada(s)" para um curso de 20, o número errado virava o `total` do
 * prompt de cada aula, ia para o manifesto e para a Etapa 5, e o curso entregue
 * estourava a carga horária — sem que ninguém tivesse decidido por isso. O
 * único aviso vivia no log do servidor.
 *
 * Pior efeito colateral, silencioso: a retomada comparava o manifesto com
 * `numAulas` por igualdade, então um plano de 22 NUNCA batia — toda execução
 * seguinte replanejava do zero e regerava todos os planos, pagando de novo.
 */

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'aulas-cabem');
const SCR = path.join(PASTA, 'scr');
// 4 h ÷ 60 min = 4 aulas esperadas.
const CONFIG = {
  nome: 'Curso que Precisa Caber',
  publico: 'Equipe',
  carga: '4',
  duracao: '60',
  nivel: 'basico',
  objetivos: 'Objetivos do curso',
  modalidade: 'online',
  proporcaoTeoricoPratico: '50% teórico / 50% prático',
  preRequisitos: '',
  pastaProjeto: PASTA
};
const ESPERADO = 4;

const divisao = (n) => JSON.stringify({
  aulas: Array.from({ length: n }, (_, i) => ({
    titulo: `Aula ${i + 1}`, modulo: 'Módulo 1', objetivos: 'objetivo'
  }))
});

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
  fs.rmSync(PASTA, { recursive: true, force: true });
  delete process.env.PLANO_AULA_MAX_TENTATIVAS;
  delete process.env.PLANO_AULA_TOLERANCIA_FUSAO;
});

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
  process.env.PLANO_AULA_MAX_TENTATIVAS = '3';
  // Fixa a tolerância em vez de herdar o padrão: os casos abaixo dependem de
  // EXCEDER ou não esse número, e um padrão que mude levaria os testes junto.
  process.env.PLANO_AULA_TOLERANCIA_FUSAO = '2';
});

function parseSSE(body) {
  return String(body)
    .split('\n\n')
    .filter(b => b.startsWith('data:'))
    .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
    .filter(Boolean);
}

function coletar(req) {
  return req.buffer(true).parse((r, cb) => {
    let data = '';
    r.on('data', c => { data += c.toString(); });
    r.on('end', () => cb(null, data));
  });
}

/**
 * Sessão com projeto e plano de ensino em disco; `divisoes` é a sequência de
 * quantidades que a IA devolve, uma por tentativa de divisão. Qualquer outra
 * chamada (o plano de cada aula) recebe texto comum.
 */
async function preparar(divisoes) {
  const agente = request.agent(app);
  await agente.post('/api/config').send(CONFIG).expect(200);
  fs.mkdirSync(SCR, { recursive: true });
  fs.writeFileSync(path.join(SCR, 'plano_de_ensino.txt'), 'Módulo 1: tudo', 'utf-8');

  let i = 0;
  OpenAI.__setResponder((params) => {
    const pedido = params.messages.map(m => m.content).join(' ');
    if (/divida o curso em/i.test(pedido)) {
      const n = divisoes[Math.min(i, divisoes.length - 1)];
      i++;
      return divisao(n);
    }
    return '# Plano da aula\n\nConteúdo do plano.';
  });
  return { agente, tentativasDeDivisao: () => i };
}

const sse = async (agente, rota) => parseSSE((await coletar(agente.get(rota))).body);
const arquivosDeAula = () => {
  try { return fs.readdirSync(SCR).filter(f => /^plano_aula\d+\.txt$/.test(f)); } catch { return []; }
};

describe('alvo exato na divisão do curso', () => {
  test('acerto de primeira não dispara retentativa', async () => {
    const { agente, tentativasDeDivisao } = await preparar([ESPERADO]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(tentativasDeDivisao()).toBe(1);
    expect(eventos.find(e => e.type === 'aulas_nao_cabem')).toBeUndefined();
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    expect(eventos.filter(e => e.type === 'progress').map(e => e.message).join(' | '))
      .toContain(`${ESPERADO} aula(s) identificada(s)`);
    // 1 divisão + um plano por aula. Os `plano_aula{NN}.txt` não sobrevivem ao
    // sucesso: concluída a etapa, o consolidado é gravado e eles são removidos.
    expect(OpenAI.__getMock().mock.calls).toHaveLength(1 + ESPERADO);
  });

  test('erro na primeira e acerto na segunda: segue sem avisar o usuário', async () => {
    const { agente, tentativasDeDivisao } = await preparar([ESPERADO + 2, ESPERADO]);

    const eventos = await sse(agente, '/api/plano-aula');
    const progresso = eventos.filter(e => e.type === 'progress').map(e => e.message).join(' | ');

    expect(tentativasDeDivisao()).toBe(2);
    expect(progresso).toContain('tentando novamente');
    expect(eventos.find(e => e.type === 'aulas_nao_cabem')).toBeUndefined();
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
  });

  test('tenta mais de uma vez: acerto só na terceira ainda é aceito', async () => {
    const { agente, tentativasDeDivisao } = await preparar([ESPERADO + 2, ESPERADO + 1, ESPERADO]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(tentativasDeDivisao()).toBe(3);
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
  });

  test('o teto de tentativas é respeitado', async () => {
    process.env.PLANO_AULA_MAX_TENTATIVAS = '2';
    const { agente, tentativasDeDivisao } = await preparar([ESPERADO + 2]);

    await sse(agente, '/api/plano-aula');

    expect(tentativasDeDivisao()).toBe(2);
  });
});

// Excesso ACIMA da tolerância de fusão (3 > 2): aí o servidor não reconcilia e a
// decisão volta para o usuário. Excesso de 1 ou 2 é coberto no describe seguinte.
describe('divergência persistente para a etapa e devolve a decisão', () => {
  test('emite aulas_nao_cabem, sem done e sem gerar plano nenhum', async () => {
    const { agente } = await preparar([ESPERADO + 3]);

    const eventos = await sse(agente, '/api/plano-aula');
    const aviso = eventos.find(e => e.type === 'aulas_nao_cabem');

    expect(aviso).toBeDefined();
    expect(aviso.obtido).toBe(ESPERADO + 3);
    expect(aviso.esperado).toBe(ESPERADO);
    expect(aviso.tentativas).toHaveLength(3);
    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
  });

  // O ponto da change: parar ANTES do laço, para a execução malsucedida custar
  // só as tentativas de divisão (modelo econômico, JSON curto) e não os planos.
  test('nenhum plano de aula é gerado nem gravado', async () => {
    const { agente } = await preparar([ESPERADO + 3]);

    await sse(agente, '/api/plano-aula');

    expect(arquivosDeAula()).toHaveLength(0);
    expect(fs.existsSync(path.join(SCR, 'plano_aula_progresso.json'))).toBe(false);
    // 3 chamadas de divisão e nenhuma de plano de aula.
    expect(OpenAI.__getMock().mock.calls).toHaveLength(3);
  });

  test('informa quantos temas a curadoria aprovou, quando há catálogo', async () => {
    const { agente } = await preparar([ESPERADO + 3]);
    fs.writeFileSync(path.join(SCR, 'catalogo_temas.json'), JSON.stringify({
      temas: [
        { id: 'a', tema: 'A', selecionado: true },
        { id: 'b', tema: 'B', selecionado: true },
        { id: 'c', tema: 'C', selecionado: false }
      ]
    }), 'utf-8');
    await agente.post('/api/carregar-projeto').send({ pasta: PASTA });

    const eventos = await sse(agente, '/api/plano-aula');

    expect(eventos.find(e => e.type === 'aulas_nao_cabem').temasAprovados).toBe(2);
  });

  test('sem catálogo de temas, o evento não inventa um número', async () => {
    const { agente } = await preparar([ESPERADO + 3]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(eventos.find(e => e.type === 'aulas_nao_cabem').temasAprovados).toBeUndefined();
  });

  // Resposta vazia é falha de geração, não divergência: insistir com "corrija de
  // 0 para N" não corrige nada, e o fallback de aula única é o comportamento antigo.
  test('resposta vazia cai no fallback, não no fluxo de divergência', async () => {
    const agente = request.agent(app);
    await agente.post('/api/config').send(CONFIG).expect(200);
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(path.join(SCR, 'plano_de_ensino.txt'), 'Módulo 1: tudo', 'utf-8');
    OpenAI.__setResponder((params) => {
      const pedido = params.messages.map(m => m.content).join(' ');
      return /divida o curso em/i.test(pedido) ? JSON.stringify({ aulas: [] }) : '# Plano\n\nTexto.';
    });

    const eventos = await sse(agente, '/api/plano-aula');

    expect(eventos.find(e => e.type === 'aulas_nao_cabem')).toBeUndefined();
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
  });
});

// A Etapa 4 já gravou o manifesto e os arquivos de aula; replanejar aqui os
// invalidaria em silêncio — trocaria um defeito invisível por outro. O plano é
// reaproveitado como está, com o aviso apontando onde se corrige.
describe('Etapa 5 avisa sobre plano divergente, mas não replaneja', () => {
  const aulasDe = (n) => Array.from({ length: n }, (_, i) => ({
    titulo: `Aula ${i + 1}`, modulo: 'Módulo 1', objetivos: 'objetivo'
  }));

  const sessaoComAulas = async (quantas) => {
    const agente = request.agent(app);
    await agente.post('/api/config').send(CONFIG).expect(200);
    const ids = Object.keys(app.sessions);
    const sess = app.sessions[ids[ids.length - 1]];
    sess.aulas = aulasDe(quantas);
    OpenAI.__setResponse('## Seção\n\nConteúdo da aula.');
    return agente;
  };

  beforeEach(() => { process.env.PESQUISA_MODULOS_OBRIGATORIA = 'false'; });
  afterEach(() => { delete process.env.PESQUISA_MODULOS_OBRIGATORIA; });

  test('plano maior que o esperado gera warning e não chama planLessons', async () => {
    const agente = await sessaoComAulas(ESPERADO + 2);

    const eventos = await sse(agente, '/api/conteudo?preview=1&aulaIdx=0');
    const aviso = eventos.find(e => e.type === 'warning');

    expect(aviso).toBeDefined();
    expect(aviso.text).toContain(`${ESPERADO + 2} aula(s) para um curso de ${ESPERADO}`);
    // Nenhuma chamada de divisão: o prompt de replanejamento nunca foi montado.
    const prompts = OpenAI.__getMock().mock.calls
      .map(([p]) => p.messages.map(m => m.content).join(' ')).join(' ');
    expect(prompts).not.toMatch(/divida o curso em/i);
  });

  test('plano com a quantidade exata não gera aviso de quantidade', async () => {
    const agente = await sessaoComAulas(ESPERADO);

    const eventos = await sse(agente, '/api/conteudo?preview=1&aulaIdx=0');

    expect(eventos.filter(e => e.type === 'warning' && /curso de/.test(e.text || ''))).toHaveLength(0);
  });
});

describe('retomada do manifesto', () => {
  test('manifesto com a quantidade certa retoma sem replanejar', async () => {
    const { agente, tentativasDeDivisao } = await preparar([ESPERADO]);
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(path.join(SCR, 'plano_aula_progresso.json'), JSON.stringify({
      geradoEm: new Date().toISOString(),
      aulas: JSON.parse(divisao(ESPERADO)).aulas
    }), 'utf-8');

    const eventos = await sse(agente, '/api/plano-aula');

    expect(tentativasDeDivisao()).toBe(0);
    expect(eventos.filter(e => e.type === 'progress').map(e => e.message).join(' | '))
      .toContain('Retomando o plano de aula');
  });

  // Antes ele era descartado em silêncio — e como nunca batia, cada execução
  // replanejava e regerava o curso inteiro sem a tela dizer por quê.
  test('manifesto divergente é descartado COM explicação', async () => {
    const { agente } = await preparar([ESPERADO]);
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(path.join(SCR, 'plano_aula_progresso.json'), JSON.stringify({
      geradoEm: new Date().toISOString(),
      aulas: JSON.parse(divisao(ESPERADO + 2)).aulas
    }), 'utf-8');

    const eventos = await sse(agente, '/api/plano-aula');
    const progresso = eventos.filter(e => e.type === 'progress').map(e => e.message).join(' | ');

    expect(progresso).toContain(`${ESPERADO + 2} aula(s) para um curso de ${ESPERADO}`);
    expect(progresso).toContain('não fechava a carga horária');
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
  });
});

// ── Rede de segurança: excesso pequeno é reconciliado em vez de bloquear ─────
// Um curso de 4 que sai com 5 é UMA aula de fragmentação. Mandar o usuário à
// curadoria retirar um tema por causa disso é desproporcional — e, quando os
// temas aprovados cabem folgadamente nas aulas, é também o diagnóstico errado.
describe('reconciliação determinística do excesso pequeno', () => {
  test('excesso de 1 é fundido, avisado e a etapa conclui', async () => {
    const { agente } = await preparar([ESPERADO + 1]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(eventos.find(e => e.type === 'aulas_nao_cabem')).toBeUndefined();
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    const aviso = eventos.find(e => e.type === 'warning');
    expect(aviso).toBeDefined();
    expect(aviso.text).toMatch(/unida à seguinte/);
    expect(aviso.text).toMatch(/sem perder conteúdo/);
  });

  test('a grade gravada tem exatamente a quantidade do curso', async () => {
    const { agente } = await preparar([ESPERADO + 1]);
    await sse(agente, '/api/plano-aula');

    const r = await agente.get('/api/aulas');
    expect(r.body.aulas).toHaveLength(ESPERADO);
  });

  test('a fusão não perde conteúdo: os dois títulos sobrevivem', async () => {
    const { agente } = await preparar([ESPERADO + 1]);
    await sse(agente, '/api/plano-aula');

    const titulos = (await agente.get('/api/aulas')).body.aulas.map(a => a.titulo);
    const fundido = titulos.find(t => / e /.test(t));
    expect(fundido).toBeDefined();
    // As 5 aulas do mock são "Aula 1".."Aula 5"; nenhuma pode sumir.
    for (let i = 1; i <= ESPERADO + 1; i++) expect(titulos.join(' | ')).toContain(`Aula ${i}`);
  });

  test('excesso de 2 ainda cabe na tolerância', async () => {
    const { agente } = await preparar([ESPERADO + 2]);
    const eventos = await sse(agente, '/api/plano-aula');
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    expect((await agente.get('/api/aulas')).body.aulas).toHaveLength(ESPERADO);
  });

  test('tolerância 0 desliga a fusão e devolve a decisão ao usuário', async () => {
    process.env.PLANO_AULA_TOLERANCIA_FUSAO = '0';
    const { agente } = await preparar([ESPERADO + 1]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(eventos.find(e => e.type === 'aulas_nao_cabem')).toBeDefined();
    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
  });

  // Faltar aula é falta de conteúdo. Completar exigiria inventar conteúdo que
  // ninguém pediu, então a decisão de acrescentar escopo volta para o usuário.
  test('falta de aula nunca é reconciliada, mesmo dentro da tolerância', async () => {
    const { agente } = await preparar([ESPERADO - 1]);

    const eventos = await sse(agente, '/api/plano-aula');

    const aviso = eventos.find(e => e.type === 'aulas_nao_cabem');
    expect(aviso).toBeDefined();
    expect(aviso.obtido).toBe(ESPERADO - 1);
    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
  });

  test('a reconciliação só entra depois de esgotadas as tentativas', async () => {
    const { agente, tentativasDeDivisao } = await preparar([ESPERADO + 1, ESPERADO]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(tentativasDeDivisao()).toBe(2);
    expect(eventos.find(e => e.type === 'warning')).toBeUndefined(); // acertou na 2ª: nada a fundir
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
  });
});

// ── A melhor tentativa, não a última ────────────────────────────────────────
describe('qual tentativa é conservada', () => {
  test('entre 5 e 2 para um curso de 4, fica a de 5 — e ela é reconciliável', async () => {
    const { agente } = await preparar([ESPERADO + 1, ESPERADO - 2, ESPERADO - 2]);

    const eventos = await sse(agente, '/api/plano-aula');

    // Guardar a última (2) jogaria fora a tentativa que fecha por fusão.
    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    expect((await agente.get('/api/aulas')).body.aulas).toHaveLength(ESPERADO);
  });

  test('empate entre faltar e sobrar fica com o que sobra', async () => {
    const { agente } = await preparar([ESPERADO - 1, ESPERADO + 1, ESPERADO - 1]);

    const eventos = await sse(agente, '/api/plano-aula');

    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    expect((await agente.get('/api/aulas')).body.aulas).toHaveLength(ESPERADO);
  });
});
