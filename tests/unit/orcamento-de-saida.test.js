'use strict';

/**
 * @module orcamento-de-saida.test
 * Cobre a change `orcamento-de-saida-derivado-da-meta`.
 *
 * A invariante é: **nenhuma chamada pede mais texto do que cabe no seu próprio
 * teto.** Antes, o teto era um número fixo por etapa, escolhido à parte da meta
 * de palavras — simultaneamente excessivo para a seção pequena e insuficiente
 * para a grande.
 */

const c = require('../../conteudo-secoes');

describe('orcamentoDeSaida — o teto acompanha o pedido', () => {
  test('é proporcional à meta', () => {
    expect(c.orcamentoDeSaida(600)).toBe(1350);
    expect(c.orcamentoDeSaida(2160)).toBe(4860);
  });

  test('a folga relativa é a mesma para pedidos grandes e pequenos', () => {
    const folga = (meta) => c.orcamentoDeSaida(meta) / (meta * c.TOKENS_POR_PALAVRA);
    expect(folga(600)).toBeCloseTo(folga(2160), 2);
    expect(folga(600)).toBeCloseTo(c.MARGEM_ORCAMENTO, 2);
  });

  test('nunca ultrapassa o teto do modelo', () => {
    expect(c.orcamentoDeSaida(999999)).toBe(c.TETO_SAIDA_PADRAO);
    expect(c.orcamentoDeSaida(5000, { teto: 4000 })).toBe(4000);
  });

  test('meta ausente ou inválida não produz orçamento negativo', () => {
    for (const v of [0, -5, null, undefined, NaN, 'abc']) {
      expect(c.orcamentoDeSaida(v)).toBe(0);
    }
  });
});

describe('palavrasQueCabem — a inversa', () => {
  test('é coerente com orcamentoDeSaida', () => {
    const cabem = c.palavrasQueCabem();
    expect(c.orcamentoDeSaida(cabem)).toBeLessThanOrEqual(c.TETO_SAIDA_PADRAO);
    expect(c.orcamentoDeSaida(cabem + 1)).toBe(c.TETO_SAIDA_PADRAO); // já saturou
  });

  test('com os valores atuais, cabem 7.111 palavras', () => {
    expect(c.palavrasQueCabem(16000)).toBe(7111);
  });
});

describe('cabeNoTeto — usada pela Etapa 6 antes de montar o prompt', () => {
  test('aula que cabe e aula que não cabe', () => {
    expect(c.cabeNoTeto(2000)).toBe(true);
    expect(c.cabeNoTeto(9000)).toBe(false);
  });

  test('a fronteira é exatamente palavrasQueCabem', () => {
    const limite = c.palavrasQueCabem();
    expect(c.cabeNoTeto(limite)).toBe(true);
    expect(c.cabeNoTeto(limite + 500)).toBe(false);
  });
});

describe('A INVARIANTE: nenhum pedido da Etapa 5 excede o teto do modelo', () => {
  // Teste de propriedade. A garantia depende de META_PALAVRAS_MAX (6.000) e do
  // teto de saída (16.000) serem números independentes, em arquivos diferentes,
  // que não se conhecem. É isto que os amarra.
  test('para toda combinação de duração, nível e nº de seções', () => {
    const duracoes = [15, 30, 45, 60, 90, 120, 180, 240, 480, 1440];
    const niveis = ['basico', 'iniciante', 'intermediario', 'avancado', 'avançado', undefined];
    const quantidades = [1, 2, 3, 5, 8, 12];

    for (const duracao of duracoes) {
      for (const nivel of niveis) {
        const meta = c.estimarMetaPalavrasAula({ duracao, nivel });
        expect(meta).toBeLessThanOrEqual(c.META_PALAVRAS_MAX);

        for (const n of quantidades) {
          const secoes = Array.from({ length: n }, (_, i) =>
            ({ titulo: i === n - 1 && n > 1 ? 'Síntese' : `Seção ${i + 1}` }));
          for (const metaSecao of c.distribuirMetaPalavras(meta, secoes)) {
            expect(c.orcamentoDeSaida(metaSecao)).toBeLessThan(c.TETO_SAIDA_PADRAO);
          }
        }
      }
    }
  });

  test('o pior caso concebível — a aula inteira numa seção só — ainda cabe', () => {
    expect(c.orcamentoDeSaida(c.META_PALAVRAS_MAX)).toBe(13500);
    expect(c.orcamentoDeSaida(c.META_PALAVRAS_MAX)).toBeLessThan(c.TETO_SAIDA_PADRAO);
  });

  test('o teto de palavras configurado nunca pode exceder o que cabe', () => {
    // É o `Math.min` do server.js que garante isso em runtime; aqui se prova
    // que o PADRÃO já satisfaz a relação, sem depender dele.
    expect(c.META_PALAVRAS_MAX).toBeLessThanOrEqual(c.palavrasQueCabem());
  });
});

describe('estimarMetaPalavrasAula com limites configuráveis', () => {
  // ESTE é o único teste que fixa o padrão de produto. Mudá-lo é uma decisão
  // deliberada; os demais usam densidade explícita e não se movem com ela.
  test('o padrão de produto: uma aula de 60 min mira o teto de 6.000 palavras', () => {
    expect(c.PALAVRAS_POR_MINUTO).toBe(100);
    expect(c.estimarMetaPalavrasAula({ duracao: 60, nivel: 'intermediario' })).toBe(6000);
    expect(c.estimarMetaPalavrasAula({ duracao: 30, nivel: 'intermediario' })).toBe(3000);
    // Acima de 60 min a duração deixa de diferenciar: tudo bate no teto.
    expect(c.estimarMetaPalavrasAula({ duracao: 120, nivel: 'intermediario' })).toBe(6000);
    expect(c.estimarMetaPalavrasAula({ duracao: 5, nivel: 'basico' })).toBe(800); // piso
  });

  // Os demais fixam a FÓRMULA, com densidade explícita.
  const ppm = 30;

  test('um teto menor limita a meta', () => {
    expect(c.estimarMetaPalavrasAula({ duracao: 300, nivel: 'medio', metaMax: 4000, palavrasPorMinuto: ppm })).toBe(4000);
  });

  test('a densidade por minuto é configurável', () => {
    expect(c.estimarMetaPalavrasAula({ duracao: 60, nivel: 'intermediario', palavrasPorMinuto: 20 })).toBe(1200);
  });

  test('o piso é configurável', () => {
    expect(c.estimarMetaPalavrasAula({ duracao: 5, nivel: 'basico', metaMin: 400, palavrasPorMinuto: ppm })).toBe(400);
  });

  test('os multiplicadores de nível são configuráveis', () => {
    expect(c.estimarMetaPalavrasAula({ duracao: 60, nivel: 'avancado', fatoresNivel: { avancado: 1.5 }, palavrasPorMinuto: ppm })).toBe(2700);
    expect(c.estimarMetaPalavrasAula({ duracao: 60, nivel: 'basico', fatoresNivel: { basico: 0.5 }, palavrasPorMinuto: ppm })).toBe(900);
  });

  test('definir um nível não zera os demais — o objeto é mesclado', () => {
    // Substituir em vez de mesclar faria `basico` virar undefined e a meta NaN.
    const soAvancado = { avancado: 1.5 };
    expect(c.estimarMetaPalavrasAula({ duracao: 60, nivel: 'basico', fatoresNivel: soAvancado, palavrasPorMinuto: ppm })).toBe(1620);
    expect(c.estimarMetaPalavrasAula({ duracao: 60, nivel: 'intermediario', fatoresNivel: soAvancado, palavrasPorMinuto: ppm })).toBe(1800);
  });

  test('os fatores de nível estão nomeados e exportados, não inline', () => {
    expect(c.FATORES_NIVEL).toEqual({ basico: 0.9, avancado: 1.15, padrao: 1 });
    const fs = require('fs');
    const path = require('path');
    const corpo = fs.readFileSync(path.join(__dirname, '..', '..', 'conteudo-secoes.js'), 'utf-8')
      .match(/function estimarMetaPalavrasAula\([\s\S]*?\n}/)[0];
    // Os literais 0.9 e 1.15 estavam aqui dentro, num ternário — calibração
    // pedagógica escondida no meio de uma expressão.
    expect(corpo).not.toMatch(/0\.9|1\.15/);
  });

  test('o módulo continua puro — não lê o ambiente', () => {
    const fs = require('fs');
    const path = require('path');
    const FONTE = fs.readFileSync(path.join(__dirname, '..', '..', 'conteudo-secoes.js'), 'utf-8');
    // Olha o CÓDIGO, não os comentários: o próprio JSDoc da função menciona
    // `process.env` para dizer que não o lê, e uma busca crua acusaria isso.
    const codigo = FONTE
      .replace(/\/\*[\s\S]*?\*\//g, '')   // blocos JSDoc
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1'); // comentários de linha
    // O @module promete "sem I/O, testável de forma isolada". Ler o ambiente
    // aqui tornaria os testes dependentes de ordem de execução.
    expect(codigo).not.toContain('process.env');
    expect(codigo).not.toMatch(/require\(/);
  });
});
