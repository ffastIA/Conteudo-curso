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
  // Teste de propriedade. A garantia depende de PALAVRAS_MAX_POR_OBJETIVO
  // (6.000) e do teto de saída (16.000) serem números independentes, em
  // arquivos diferentes, que não se conhecem. É isto que os amarra.
  //
  // A duração saiu da conta: o dimensionamento é por objetivo. O que varia aqui
  // é o teto configurado, o nível e o tipo de seção.
  test('para toda combinação de teto, nível e tipo de seção', () => {
    const tetos = [800, 1200, 3000, 6000, c.palavrasQueCabem()];
    const niveis = ['basico', 'iniciante', 'intermediario', 'avancado', 'avançado', undefined];
    const quantidades = [1, 2, 3, 5, 8, 12];

    for (const maxPorObjetivo of tetos) {
      for (const nivel of niveis) {
        const meta = c.metaPorObjetivo({ nivel, maxPorObjetivo });
        expect(meta).toBeLessThanOrEqual(Math.max(maxPorObjetivo, c.META_PALAVRAS_MIN));

        for (const n of quantidades) {
          const secoes = Array.from({ length: n }, (_, i) =>
            ({ titulo: i === n - 1 && n > 1 ? 'Síntese' : `Seção ${i + 1}` }));
          for (const metaSecao of c.metasPorSecao(meta, secoes)) {
            // `toBeLessThanOrEqual`, não `toBeLessThan`: palavrasQueCabem() é a
            // fronteira exata — no teto, o orçamento IGUALA o limite do modelo,
            // e isso satisfaz a invariante ("não excede").
            expect(c.orcamentoDeSaida(metaSecao)).toBeLessThanOrEqual(c.TETO_SAIDA_PADRAO);
          }
        }
      }
    }
  });

  // Esta é a versão da invariante depois de b5091ff, em que o pedido de uma
  // seção passou a ter DOIS termos: a prosa e os artefatos de exemplo. O
  // `Math.min` no `metaMin` é o que impede o piso editorial de vencer o limite
  // físico — sem ele, piso + reserva estouram o teto e a resposta trunca.
  //
  // A asserção é sobre PALAVRAS, não sobre o retorno de `orcamentoDeSaida()`.
  // Aquela função faz `Math.min(teto, ...)`, então "o orçamento cabe no teto" é
  // verdade por construção e não pode falhar. O que pode falhar é pedir mais
  // texto do que cabe, e é isso que se mede aqui.
  test('a invariante vale com artefatos de exemplo na conta', () => {
    const porExemplo = [400, 1000, 2000];
    const exemplos = [0, 1, 2, 3];
    const cabe = c.palavrasQueCabem();

    for (const p of porExemplo) {
      for (const n of exemplos) {
        // A fatia de cada artefato cede primeiro, se a reserva inteira não
        // couber; depois cede o piso. É a ordem que o `orcamento-etapa5.js` aplica.
        const porArtefato = n === 0 ? p : Math.min(p, Math.floor(cabe / n));
        const teto = Math.max(0, cabe - n * porArtefato);
        const meta = c.metaPorObjetivo({
          maxPorObjetivo: teto,
          metaMin: Math.min(c.META_PALAVRAS_MIN, teto)
        });
        expect({ p, n, cabe: meta + n * porArtefato <= cabe })
          .toEqual({ p, n, cabe: true });
      }
    }
  });

  test('o pior caso concebível — uma seção no teto por objetivo — ainda cabe', () => {
    // 13.500 enquanto o teto era 6.000; 2.700 depois da recalibração por
    // medição (change meta-de-palavras-alcancavel).
    expect(c.orcamentoDeSaida(c.PALAVRAS_MAX_POR_OBJETIVO)).toBe(2700);
    expect(c.orcamentoDeSaida(c.PALAVRAS_MAX_POR_OBJETIVO)).toBeLessThan(c.TETO_SAIDA_PADRAO);
  });

  // O total da aula NÃO é limitado — ele cresce com o número de objetivos, e é
  // justamente esse o ponto do modelo. A invariante é por CHAMADA, e cada
  // seção é uma chamada: 12 objetivos geram 12 pedidos de 1.200, não um de
  // 14.400.
  test('o total da aula cresce com os objetivos, sem violar a invariante por chamada', () => {
    const meta = c.metaPorObjetivo({ nivel: 'intermediario' });
    const doze = Array.from({ length: 12 }, (_, i) => ({ titulo: `Objetivo ${i + 1}` }));
    const metas = c.metasPorSecao(meta, doze);
    expect(metas.reduce((a, b) => a + b, 0)).toBe(14400);
    for (const m of metas) expect(c.orcamentoDeSaida(m)).toBeLessThan(c.TETO_SAIDA_PADRAO);
  });

  test('o teto por objetivo configurado nunca pode exceder o que cabe', () => {
    // É o `Math.min` do server.js que garante isso em runtime; aqui se prova
    // que o PADRÃO já satisfaz a relação, sem depender dele.
    expect(c.PALAVRAS_MAX_POR_OBJETIVO).toBeLessThanOrEqual(c.palavrasQueCabem());
  });
});

describe('metaPorObjetivo — dimensionamento por objetivo de aprendizagem', () => {
  // ESTE é o único teste que fixa o padrão de produto. Mudá-lo é decisão
  // deliberada; os demais passam o teto explicitamente e não se movem com ela.
  // Era 6.000 até 10/12/2026: o teto pedia 4.500 de prosa por seção, reprovava
  // TODAS e gastava uma expansão em cada uma sem chance de alcançá-lo. 1.200 é
  // o TOTAL que o modelo entrega por chamada, medido — o desconto dos artefatos
  // de exemplo sai dele em `prosaEntreguePorChamada`
  // (change meta-de-palavras-alcancavel).
  test('o padrão de produto: 1.200 palavras por objetivo', () => {
    expect(c.PALAVRAS_MAX_POR_OBJETIVO).toBe(1200);
    expect(c.metaPorObjetivo({ nivel: 'intermediario' })).toBe(1200);
    expect(c.metaPorObjetivo({ nivel: 'basico' })).toBe(1080);
    // Como o parâmetro é um MÁXIMO, o fator de nível só reduz: avançado
    // (×1,15) bate no teto e empata com intermediário. Para diferenciar no
    // topo, baixa-se o máximo.
    expect(c.metaPorObjetivo({ nivel: 'avancado' })).toBe(1200);
    // O teto é a própria entrega medida: sem artefato, pedir mais é pedir o que
    // o modelo não escreve.
    expect(c.PALAVRAS_MAX_POR_OBJETIVO).toBeLessThanOrEqual(c.prosaEntreguePorChamada(0));
  });

  test('a duração da aula não entra na conta', () => {
    // O modelo anterior derivava o tamanho de minutos × densidade. Agora a
    // duração é irrelevante: ela governa o ritmo da aula, não o volume do
    // material de apoio.
    const assinatura = Object.keys(c.metaPorObjetivo).length;
    expect(assinatura).toBeLessThanOrEqual(1); // só o objeto de opções
    expect(c.metaPorObjetivo({ nivel: 'medio', duracao: 15 }))
      .toBe(c.metaPorObjetivo({ nivel: 'medio', duracao: 600 }));
  });

  test('um teto menor limita a meta', () => {
    expect(c.metaPorObjetivo({ nivel: 'medio', maxPorObjetivo: 1200 })).toBe(1200);
    expect(c.metaPorObjetivo({ nivel: 'basico', maxPorObjetivo: 1000 })).toBe(900);
  });

  test('o piso é configurável e vence o teto quando conflitam', () => {
    expect(c.metaPorObjetivo({ nivel: 'basico', maxPorObjetivo: 300 })).toBe(800);   // piso padrão
    expect(c.metaPorObjetivo({ nivel: 'basico', maxPorObjetivo: 300, metaMin: 200 })).toBe(270);
  });

  test('os multiplicadores de nível são configuráveis', () => {
    expect(c.metaPorObjetivo({ nivel: 'basico', maxPorObjetivo: 2000, fatoresNivel: { basico: 0.5 } })).toBe(1000);
    expect(c.metaPorObjetivo({ nivel: 'avancado', maxPorObjetivo: 2000, fatoresNivel: { avancado: 0.75 } })).toBe(1500);
  });

  test('definir um nível não zera os demais — o objeto é mesclado', () => {
    // Substituir em vez de mesclar faria `basico` virar undefined e a meta NaN.
    const soAvancado = { avancado: 0.75 };
    expect(c.metaPorObjetivo({ nivel: 'basico', maxPorObjetivo: 2000, fatoresNivel: soAvancado })).toBe(1800);
    expect(c.metaPorObjetivo({ nivel: 'medio', maxPorObjetivo: 2000, fatoresNivel: soAvancado })).toBe(2000);
  });

  test('metasPorSecao aplica o peso do tipo, sem repartir um total', () => {
    const metas = c.metasPorSecao(6000, [
      { titulo: 'Quadro Sinótico', tipo: 'sinótico' },
      { titulo: 'Objetivo A' },
      { titulo: 'Objetivo B' },
      { titulo: 'Síntese' }
    ]);
    // Sinótico e síntese consolidam: PESO_* da base. Objetivos: a meta cheia.
    expect(metas).toEqual([4500, 6000, 6000, 4500]);
  });

  // O peso cai sobre a CAPACIDADE da chamada, não sobre a meta do objetivo: a
  // consolidação não carrega artefato de exemplo, então o desconto que os
  // artefatos impõem à seção de objetivo não deve encurtá-la
  // (change meta-de-palavras-alcancavel).
  test('a base da consolidação é independente da meta do objetivo', () => {
    const metas = c.metasPorSecao(900, [
      { titulo: 'Quadro Sinótico', tipo: 'sinótico' },
      { titulo: 'Objetivo A' },
      { titulo: 'Síntese' }
    ], { baseConsolidacao: 1200 });
    expect(metas).toEqual([900, 900, 900]);
    // Sem a base, o peso cairia sobre a meta já descontada e encurtaria as duas.
    expect(c.metasPorSecao(900, [{ titulo: 'Síntese' }])).toEqual([675]);
  });

  test('acrescentar um objetivo AUMENTA o material, em vez de diluí-lo', () => {
    // É o defeito central do modelo anterior: a aula mais ambiciosa saía mais
    // rasa em cada ponto, porque reparticionava um bolo fixo.
    const meta = c.metaPorObjetivo({ nivel: 'intermediario' });
    const dois = c.metasPorSecao(meta, [{ titulo: 'A' }, { titulo: 'B' }, { titulo: 'Síntese' }]);
    const cinco = c.metasPorSecao(meta, [{ titulo: 'A' }, { titulo: 'B' }, { titulo: 'C' }, { titulo: 'D' }, { titulo: 'E' }, { titulo: 'Síntese' }]);
    expect(cinco[0]).toBe(dois[0]);                        // cada objetivo mantém sua meta
    expect(cinco.reduce((a, b) => a + b, 0))
      .toBeGreaterThan(dois.reduce((a, b) => a + b, 0));   // e o total cresce
  });

  test('os fatores de nível estão nomeados e exportados', () => {
    // Os literais 0.9 e 1.15 estavam dentro de `metaPorObjetivo`, num ternário
    // — calibração pedagógica escondida no meio de uma expressão. Esta
    // asserção de valor é a que protege: se os fatores voltarem para dentro
    // da função, `c.FATORES_NIVEL` deixa de existir e ela falha.
    //
    // Havia aqui também um `not.toMatch` dos literais sobre o corpo da
    // função. Ele não acrescentava nada — a linha acima já prova o que
    // importa — e dava falso alarme fácil: qualquer `0.9` em outro cálculo,
    // ou num comentário, derrubaria o teste sem defeito nenhum.
    expect(c.FATORES_NIVEL).toEqual({ basico: 0.9, avancado: 1.15, padrao: 1 });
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
