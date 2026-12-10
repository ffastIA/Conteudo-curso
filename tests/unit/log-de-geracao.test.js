'use strict';

/**
 * @module tests/unit/log-de-geracao
 * O log de geração grava por acréscimo, e o custo de uma entrada não depende do
 * histórico.
 *
 * Antes de 10/12/2026 o formato era um array JSON, que só é válido fechado: para
 * somar uma linha era preciso reescrever o todo. O teto de 2000 entradas não
 * resolvia, apenas saturava — medido num log real, 1968 entradas, 665 KB, 23 ms
 * de parse e serialização por chamada ao modelo, numa pasta sincronizada.
 */

jest.mock('openai');

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  anexarGeracaoLog, lerGeracaoLog, caminhoGeracaoLog, podarGeracaoLog,
  MAX_ENTRADAS_GERACAO_LOG, PODA_GERACAO_LOG_BYTES
} = require('../../server');

const pastasCriadas = [];
/**
 * Cria uma pasta de projeto descartável e devolve a sessão que aponta para ela.
 * @returns {{sess: Object, scr: string}} Sessão e pasta `scr` correspondente.
 * @example const { sess, scr } = projetoTemp();
 */
function projetoTemp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-geracao-log-'));
  pastasCriadas.push(dir);
  const sess = { config: { nome: 'Curso de Teste', pastaProjeto: dir } };
  return { sess, scr: path.dirname(caminhoGeracaoLog(sess)) };
}

afterAll(() => {
  for (const d of pastasCriadas) fs.rmSync(d, { recursive: true, force: true });
  pastasCriadas.length = 0;
});

describe('gravação por acréscimo', () => {
  test('cada chamada acrescenta uma linha, na ordem', () => {
    const { sess, scr } = projetoTemp();
    anexarGeracaoLog(sess, { traceId: 'a', etapa: 'conteudo' });
    anexarGeracaoLog(sess, { traceId: 'b', etapa: 'revisao' });

    const lidas = lerGeracaoLog(scr);
    expect(lidas.map(e => e.traceId)).toEqual(['a', 'b']);
    expect(lidas[0].em).toEqual(expect.any(String));
  });

  // O ponto da mudança: o arquivo anterior não é lido nem reserializado.
  test('acrescentar NÃO relê o arquivo', () => {
    const { sess } = projetoTemp();
    anexarGeracaoLog(sess, { traceId: 'a' });

    const arquivo = caminhoGeracaoLog(sess);
    const readSpy = jest.spyOn(fs, 'readFileSync');
    const appendSpy = jest.spyOn(fs, 'appendFileSync');
    anexarGeracaoLog(sess, { traceId: 'b' });

    const leuOLog = readSpy.mock.calls.some(c => String(c[0]) === arquivo);
    expect(leuOLog).toBe(false);
    expect(appendSpy).toHaveBeenCalled();
    readSpy.mockRestore();
    appendSpy.mockRestore();
  });

  test('uma entrada por linha, sem indentação', () => {
    const { sess } = projetoTemp();
    anexarGeracaoLog(sess, { traceId: 'a', etapa: 'conteudo' });
    anexarGeracaoLog(sess, { traceId: 'b', etapa: 'conteudo' });

    const bruto = fs.readFileSync(caminhoGeracaoLog(sess), 'utf-8');
    expect(bruto.trimEnd().split('\n')).toHaveLength(2);
    expect(bruto).not.toMatch(/\n {2}"/); // sem `null, 2`
  });

  test('o custo por entrada não cresce com o histórico', () => {
    const { sess } = projetoTemp();
    const arquivo = caminhoGeracaoLog(sess);
    const entrada = { traceId: 'x', etapa: 'conteudo', tokens: { entrada: 1, saida: 2 } };

    anexarGeracaoLog(sess, entrada);
    const umaLinha = fs.statSync(arquivo).size;
    for (let i = 0; i < 500; i++) anexarGeracaoLog(sess, entrada);
    const depois = fs.statSync(arquivo).size;

    // Cresce de forma linear no número de entradas — não quadrática, que é o que
    // reescrever o array inteiro produzia em trabalho acumulado.
    expect(depois).toBeGreaterThan(umaLinha * 400);
    expect(depois).toBeLessThan(umaLinha * 600);
  });

  test('sem projeto identificável não grava nada', () => {
    expect(() => anexarGeracaoLog(null, { traceId: 'a' })).not.toThrow();
    expect(() => anexarGeracaoLog({ config: {} }, { traceId: 'a' })).not.toThrow();
  });

  test('falha ao gravar não derruba a geração', () => {
    const { sess } = projetoTemp();
    const spy = jest.spyOn(fs, 'appendFileSync').mockImplementation(() => {
      throw new Error('disco cheio');
    });
    expect(() => anexarGeracaoLog(sess, { traceId: 'a' })).not.toThrow();
    spy.mockRestore();
  });
});

describe('poda', () => {
  // A poda é relida-e-reescrita; o sinal de que ela NÃO rodou é não ter havido
  // leitura do arquivo. (Espionar `writeFileSync` não serve: no Node o
  // `appendFileSync` é implementado em cima dele, então acusaria todo acréscimo.)
  test('não roda enquanto o arquivo é pequeno', () => {
    const { sess } = projetoTemp();
    const arquivo = caminhoGeracaoLog(sess);
    const readSpy = jest.spyOn(fs, 'readFileSync');
    for (let i = 0; i < 50; i++) anexarGeracaoLog(sess, { traceId: String(i) });
    expect(readSpy.mock.calls.some(c => String(c[0]) === arquivo)).toBe(false);
    readSpy.mockRestore();
  });

  test('preserva o teto e descarta as mais antigas', () => {
    const { sess, scr } = projetoTemp();
    const arquivo = caminhoGeracaoLog(sess);
    const linhas = [];
    for (let i = 0; i < MAX_ENTRADAS_GERACAO_LOG + 25; i++) {
      linhas.push(JSON.stringify({ traceId: String(i) }));
    }
    fs.writeFileSync(arquivo, linhas.join('\n') + '\n', 'utf-8');

    podarGeracaoLog(arquivo);
    const lidas = lerGeracaoLog(scr);
    expect(lidas).toHaveLength(MAX_ENTRADAS_GERACAO_LOG);
    expect(lidas[0].traceId).toBe('25');
    expect(lidas.at(-1).traceId).toBe(String(MAX_ENTRADAS_GERACAO_LOG + 24));
  });

  test('abaixo do teto a poda não remove nada', () => {
    const { sess, scr } = projetoTemp();
    anexarGeracaoLog(sess, { traceId: 'a' });
    podarGeracaoLog(caminhoGeracaoLog(sess));
    expect(lerGeracaoLog(scr)).toHaveLength(1);
  });

  test('o limiar é de tamanho, não de contagem', () => {
    expect(PODA_GERACAO_LOG_BYTES).toBeGreaterThan(100 * 1024);
  });
});

describe('leitura dos dois formatos', () => {
  test('lê o array JSON antigo sem converter', () => {
    const { sess, scr } = projetoTemp();
    fs.mkdirSync(scr, { recursive: true });
    const antigo = path.join(scr, 'geracao_log.json');
    fs.writeFileSync(antigo, JSON.stringify([{ traceId: 'velho' }], null, 2), 'utf-8');

    expect(lerGeracaoLog(scr).map(e => e.traceId)).toEqual(['velho']);
    // Não foi convertido nem reescrito: o arquivo do usuário fica como estava.
    expect(fs.existsSync(path.join(scr, 'geracao_log.jsonl'))).toBe(false);
    expect(JSON.parse(fs.readFileSync(antigo, 'utf-8'))).toHaveLength(1);
  });

  test('havendo os dois, o formato novo manda', () => {
    const { sess, scr } = projetoTemp();
    anexarGeracaoLog(sess, { traceId: 'novo' });
    fs.writeFileSync(path.join(scr, 'geracao_log.json'),
      JSON.stringify([{ traceId: 'velho' }]), 'utf-8');
    expect(lerGeracaoLog(scr).map(e => e.traceId)).toEqual(['novo']);
  });

  test('linha truncada não derruba as demais', () => {
    const { sess, scr } = projetoTemp();
    anexarGeracaoLog(sess, { traceId: 'a' });
    anexarGeracaoLog(sess, { traceId: 'b' });
    fs.appendFileSync(caminhoGeracaoLog(sess), '{"traceId":"c","etap', 'utf-8');

    expect(lerGeracaoLog(scr).map(e => e.traceId)).toEqual(['a', 'b']);
  });

  test('pasta sem log nenhum devolve lista vazia', () => {
    const { scr } = projetoTemp();
    fs.mkdirSync(scr, { recursive: true });
    expect(lerGeracaoLog(scr)).toEqual([]);
  });

  test('a linha de base versionada continua legível', () => {
    const baseline = path.join(__dirname, '..', '..', 'docs', 'baseline', 'capcut');
    const entradas = lerGeracaoLog(baseline);
    expect(entradas.length).toBeGreaterThan(0);
    expect(entradas[0]).toHaveProperty('etapa');
  });
});

describe('escrita atômica não deixa temporário para trás', () => {
  // O temporário leva o PID no nome, então um resto de processo morto nunca é
  // reaproveitado: fica na pasta do curso — que costuma sincronizar — para
  // sempre. Em 10/12/2026 havia um `uso.json.tmp-40868` órfão em disco.
  const FONTES = [
    ['server.js', path.join(__dirname, '..', '..', 'server.js')],
    ['orcamento.js', path.join(__dirname, '..', '..', 'orcamento.js')]
  ];

  test.each(FONTES)('%s: todo .tmp- tem limpeza no catch', (_nome, caminho) => {
    const fonte = fs.readFileSync(caminho, 'utf-8');
    const criados = (fonte.match(/\.tmp-\$\{process\.pid\}/g) || []).length;
    const limpezas = (fonte.match(/unlinkSync\(tmp/g) || []).length;
    expect(criados).toBeGreaterThan(0);
    expect(limpezas).toBe(criados);
  });
});
