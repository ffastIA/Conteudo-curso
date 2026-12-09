'use strict';

/**
 * @module reconexao-sse.test
 * Testa os dois cálculos puros da reconexão SSE da Etapa 5 — `calcularEsperaReconexao`
 * (backoff) e `parametrosDaRetomada` (o que a retomada deve pedir ao servidor). As
 * funções são extraídas do próprio `public/app.js`, que é carregado pelo navegador e
 * não exporta módulos, para que o teste não vire uma cópia que envelhece sozinha.
 */

const fs = require('fs');
const path = require('path');

const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'app.js'), 'utf-8');

/**
 * Recorta o código de uma função de topo de `public/app.js` (da declaração até a
 * primeira chave de fechamento na coluna 0).
 * @param {string} nome - Nome da função.
 * @returns {string} Código-fonte da função.
 */
function recortarFuncao(nome) {
  const re = new RegExp(`^function ${nome}\\([\\s\\S]*?^}`, 'm');
  const achado = FONTE.match(re);
  if (!achado) throw new Error(`função ${nome} não encontrada em public/app.js`);
  return achado[0];
}

const { calcularEsperaReconexao, parametrosDaRetomada } = new Function(
  `${recortarFuncao('calcularEsperaReconexao')}
   ${recortarFuncao('parametrosDaRetomada')}
   return { calcularEsperaReconexao, parametrosDaRetomada };`)();

describe('calcularEsperaReconexao', () => {
  test('dobra a cada tentativa a partir de 2 s', () => {
    expect([1, 2, 3, 4].map(calcularEsperaReconexao)).toEqual([2_000, 4_000, 8_000, 16_000]);
  });

  test('satura em 30 s', () => {
    expect(calcularEsperaReconexao(5)).toBe(30_000);
    expect(calcularEsperaReconexao(9)).toBe(30_000);
    expect(calcularEsperaReconexao(100)).toBe(30_000);
  });

  test('trata entrada ausente ou inválida como primeira tentativa', () => {
    expect(calcularEsperaReconexao()).toBe(2_000);
    expect(calcularEsperaReconexao(0)).toBe(2_000);
    expect(calcularEsperaReconexao(-3)).toBe(2_000);
    expect(calcularEsperaReconexao('x')).toBe(2_000);
  });
});

describe('parametrosDaRetomada', () => {
  const estado = {
    '01': { estado: 'completa' },
    '02': { estado: 'curta' },
    '03': { estado: 'incompleta' }
  };

  test('geração normal continua sem parâmetros (o servidor pula as completas)', () => {
    expect(parametrosDaRetomada({}, estado)).toEqual({});
  });

  test('refazer NÃO é repetido — repetir zeraria estadoAulas e recomeçaria o curso', () => {
    expect(parametrosDaRetomada({ refazer: true }, estado)).toEqual({});
  });

  test('lista alvo perde as aulas que já ficaram prontas', () => {
    expect(parametrosDaRetomada({ aulas: [1, 2, 3, 7] }, estado)).toEqual({ aulas: [3, 7] });
  });

  test('lista alvo inteiramente pronta devolve null — nada a retomar', () => {
    // `{}` significaria "gere tudo que não está completo": a retomada varreria o curso
    // inteiro e geraria aulas que o usuário não pediu nesta rodada.
    expect(parametrosDaRetomada({ aulas: [1, 2] }, estado)).toBeNull();
  });

  test('sem estado conhecido, a lista alvo é mantida', () => {
    expect(parametrosDaRetomada({ aulas: [3, 7, 9] })).toEqual({ aulas: [3, 7, 9] });
  });

  test('não quebra sem argumentos', () => {
    expect(parametrosDaRetomada()).toEqual({});
  });
});

describe('a pré-visualização também sobrevive a uma queda', () => {
  // Uma queda de conexão (um restart do servidor no meio, por exemplo) matava a
  // prévia inteira — "Erro de conexão com o servidor" — e obrigava a reabrir o
  // modal e escolher a aula de novo. A geração de conteúdo já reconectava.
  const PREVIA = FONTE.slice(
    FONTE.indexOf('async function executarPreview('),
    FONTE.indexOf('\n}', FONTE.indexOf('async function executarPreview('))
  );

  test('executarPreview passa aoReconectar, repetindo a MESMA aula', () => {
    expect(PREVIA).toMatch(/aoReconectar:\s*\(n\)\s*=>\s*executarPreview\(aulaIdx,\s*\{\s*tentativa:\s*n\s*\}\)/);
    expect(PREVIA).toMatch(/tentativaAtual:\s*tentativa/);
  });

  test('a reconexão não reconfirma o orçamento nem apaga o log', () => {
    expect(PREVIA).toMatch(/if \(!tentativa\) \{[\s\S]*confirmarEstimativa\('conteudo'\)/);
    expect(PREVIA).toMatch(/tentativa \? document\.getElementById\('logPreview'\) : initLog\('logPreview'\)/);
  });

  test('a dica de tentativas esgotadas não manda retomar o que a prévia não grava', () => {
    expect(PREVIA).toMatch(/dicaReconexaoEsgotada: 'Confira se o servidor está no ar e peça a prévia de novo\.'/);
    expect(PREVIA).not.toMatch(/Retomar geração/);
  });

  test('streamSSE usa a dica de quem chamou, com o padrão da Etapa 5', () => {
    const assinatura = FONTE.slice(FONTE.indexOf('function streamSSE(url, {'), FONTE.indexOf('const resultArea'));
    expect(assinatura).toMatch(/dicaReconexaoEsgotada = 'Confira se o servidor está no ar e use "↻ Retomar geração" para continuar de onde parou\.'/);
    expect(FONTE).toMatch(/Conexão perdida \$\{MAX_RECONEXOES\} vezes seguidas\. \$\{dicaReconexaoEsgotada\}/);
  });
});
