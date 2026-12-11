'use strict';

jest.mock('openai');

const request = require('supertest');
const OpenAI = require('openai');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');
const { lerGeracaoLog } = require('../../server');

const PASTA = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'curso-secoes');
const SCR = path.join(PASTA, 'scr');
const CONFIG = {
  nome: 'Curso de Seções',
  publico: 'Desenvolvedores júnior',
  carga: '1', // 1h / 60 min = 1 aula
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: '',
  orientacoes: 'Use analogias práticas',
  pastaProjeto: PASTA
};

// Com o teto fixado em 720 abaixo, as metas são [720, 720, 540]: a síntese pesa
// PESO_SINTESE da capacidade da chamada, e não metade da meta do objetivo
// (change meta-de-palavras-alcancavel). O mínimo é 80% de cada uma.
const palavras = (n, p = 'conteudo') => Array.from({ length: n }, () => p).join(' ');
const ROTEIRO = JSON.stringify({ secoes: [
  { titulo: 'Variáveis em JavaScript', objetivo: 'Declarar variáveis', tipo: 'teorica' },
  { titulo: 'Funções em JavaScript', objetivo: 'Criar funções', tipo: 'pratica' }
] });
const sec = (titulo, n = 800) => `## ${titulo}\n\n${palavras(n)} fim.`;
const SEC1 = sec('Variáveis em JavaScript');
const SEC2 = sec('Funções em JavaScript');
const SEC3 = sec('Síntese', 600);  // acima do piso de 432 (80% de 540)

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  process.env.CONTEUDO_MODO = 'secoes';
  // As fixtures deste arquivo (SEC1/SEC2/SEC3) são textos curtos, escritos para
  // uma meta de ~720 palavras por seção. O que está sob teste é o MECANISMO da
  // geração por seções — roteiro, ordem, continuação, estado —, não o tamanho
  // escolhido para o produto. Fixar o teto aqui mantém estes testes estáveis
  // quando PALAVRAS_MAX_POR_OBJETIVO for ajustado.
  process.env.PALAVRAS_MAX_POR_OBJETIVO = '720';
});

afterAll(() => {
  delete process.env.CONTEUDO_MODO;  // volta ao padrão da suíte, que agora é `secoes`
  delete process.env.PALAVRAS_MAX_POR_OBJETIVO;
  jest.restoreAllMocks();
});

beforeEach(() => {
  OpenAI.__reset();
  fs.rmSync(PASTA, { recursive: true, force: true });
  delete process.env.OPENAI_CONTENT_MODEL;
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

// Cria sessão, config e o plano de aula (1 aula) — o /api/conteudo parte daí.
async function sessaoComPlano() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  OpenAI.__setResponses([
    JSON.stringify({ aulas: [{ titulo: 'Fundamentos de JavaScript', modulo: 'Módulo 1', objetivos: 'Declarar variáveis; Criar funções' }] }),
    'Plano detalhado gerado a partir do JSON.'
  ]);
  await sse(ag, '/api/plano-aula');
  OpenAI.__reset();
  return ag;
}

const txtAula = () => path.join(SCR, 'aula01_conteudo.txt');
const partialAula = () => path.join(SCR, 'aula01_conteudo.partial.txt');
const projeto = () => JSON.parse(fs.readFileSync(path.join(SCR, 'projeto.json'), 'utf-8'));
const chamadas = () => OpenAI.__getMock().mock.calls.map(([params]) => params);

describe('geração por seções (duas passadas)', () => {
  test('roteiro em JSON + uma chamada por seção, com teto por seção, resumo das anteriores e síntese ao final', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo');

    const done = eventos.find(e => e.type === 'done');
    expect(done.incompletas).toEqual([]);
    expect(done.estadoAulas['01'].estado).toBe('completa');

    const c = chamadas();
    expect(c).toHaveLength(4); // roteiro + 3 seções (2 planejadas + síntese)
    expect(c[0].response_format).toEqual({ type: 'json_object' });
    expect(c[0].stream).toBeUndefined();
    // O teto de cada chamada é DERIVADO da meta daquela seção, não um número
    // fixo (change orcamento-de-saida-derivado-da-meta). Com o teto fixado em
    // 720, as metas são 720/720/540 — a síntese pesa PESO_SINTESE da capacidade
    // da chamada. Os orçamentos acompanham, na mesma proporção.
    const conteudoSecoes = require('../../conteudo-secoes');
    const metasEsperadas = conteudoSecoes.metasPorSecao(
      // Mesmo teto que o beforeAll fixou — sem ele, este cálculo usaria o
      // padrão do módulo e divergiria do que o servidor aplicou.
      conteudoSecoes.metaPorObjetivo({ nivel: 'intermediario', maxPorObjetivo: 720 }),
      [{ titulo: 'Variáveis em JavaScript' }, { titulo: 'Funções em JavaScript' }, { titulo: 'Síntese' }]
    );
    c.slice(1).forEach((secao, k) => {
      expect(secao.stream).toBe(true);
      expect(secao.max_tokens).toBe(conteudoSecoes.orcamentoDeSaida(metasEsperadas[k]));
    });
    // E a proporção é o ponto: a síntese, que pede metade das palavras, recebe
    // metade do orçamento — com teto fixo as três receberiam o mesmo.
    expect(c[3].max_tokens).toBeLessThan(c[1].max_tokens);
    // a 3ª chamada (2ª seção) recebe o resumo da 1ª seção; a última é a síntese
    expect(c[2].messages[1].content).toContain('Resumo das seções já escritas');
    expect(c[2].messages[1].content).toContain('Variáveis em JavaScript');
    expect(c[3].messages[1].content).toContain('SEÇÃO A REDIGIR AGORA: "Síntese"');
    // as seções saem na ordem planejada, com a síntese por último
    const texto = fs.readFileSync(txtAula(), 'utf-8');
    const ordem = ['## Variáveis em JavaScript', '## Funções em JavaScript', '## Síntese'].map(t => texto.indexOf(t));
    expect(ordem.every(n => n >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    expect(fs.existsSync(path.join(PASTA, 'aula01_conteudo.docx'))).toBe(true);
    expect(fs.existsSync(partialAula())).toBe(false);
  });

  test('registra estado, palavras e finish_reason em projeto.json e geracao_log.json', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');

    const estado = projeto().estadoAulas['01'];
    expect(estado).toMatchObject({ estado: 'completa', modo: 'secoes', finishReason: 'stop', continuacoes: 0 });
    expect(estado.palavras).toBeGreaterThan(2000);
    expect(estado.secoes.map(s => s.titulo)).toEqual(['Variáveis em JavaScript', 'Funções em JavaScript', 'Síntese']);

    // O log de geração virou JSON Lines em 10/12/2026: lido pelo leitor do próprio
    // servidor, que aceita os dois formatos.
    const log = lerGeracaoLog(SCR);
    const linhaAula = log.find(l => l.tipo === 'aula' && l.aula === 1);
    expect(linhaAula).toMatchObject({ estado: 'completa', finishReason: 'stop', modo: 'secoes' });
    expect(linhaAula.palavras).toBeGreaterThan(2000);
    expect(linhaAula.completionTokens).toBeGreaterThan(0);
  });

  test('roteiro inválido nas 2 tentativas cai para a passada única, com aviso', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses(['isto não é JSON', 'nem isto', 'Conteúdo único e completo da aula.']);

    const eventos = await sse(ag, '/api/conteudo');

    expect(chamadas()).toHaveLength(3); // 2 tentativas de roteiro + passada única
    expect(eventos.some(e => e.type === 'warning' && /roteiro das seções veio inválido/.test(e.text))).toBe(true);
    expect(eventos.find(e => e.type === 'done').estadoAulas['01'].estado).toBe('completa');
    expect(fs.readFileSync(txtAula(), 'utf-8')).toContain('Conteúdo único e completo da aula.');
    expect(projeto().estadoAulas['01'].modo).toBe('unico');
  });

  describe('teto de objetivos por aula', () => {
    // 3 objetivos contra um teto de 2 — excesso pequeno e realista, não absurdo.
    const ROTEIRO_EXCESSO = JSON.stringify({ secoes: [
      { titulo: 'Variáveis em JavaScript', objetivo: 'Declarar variáveis', tipo: 'teorica' },
      { titulo: 'Funções em JavaScript', objetivo: 'Criar funções', tipo: 'pratica' },
      { titulo: 'Objetos em JavaScript', objetivo: 'Modelar dados', tipo: 'teorica' }
    ] });

    beforeEach(() => { process.env.MAX_OBJETIVOS_POR_AULA = '2'; });
    afterEach(() => { delete process.env.MAX_OBJETIVOS_POR_AULA; });

    test('o limite é dito ao modelo já na primeira tentativa', async () => {
      const ag = await sessaoComPlano();
      OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
      await sse(ag, '/api/conteudo');
      expect(chamadas()[0].messages[1].content).toContain('NO MÁXIMO 2 seções de objetivo');
    });

    // O ponto da mudança: antes, a 2ª tentativa reenviava o prompt idêntico e a
    // aula caía no modo legado. A âncora é o MODO registrado, não a contagem de
    // chamadas — contar chamadas passaria mesmo com o rebaixamento acontecendo.
    test('excesso na 1ª tentativa é corrigido na 2ª, sem cair na passada única', async () => {
      const ag = await sessaoComPlano();
      OpenAI.__setResponses([ROTEIRO_EXCESSO, ROTEIRO, SEC1, SEC2, SEC3]);

      const eventos = await sse(ag, '/api/conteudo');

      expect(projeto().estadoAulas['01'].modo).toBe('secoes');
      expect(eventos.some(e => e.type === 'warning' && /passada única/.test(e.text))).toBe(false);
      // A correção vai ao modelo com o número que ele mesmo declarou.
      const segundoRoteiro = chamadas()[1].messages[1].content;
      expect(segundoRoteiro).toContain('sua resposta anterior declarou 3 seções de objetivo');
      expect(segundoRoteiro).toContain('máximo é 2');
      expect(segundoRoteiro).toContain('Agrupe os objetivos correlatos');
      // E a primeira não traz correção nenhuma — senão o teste passaria por acaso.
      expect(chamadas()[0].messages[1].content).not.toContain('sua resposta anterior');
    });

    test('insistindo nas duas tentativas, o aviso nomeia a causa e o parâmetro', async () => {
      const ag = await sessaoComPlano();
      OpenAI.__setResponses([ROTEIRO_EXCESSO, ROTEIRO_EXCESSO, 'Conteúdo único e completo da aula.']);

      const eventos = await sse(ag, '/api/conteudo');

      const aviso = eventos.find(e => e.type === 'warning' && /MAX_OBJETIVOS_POR_AULA/.test(e.text));
      expect(aviso).toBeDefined();
      expect(aviso.text).toContain('3 objetivos');
      expect(aviso.text).toContain('limite de 2');
      expect(projeto().estadoAulas['01'].modo).toBe('unico');
    });
  });

  test('OPENAI_CONTENT_MODEL define o modelo do roteiro e das seções', async () => {
    process.env.OPENAI_CONTENT_MODEL = 'modelo-de-conteudo-x';
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');
    expect(chamadas().map(c => c.model)).toEqual(Array(4).fill('modelo-de-conteudo-x'));
  });
});

describe('truncamento: continuação automática e aula incompleta', () => {
  test('seção cortada (length) dispara continuação e a aula fecha completa', async () => {
    const ag = await sessaoComPlano();
    // roteiro stop | seção 1 length → continuação stop | seção 2 stop | síntese stop
    OpenAI.__setFinishReasons(['stop', 'length', 'stop', 'stop', 'stop']);
    OpenAI.__setResponses([ROTEIRO, sec('Variáveis em JavaScript', 500), ` ${palavras(300)} continuação final.`, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo');

    const c = chamadas();
    expect(c).toHaveLength(5);
    const cont = c[2].messages;
    expect(cont[2].role).toBe('assistant');
    expect(cont[3].content).toMatch(/CORTADA/);
    expect(eventos.some(e => e.type === 'progress' && /solicitando continuação \(1\/2\)/.test(e.message))).toBe(true);
    const done = eventos.find(e => e.type === 'done');
    expect(done.estadoAulas['01'].estado).toBe('completa');
    expect(fs.readFileSync(txtAula(), 'utf-8')).toContain('continuação final.');
    expect(projeto().estadoAulas['01'].continuacoes).toBe(1);
  });

  test('ainda cortada após 2 continuações: vai para .partial.txt, não para o .txt oficial, e marca incompleta', async () => {
    const ag = await sessaoComPlano();
    // seção 2: length + 2 continuações com length → esgota; síntese stop
    OpenAI.__setFinishReasons(['stop', 'stop', 'length', 'length', 'length', 'stop']);
    OpenAI.__setResponses([ROTEIRO, SEC1, sec('Funções em JavaScript', 300), ` ${palavras(50)}`, ` ${palavras(50)}`, SEC3]);

    const eventos = await sse(ag, '/api/conteudo');

    // Continuações esgotadas: o disjuntor interrompe a etapa (a seção 3 nem chega a ser gerada).
    expect(chamadas()).toHaveLength(5);
    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
    expect(eventos.find(e => e.type === 'disjuntor')).toMatchObject({ motivo: 'continuacoes', unidade: 'aula 1', opcoes: ['aumentar-limite', 'trocar-perfil', 'pular'] });
    expect(eventos.find(e => e.type === 'error').message).toMatch(/Disjuntor.*continuações/);
    expect(fs.existsSync(txtAula())).toBe(false);
    expect(fs.existsSync(path.join(PASTA, 'aula01_conteudo.docx'))).toBe(false);
    const parcial = fs.readFileSync(partialAula(), 'utf-8');
    expect(parcial).toContain('Variáveis em JavaScript'); // seção já escrita
    expect(parcial).toContain('## Funções em JavaScript'); // seção em curso, cortada
    const estado = projeto().estadoAulas['01'];
    expect(estado.estado).toBe('incompleta');
    expect(estado.motivos.join(' ')).toMatch(/disjuntor: continuacoes/);
  });

  test('aula incompleta bloqueia as etapas dependentes até ser regenerada', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setFinishReasons(['stop', 'stop', 'length', 'length', 'length', 'stop']);
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, ' a', ' b', SEC3]);
    await sse(ag, '/api/conteudo');
    OpenAI.__reset();

    // Reexecutar sem decidir interrompe de imediato, sem nenhuma chamada à OpenAI.
    const semDecidir = await sse(ag, '/api/conteudo?aulas=1');
    expect(semDecidir.find(e => e.type === 'error').message).toMatch(/Disjuntor/);
    expect(OpenAI.__getMock()).not.toHaveBeenCalled();

    for (const rota of ['/api/qualidade', '/api/ppc', '/api/revisao-qualidade', '/api/aplicar-melhorias/confirmar']) {
      const erro = (await sse(ag, rota)).find(e => e.type === 'error');
      expect(erro.message).toMatch(/Conteúdo incompleto.*aula\(s\) 01/);
    }
    expect((await ag.post('/api/aplicar-melhorias')).status).toBe(409);

    // As rotas que produzem o entregável que o usuário leva embora também são
    // barradas — proteger só as etapas intermediárias deixava passar justamente
    // o arquivo final (change conteudo-parcial-nunca-vira-entregavel).
    expect((await ag.post('/api/finalizar-conteudo')).status).toBe(409);
    expect((await ag.post('/api/export/conteudo')).status).toBe(409);

    // Mas o que serve para diagnosticar e retomar continua aberto: bloquear o
    // export do plano de aula impediria o usuário de entender o que aconteceu.
    expect((await ag.post('/api/export/plano-aula')).status).not.toBe(409);

    expect(OpenAI.__getMock()).not.toHaveBeenCalled();

    // o usuário decide (aumentar o limite) e regenera só a aula 1 (?aulas=1): libera o fluxo
    expect((await ag.post('/api/orcamento').send({ decisao: 'aumentar-limite' })).status).toBe(200);
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    const eventos = await sse(ag, '/api/conteudo?aulas=1');
    expect(eventos.find(e => e.type === 'done').incompletas).toEqual([]);
    expect(fs.existsSync(partialAula())).toBe(false);
    expect(fs.existsSync(txtAula())).toBe(true);
    OpenAI.__reset();
    const depois = await sse(ag, '/api/qualidade');
    expect(depois.find(e => e.type === 'error')?.message || '').not.toMatch(/Conteúdo incompleto/);
  });

  test('o .txt oficial anterior é preservado quando uma regeneração termina incompleta', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');
    const oficial = fs.readFileSync(txtAula(), 'utf-8');

    OpenAI.__reset();
    OpenAI.__setFinishReasons(['stop', 'stop', 'length', 'length', 'length', 'stop']);
    OpenAI.__setResponses([ROTEIRO, SEC1, 'parcial', ' a', ' b', SEC3]);
    await sse(ag, '/api/conteudo?aulas=1');

    expect(fs.readFileSync(txtAula(), 'utf-8')).toBe(oficial);
    expect(fs.existsSync(partialAula())).toBe(true);
    expect(projeto().estadoAulas['01'].estado).toBe('incompleta');
  });

  test('seção ausente (resposta vazia) torna a aula incompleta', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, '', SEC3]);
    const done = (await sse(ag, '/api/conteudo')).find(e => e.type === 'done');
    expect(done.estadoAulas['01'].estado).toBe('incompleta');
    expect(projeto().estadoAulas['01'].motivos.join(' ')).toMatch(/ausentes: Funções em JavaScript/);
  });

  test('modo legado (passada única) também continua em length e bloqueia quando esgota', async () => {
    process.env.CONTEUDO_MODO = 'unico';
    try {
      const ag = await sessaoComPlano();
      OpenAI.__setFinishReasons(['length', 'length', 'length']);
      OpenAI.__setResponses(['Início do texto cortado', ' continua', ' ainda cortado']);
      const eventos = await sse(ag, '/api/conteudo');
      expect(chamadas()).toHaveLength(3); // 1 + 2 continuações
      expect(eventos.find(e => e.type === 'done')).toBeUndefined();
      expect(eventos.find(e => e.type === 'disjuntor')).toMatchObject({ motivo: 'continuacoes' });
      expect(projeto().estadoAulas['01'].estado).toBe('incompleta');
      expect(fs.existsSync(txtAula())).toBe(false);
      expect(fs.readFileSync(partialAula(), 'utf-8').replace(/\s+/g, ' ').trim()).toBe('Início do texto cortado continua ainda cortado');
    } finally {
      process.env.CONTEUDO_MODO = 'secoes';
    }
  });
});

describe('seções curtas: passada de expansão', () => {
  test('seção abaixo de 80% da meta é refeita; a aula fecha completa', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, sec('Variáveis em JavaScript', 40), SEC2, SEC3, sec('Variáveis em JavaScript', 800)]);

    const eventos = await sse(ag, '/api/conteudo');

    const c = chamadas();
    expect(c).toHaveLength(5);
    expect(c[4].stream).toBeUndefined(); // expansão não passa pelo stream da UI
    expect(c[4].messages[1].content).toContain('ficou curta');
    expect(eventos.some(e => e.type === 'progress' && /expandindo a seção curta "Variáveis em JavaScript"/.test(e.message))).toBe(true);
    expect(eventos.find(e => e.type === 'done').estadoAulas['01'].estado).toBe('completa');
    expect(fs.readFileSync(txtAula(), 'utf-8').split(/\s+/).length).toBeGreaterThan(2000);
  });

  // A seção volta ao modelo por dois motivos — prosa abaixo de 80% da meta ou
  // exemplo declarado e não entregue — e a mensagem precisa dizer qual, senão
  // "curta" faz quem lê o log procurar palavras faltando que não faltam.
  test('seção com a meta cumprida mas sem o exemplo declarado diz o motivo certo', async () => {
    process.env.EXEMPLOS_QTD_PADRAO = '1';
    try {
      const ag = await sessaoComPlano();
      const comExemplo = (titulo) => `${sec(titulo, 800)}

#### Exemplo 1

Artefato.`;
      OpenAI.__setResponses([
        ROTEIRO, sec('Variáveis em JavaScript', 800), SEC2, SEC3,
        comExemplo('Variáveis em JavaScript'), comExemplo('Funções em JavaScript')
      ]);

      const eventos = await sse(ag, '/api/conteudo');
      const mensagens = eventos.filter(e => e.type === 'progress').map(e => e.message);

      expect(mensagens).toContainEqual('Aula 1: expandindo a seção sem os exemplos declarados "Variáveis em JavaScript"...');
      expect(mensagens.join(' ')).not.toMatch(/expandindo a seção curta "Variáveis/);
    } finally {
      process.env.EXEMPLOS_QTD_PADRAO = '0';
    }
  });

  test('expansão que não resolve mantém a aula como "curta": gravada como oficial, com aviso', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, sec('Variáveis em JavaScript', 40), SEC2, SEC3, sec('Variáveis em JavaScript', 60)]);

    const eventos = await sse(ag, '/api/conteudo');

    const done = eventos.find(e => e.type === 'done');
    expect(done.estadoAulas['01'].estado).toBe('curta');
    expect(done.incompletas).toEqual([]); // curta não bloqueia
    expect(fs.existsSync(txtAula())).toBe(true);
    expect(eventos.some(e => e.type === 'warning' && /ficou curta/.test(e.text))).toBe(true);
  });

  test('expansão cortada por limite de tokens é descartada (mantém o texto original)', async () => {
    const ag = await sessaoComPlano();
    // finish: roteiro, s1, s2, s3 stop; expansão (non-stream) length
    OpenAI.__setFinishReasons(['stop', 'stop', 'stop', 'stop', 'length']);
    OpenAI.__setResponses([ROTEIRO, sec('Variáveis em JavaScript', 40), SEC2, SEC3, `${sec('Variáveis em JavaScript', 900)} cortad`]);
    await sse(ag, '/api/conteudo');
    expect(fs.readFileSync(txtAula(), 'utf-8')).not.toContain('cortad');
    expect(projeto().estadoAulas['01'].estado).toBe('curta');
  });
});

// O roteiro aceita a seção de fecho pelo `tipo` que o modelo declarou — e por
// isso NÃO acrescenta uma síntese extra. A verificação precisa fazer a mesma
// pergunta, senão a aula sai inteira e é reprovada pelo nome da própria seção.
describe('síntese reconhecida pelo tipo, não pelo título', () => {
  test('aula fecha completa com a seção de fecho batizada pelo modelo', async () => {
    const ag = await sessaoComPlano();
    const roteiro = JSON.stringify({ secoes: [
      { titulo: 'Variáveis em JavaScript', objetivo: 'Declarar variáveis', tipo: 'teorica' },
      { titulo: 'Funções em JavaScript', objetivo: 'Criar funções', tipo: 'pratica' },
      { titulo: 'Reflexão sobre a Aplicação no Cotidiano', objetivo: 'Consolidar', tipo: 'sintese' }
    ] });
    OpenAI.__setResponses([roteiro, SEC1, SEC2, sec('Reflexão sobre a Aplicação no Cotidiano', 600)]);

    const eventos = await sse(ag, '/api/conteudo');

    expect(chamadas()).toHaveLength(4); // roteiro + 3 seções: nenhuma "Síntese" extra foi planejada
    const done = eventos.find(e => e.type === 'done');
    expect(done.estadoAulas['01'].estado).toBe('completa');
    expect(eventos.some(e => e.type === 'warning' && /síntese não está no final/.test(e.text))).toBe(false);
  });
});

describe('extractLessonBlock sem truncamento, por número do cabeçalho', () => {
  async function comPlano(textoPlano) {
    const ag = await sessaoComPlano();
    const r = await ag.post('/api/importar/confirmar').send({ stage: 'plano_de_aula', texto: textoPlano });
    expect(r.status).toBe(200);
    return ag;
  }

  test('plano sem cabeçalhos "# Aula N:" falha com mensagem clara (não usa o início do texto)', async () => {
    process.env.CONTEUDO_MODO = 'unico';
    try {
      const ag = await comPlano('Plano corrido sem nenhum cabeçalho de aula.');
      OpenAI.__setResponse('não deveria ser chamado');
      const eventos = await sse(ag, '/api/conteudo');
      const erro = eventos.find(e => e.type === 'error');
      expect(erro.message).toMatch(/cabeçalhos "# Aula N:"/);
      expect(erro.message).toMatch(/Aula 1/);
      expect(OpenAI.__getMock()).not.toHaveBeenCalled();
    } finally {
      process.env.CONTEUDO_MODO = 'secoes';
    }
  });

  test('o trecho é localizado pelo número do cabeçalho, não pela posição', async () => {
    process.env.CONTEUDO_MODO = 'unico';
    try {
      const ag = await comPlano('# Aula 2: Segunda\n\nTrecho da aula dois.\n\n# Aula 1: Primeira\n\nTrecho da aula UM correto.\n');
      OpenAI.__setResponse('Conteúdo gerado.');
      await sse(ag, '/api/conteudo');
      const prompt = chamadas()[0].messages[1].content;
      expect(prompt).toContain('Trecho da aula UM correto.');
      expect(prompt).not.toContain('Trecho da aula dois.');
    } finally {
      process.env.CONTEUDO_MODO = 'secoes';
    }
  });
});

describe('estado das aulas ao carregar o projeto', () => {
  test('carregar-projeto devolve estadoAulas e mantém o bloqueio de aulas incompletas', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setFinishReasons(['stop', 'stop', 'length', 'length', 'length', 'stop']);
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, ' a', ' b', SEC3]);
    await sse(ag, '/api/conteudo');
    OpenAI.__reset();

    const novo = request.agent(app);
    const res = await novo.post('/api/carregar-projeto').send({ pasta: PASTA });
    expect(res.status).toBe(200);
    expect(res.body.estadoAulas['01'].estado).toBe('incompleta');
    const erro = (await sse(novo, '/api/qualidade')).find(e => e.type === 'error');
    expect(erro.message).toMatch(/Conteúdo incompleto/);
  });

  test('projeto antigo sem estadoAulas é tratado como completo (nada bloqueado)', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');
    const p = projeto();
    delete p.estadoAulas;
    fs.writeFileSync(path.join(SCR, 'projeto.json'), JSON.stringify(p), 'utf-8');

    const novo = request.agent(app);
    await novo.post('/api/carregar-projeto').send({ pasta: PASTA });
    OpenAI.__reset();
    const depois = await sse(novo, '/api/qualidade');
    expect(depois.find(e => e.type === 'error')?.message || '').not.toMatch(/Conteúdo incompleto/);
  });
});

describe('orientações do instrutor', () => {
  test('quando orientacoes preenchido, bloco aparece nos prompts de geração', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');
    const c = chamadas();
    // Todos os prompts das seções devem conter o bloco de orientações
    for (const chamada of c.slice(1)) {
      const user = chamada.messages[1].content;
      expect(user).toContain('## Orientações do Instrutor');
      expect(user).toContain('Use analogias práticas');
    }
  });

  test('quando orientacoes vazio, bloco ausente nos prompts', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send({ ...CONFIG, orientacoes: '' });
    OpenAI.__setResponses([
      JSON.stringify({ aulas: [{ titulo: 'Fundamentos', modulo: 'Módulo 1', objetivos: 'Aprender' }] }),
      'Plano detalhado.'
    ]);
    await sse(ag, '/api/plano-aula');
    OpenAI.__reset();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');
    const c = chamadas();
    for (const chamada of c.slice(1)) {
      expect(chamada.messages[1].content).not.toContain('## Orientações do Instrutor');
    }
  });

  test('o bloco entra uma única vez por prompt e declara escopo de aula', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo');
    for (const chamada of chamadas().slice(1)) {
      const user = chamada.messages[1].content;
      expect(user.split('## Orientações do Instrutor')).toHaveLength(2);
      expect(user).toContain('Estas orientações descrevem a AULA COMPLETA');
    }
  });
});

// A seção é um subconjunto da aula: o prompt proíbe fechar a aula fora da síntese,
// e o que o modelo escrever fora de escopo é removido mecanicamente (change
// secao-como-parte-da-aula).
describe('escopo dos fechamentos da aula', () => {
  const DICA = '**💡 Dica de Ouro:** teste em partes.';
  const VERIF = '**✅ Verificação de Aprendizagem:**\n1. O que é uma variável?\n2. Para que serve uma função?';
  const PROX = '**📌 Na Próxima Aula:** veremos objetos.';
  const comFechamentos = (titulo, n = 800) =>
    `## ${titulo}\n\n${palavras(n)} fim.\n\n${DICA}\n\n${VERIF}\n\n${PROX}`;

  test('o tipo planejado chega à skill da seção', async () => {
    const ag = await sessaoComPlano();
    const roteiro = JSON.stringify({ secoes: [
      { titulo: 'Quadro Sinótico — Revisão da Aula Anterior', objetivo: 'Revisar', tipo: 'sinótico' },
      { titulo: 'Variáveis em JavaScript', objetivo: 'Declarar variáveis', tipo: 'teorica' }
    ] });
    OpenAI.__setResponses([roteiro, sec('Quadro Sinótico — Revisão da Aula Anterior'), SEC1, SEC3]);
    await sse(ag, '/api/conteudo');
    const c = chamadas();
    // curso de 1 aula: a 1ª é também a última, então o sinótico é descartado no parse
    expect(c[1].messages[1].content).toContain('SEÇÃO A REDIGIR AGORA: "Variáveis em JavaScript"');
    expect(c[1].messages[1].content).toContain('PROIBIDO NESTA SEÇÃO');
  });

  test('fechamentos fora de escopo são removidos do texto e o cliente é avisado', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([
      ROTEIRO,
      comFechamentos('Variáveis em JavaScript'),
      comFechamentos('Funções em JavaScript'),
      comFechamentos('Síntese', 400)
    ]);

    const eventos = await sse(ag, '/api/conteudo');

    const texto = fs.readFileSync(txtAula(), 'utf-8');
    // Dica de Ouro só na síntese; o curso tem 1 aula, logo a prévia da próxima some de tudo
    expect(texto.match(/Dica de Ouro/g)).toHaveLength(1);
    expect(texto).not.toContain('Na Próxima Aula');
    // a Verificação continua em todas as três seções
    expect(texto.match(/Verificação de Aprendizagem/g)).toHaveLength(3);
    expect(texto.indexOf('Dica de Ouro')).toBeGreaterThan(texto.indexOf('## Síntese'));

    // `text` (e não `message`): é o campo que o cliente lê nos eventos `warning`
    const aviso = eventos.find(e => e.type === 'warning' && /fora de escopo/.test(e.text || ''));
    expect(aviso).toBeDefined();
    expect(aviso.text).toContain('Variáveis em JavaScript');
  });

  test('sem violação, nenhum aviso de escopo é emitido', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    const eventos = await sse(ag, '/api/conteudo');
    expect(eventos.find(e => e.type === 'warning' && /fora de escopo/.test(e.text || ''))).toBeUndefined();
  });
});

describe('preview de aula (GET /api/conteudo?preview=1)', () => {
  test('retorna done com preview:true e fullText sem escrever arquivos', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1');

    const done = eventos.find(e => e.type === 'done');
    expect(done).toBeDefined();
    expect(done.preview).toBe(true);
    expect(typeof done.fullText).toBe('string');
    expect(done.fullText.length).toBeGreaterThan(0);

    // Nenhum arquivo de conteúdo deve ser gravado
    expect(fs.existsSync(txtAula())).toBe(false);
    expect(fs.existsSync(path.join(PASTA, 'aula01_conteudo.docx'))).toBe(false);
    expect(fs.existsSync(partialAula())).toBe(false);
  });

  test('não atualiza sess.estadoAulas no projeto.json', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    await sse(ag, '/api/conteudo?preview=1');

    // projeto.json pode não existir ainda (primeira vez), ou existir sem estadoAulas['01']
    const projetoPath = path.join(SCR, 'projeto.json');
    if (fs.existsSync(projetoPath)) {
      const p = JSON.parse(fs.readFileSync(projetoPath, 'utf-8'));
      expect(p.estadoAulas?.['01']).toBeUndefined();
    }
  });

  test('com orientacoes preenchido, prompts incluem o bloco', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    await sse(ag, '/api/conteudo?preview=1');

    const c = chamadas();
    // As chamadas de seção (índices 1+) devem conter as orientações
    for (const chamada of c.slice(1)) {
      expect(chamada.messages[1].content).toContain('## Orientações do Instrutor');
      expect(chamada.messages[1].content).toContain('Use analogias práticas');
    }
  });

  test('geração completa após preview grava arquivos normalmente', async () => {
    const ag = await sessaoComPlano();

    // Primeiro: preview (não grava)
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    const eventosPrev = await sse(ag, '/api/conteudo?preview=1');
    expect(eventosPrev.find(e => e.type === 'done')?.preview).toBe(true);
    expect(fs.existsSync(txtAula())).toBe(false);

    // Segundo: geração completa (deve gravar)
    OpenAI.__reset();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    const eventosComp = await sse(ag, '/api/conteudo');
    expect(eventosComp.find(e => e.type === 'done')?.preview).toBeUndefined();
    expect(fs.existsSync(txtAula())).toBe(true);
  });
});

describe('POST /api/orientacoes', () => {
  test('atualiza sess.config.orientacoes e persiste em projeto.json', async () => {
    const ag = await sessaoComPlano();
    const res = await ag.post('/api/orientacoes').send({ orientacoes: 'Nova orientação de teste' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    const p = projeto();
    expect(p.config.orientacoes).toBe('Nova orientação de teste');
  });

  test('retorna 400 se o curso não foi configurado', async () => {
    const ag = request.agent(app);
    const res = await ag.post('/api/orientacoes').send({ orientacoes: 'texto' });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/aulas', () => {
  test('retorna lista de aulas com idx e titulo após plano gerado', async () => {
    const ag = await sessaoComPlano();
    const res = await ag.get('/api/aulas');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.aulas)).toBe(true);
    expect(res.body.aulas.length).toBeGreaterThan(0);
    expect(typeof res.body.aulas[0].idx).toBe('number');
    expect(typeof res.body.aulas[0].titulo).toBe('string');
  });

  test('retorna aulas vazio se plano não foi gerado', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send({ ...CONFIG, pastaProjeto: PASTA });
    const res = await ag.get('/api/aulas');
    expect(res.status).toBe(200);
    expect(res.body.aulas).toEqual([]);
  });

  test('restaura aulas do projeto.json quando sess.aulas está nulo', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send({ ...CONFIG, pastaProjeto: PASTA });
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(
      path.join(SCR, 'projeto.json'),
      JSON.stringify({
        config: CONFIG,
        aulas: [
          { titulo: 'Aula de JS', modulo: 'Módulo 1', objetivos: 'Aprender JS' },
          { titulo: 'Aula de CSS', modulo: 'Módulo 2', objetivos: 'Aprender CSS' },
        ],
      }),
      'utf-8'
    );
    const res = await ag.get('/api/aulas');
    expect(res.status).toBe(200);
    expect(res.body.aulas.length).toBe(2);
    expect(res.body.aulas[0].titulo).toBe('Aula de JS');
    expect(res.body.aulas[1].titulo).toBe('Aula de CSS');
  });

  test('retorna [] quando sess.config.nome está ausente (sessão completamente vazia)', async () => {
    const ag = request.agent(app);
    const res = await ag.get('/api/aulas');
    expect(res.status).toBe(200);
    expect(res.body.aulas).toEqual([]);
  });
});

describe('estabilidade do plano de aulas', () => {
  // CONFIG tem carga 1h e duração 60 min: numAulasEsperado = 1. Um plano com 3 aulas
  // é legítimo (a fórmula é um mínimo) e não pode ser replanejado a cada requisição.
  async function sessaoComTresAulas() {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(path.join(SCR, 'projeto.json'), JSON.stringify({
      config: CONFIG,
      aulas: [
        { titulo: 'Aula A', modulo: 'Módulo 1', objetivos: 'Objetivo A' },
        { titulo: 'Aula B', modulo: 'Módulo 1', objetivos: 'Objetivo B' },
        { titulo: 'Aula C', modulo: 'Módulo 2', objetivos: 'Objetivo C' }
      ]
    }), 'utf-8');
    await ag.get('/api/aulas'); // restauração lazy popula sess.aulas
    return ag;
  }

  test('plano com mais aulas que a fórmula não é replanejado e o índice escolhido vale', async () => {
    const ag = await sessaoComTresAulas();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1&aulaIdx=2');

    expect(eventos.find(e => e.type === 'error')).toBeUndefined();
    expect(eventos.find(e => e.type === 'done')?.preview).toBe(true);
    const texto = eventos.filter(e => e.type === 'token').map(e => e.text).join('');
    expect(texto).toContain('# Aula 3: Aula C');
  });

  test('preview sem plano de aulas responde error sem chamar a IA', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);

    const eventos = await sse(ag, '/api/conteudo?preview=1&aulaIdx=0');

    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
    expect(eventos.find(e => e.type === 'error')?.message).toMatch(/plano de aulas/i);
    expect(chamadas()).toHaveLength(0);
  });

  test('saveProject preserva as aulas do projeto.json quando a sessão está sem aulas', async () => {
    const ag = request.agent(app);
    await ag.post('/api/config').send(CONFIG);
    fs.mkdirSync(SCR, { recursive: true });
    fs.writeFileSync(path.join(SCR, 'projeto.json'), JSON.stringify({
      config: CONFIG,
      aulas: [{ titulo: 'Aula A' }, { titulo: 'Aula B' }]
    }), 'utf-8');

    await ag.post('/api/orientacoes').send({ orientacoes: 'Outro texto' });

    expect(projeto().aulas).toHaveLength(2);
    expect(projeto().config.orientacoes).toBe('Outro texto');
  });
});

describe('preview com aulaIdx (GET /api/conteudo?preview=1&aulaIdx=N)', () => {
  test('preview com aulaIdx=0 funciona igual ao preview padrão', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1&aulaIdx=0');

    const done = eventos.find(e => e.type === 'done');
    expect(done).toBeDefined();
    expect(done.preview).toBe(true);
    expect(typeof done.fullText).toBe('string');
  });

  test('aulaIdx fora do range responde error em vez de gerar a aula 1', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1&aulaIdx=999');

    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
    const erro = eventos.find(e => e.type === 'error');
    expect(erro).toBeDefined();
    expect(erro.message).toMatch(/não existe mais no plano/i);
  });

  test('aulaIdx não numérico responde error', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1&aulaIdx=abc');

    expect(eventos.find(e => e.type === 'done')).toBeUndefined();
    expect(eventos.find(e => e.type === 'error')).toBeDefined();
  });

  test('preview sem aulaIdx continua usando a aula 1', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1');

    const done = eventos.find(e => e.type === 'done');
    expect(done).toBeDefined();
    expect(done.preview).toBe(true);
  });

  test('preview concluído libera o disjuntor pendente e as liberações da rodada', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);

    const eventos = await sse(ag, '/api/conteudo?preview=1&aulaIdx=0');

    expect(eventos.find(e => e.type === 'done')).toBeDefined();
    // uso.json só existe se a governança gravou algo; em ambos os casos o disjuntor
    // não pode ficar pendente depois de um preview concluído.
    const usoPath = path.join(SCR, 'uso.json');
    const uso = fs.existsSync(usoPath) ? JSON.parse(fs.readFileSync(usoPath, 'utf-8')) : {};
    expect(uso.disjuntor ?? null).toBeNull();
    expect(uso.liberadas ?? {}).toEqual({});
  });

  test('aulaIdx é ignorado sem preview=1', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3, ROTEIRO, SEC1, SEC2, SEC3]);

    // sem preview, não persiste conforme o comportamento de preview — mas não deve dar erro
    const eventos = await sse(ag, '/api/conteudo?aulaIdx=0');
    expect(eventos.some(e => e.type === 'done')).toBe(true);
    const done = eventos.find(e => e.type === 'done');
    expect(done?.preview).toBeUndefined();
  });
});

describe('aprovação do preview (POST /api/conteudo/preview/aprovar)', () => {
  test('grava preview_aprovado.txt em scr/', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    const eventos = await sse(ag, '/api/conteudo?preview=1');
    const fullText = eventos.find(e => e.type === 'done')?.fullText || 'texto de preview';

    const res = await ag.post('/api/conteudo/preview/aprovar')
      .send({ textoPreview: fullText });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    const previewPath = path.join(SCR, 'preview_aprovado.txt');
    expect(fs.existsSync(previewPath)).toBe(true);
    expect(fs.readFileSync(previewPath, 'utf-8')).toBe(fullText);
  });

  test('salva previewAprovado em projeto.json com orientacoes e aprovadoEm', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo?preview=1');

    await ag.post('/api/conteudo/preview/aprovar').send({ textoPreview: 'exemplo' });

    const p = projeto();
    expect(p.previewAprovado).toBeDefined();
    expect(p.previewAprovado.orientacoes).toBe('Use analogias práticas');
    expect(typeof p.previewAprovado.aprovadoEm).toBe('string');
    expect(new Date(p.previewAprovado.aprovadoEm).getTime()).not.toBeNaN();
  });

  test('GET /api/carregar-projeto retorna previewAprovado no response', async () => {
    const ag = await sessaoComPlano();
    OpenAI.__setResponses([ROTEIRO, SEC1, SEC2, SEC3]);
    await sse(ag, '/api/conteudo?preview=1');
    await ag.post('/api/conteudo/preview/aprovar').send({ textoPreview: 'exemplo' });

    // Nova sessão carrega o projeto salvo
    const ag2 = request.agent(app);
    const res = await ag2.post('/api/carregar-projeto').send({ pasta: PASTA });
    expect(res.status).toBe(200);
    expect(res.body.previewAprovado).toBeDefined();
    expect(res.body.previewAprovado.orientacoes).toBe('Use analogias práticas');
  });
});
