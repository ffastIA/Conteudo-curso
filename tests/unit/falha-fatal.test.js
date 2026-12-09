/**
 * @module tests/unit/falha-fatal
 * @description Cobre a rede de segurança que impede uma exceção fora de rota de
 * derrubar o servidor — e com ele as sessões em memória de quem está no meio de
 * uma geração — e que grava o rastro em arquivo, porque a rolagem do terminal
 * se perde justamente quando é preciso lê-la.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ARQUIVO = path.join(os.tmpdir(), `falhas-teste-${process.pid}.log`);
process.env.ARQUIVO_FALHAS = ARQUIVO;
const app = require('../../server');

const lerArquivo = () => (fs.existsSync(ARQUIVO) ? fs.readFileSync(ARQUIVO, 'utf-8') : '');

// A suíte roda com LOG_LEVEL=silent; aqui o console importa, porque é nele que
// o rastro aparece para quem está olhando o servidor rodar.
beforeAll(() => {
  process.env.LOG_LEVEL = 'error';
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  process.env.LOG_LEVEL = 'silent';
  jest.restoreAllMocks();
  process.env.ARQUIVO_FALHAS = ARQUIVO;
  if (fs.existsSync(ARQUIVO)) fs.unlinkSync(ARQUIVO);
});

beforeEach(() => {
  process.env.ARQUIVO_FALHAS = ARQUIVO;
  if (fs.existsSync(ARQUIVO)) fs.unlinkSync(ARQUIVO);
});

describe('registrarFalhaFatal', () => {
  test('grava rótulo e pilha no arquivo, e também no console', () => {
    const erro = new Error('explodiu no timer');
    app.registrarFalhaFatal('excecao-nao-tratada', erro);

    const gravado = lerArquivo();
    expect(gravado).toContain('excecao-nao-tratada');
    expect(gravado).toContain('explodiu no timer');
    expect(gravado).toContain('falha-fatal.test.js'); // a pilha, não só a mensagem
    expect(console.error).toHaveBeenCalled();
  });

  test('acumula uma falha após a outra (o arquivo é histórico, não instantâneo)', () => {
    app.registrarFalhaFatal('rejeicao-nao-tratada', new Error('primeira'));
    app.registrarFalhaFatal('excecao-nao-tratada', new Error('segunda'));

    const gravado = lerArquivo();
    expect(gravado).toContain('primeira');
    expect(gravado).toContain('segunda');
  });

  // O arquivo fica na máquina do usuário, mas um rastro pode trazer a chave de
  // API dentro da mensagem do provedor — e o arquivo pode acabar colado num
  // relatório de erro. A máscara do logger vale para ele também.
  test('oculta segredo que venha dentro da pilha', () => {
    app.registrarFalhaFatal('excecao-nao-tratada', new Error('401 com api_key=sk-abcdefgh12345678'));

    const gravado = lerArquivo();
    expect(gravado).not.toContain('sk-abcdefgh12345678');
    expect(gravado).toContain('[oculto]');
  });

  test('valor rejeitado que não é Error vira texto', () => {
    app.registrarFalhaFatal('rejeicao-nao-tratada', 'string solta');
    expect(lerArquivo()).toContain('string solta');
  });

  // Se gravar falhar, o processo não pode cair POR CAUSA da rede de segurança:
  // seria o defeito que ela existe para evitar.
  test('não propaga erro quando o arquivo não pode ser escrito', () => {
    process.env.ARQUIVO_FALHAS = os.tmpdir(); // diretório: appendFileSync lança EISDIR
    expect(() => app.registrarFalhaFatal('excecao-nao-tratada', new Error('x'))).not.toThrow();
    expect(console.error).toHaveBeenCalled();
  });

  test('arquivoDeFalhas cai na raiz do projeto quando o ambiente não define', () => {
    delete process.env.ARQUIVO_FALHAS;
    expect(app.arquivoDeFalhas()).toMatch(/falhas\.log$/);
  });
});

describe('ligação com o processo', () => {
  test('exceção não tratada e rejeição não tratada têm tratador registrado', () => {
    expect(process.listenerCount('uncaughtException')).toBeGreaterThan(0);
    expect(process.listenerCount('unhandledRejection')).toBeGreaterThan(0);
  });
});
