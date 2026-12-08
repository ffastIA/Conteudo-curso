'use strict';

/**
 * @file A rejeição de um handler `async` vira `next(err)`, não queda do processo.
 *
 * O Express 4 captura `throw` síncrono de um handler, mas não a rejeição de um
 * handler `async`: ela sobe como `unhandledRejection` e o Node 22 encerra o
 * processo. Num servidor que guarda as sessões em memória isso não é só um 500
 * perdido — é o progresso de todos os projetos abertos. Foi assim que um
 * `log.push` sobre um objeto, na confirmação da curadoria, derrubou o servidor
 * inteiro e apareceu na tela como "erro de fetch".
 */

const { envolverAsync } = require('../../server');

/** @returns {{req: Object, res: Object}} Par de dublês suficientes para o handler. */
const dubles = () => ({ req: {}, res: {} });

describe('envolverAsync', () => {
  test('rejeição de handler async vai para o next', async () => {
    const erro = new Error('log.push is not a function');
    const protegido = envolverAsync(async () => { throw erro; });
    const recebidos = [];
    const { req, res } = dubles();

    protegido(req, res, e => recebidos.push(e));
    // O `catch` só roda no próximo tick: sem esta espera o teste passaria
    // mesmo sem a correção.
    await Promise.resolve();

    expect(recebidos).toEqual([erro]);
  });

  test('throw síncrono também vai para o next', () => {
    const erro = new Error('síncrono');
    const recebidos = [];
    const { req, res } = dubles();

    envolverAsync(() => { throw erro; })(req, res, e => recebidos.push(e));

    expect(recebidos).toEqual([erro]);
  });

  test('handler que resolve não chama o next', async () => {
    const recebidos = [];
    const { req, res } = dubles();

    envolverAsync(async () => 'ok')(req, res, e => recebidos.push(e));
    await Promise.resolve();

    expect(recebidos).toEqual([]);
  });

  test('tratador de erro (4 parâmetros) passa intacto', () => {
    // Envolver mudaria a aridade e o Express deixaria de reconhecê-lo como
    // tratador de erro — o efeito seria o oposto do pretendido.
    const tratador = (_err, _req, _res, _next) => {};
    expect(envolverAsync(tratador)).toBe(tratador);
  });

  test('o que não é função passa intacto', () => {
    expect(envolverAsync(undefined)).toBeUndefined();
    expect(envolverAsync('nao-funcao')).toBe('nao-funcao');
  });
});
