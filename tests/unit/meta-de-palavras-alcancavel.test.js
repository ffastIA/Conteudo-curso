/**
 * @module tests/unit/meta-de-palavras-alcancavel
 * Testes da change `meta-de-palavras-alcancavel`.
 *
 * Fixam o invariante que o defeito violava: **o piso pedido ao modelo é o mesmo
 * que a verificação de completude cobra**. Até 10/12/2026 o prompt dizia "NO
 * MÁXIMO N palavras" e a verificação reprovava abaixo de `N × FATOR_MINIMO`, de
 * modo que o modelo era reprovado por obedecer — e as 20 aulas de um curso
 * saíram marcadas curtas.
 *
 * Fixam também que o teto padrão cabe na entrega medida, para que ninguém volte
 * a elevá-lo sem medir: um teto fora de alcance não produz texto maior, produz
 * aula reprovada e chamada de expansão gasta à toa.
 */

const fs = require('fs');
const path = require('path');
const conteudoSecoes = require('../../conteudo-secoes');
const skills = require('../../skills');

const orcamentoEtapa5 = require('../../orcamento-etapa5');

const {
  faixaDaMeta, FATOR_MINIMO, verificarCompletude, metaPorObjetivo, orcamentoDeSaida,
  criarAvisoDeMetaDesalinhada, FRACAO_CURTAS_PARA_ALERTA, metasPorSecao,
  prosaEntreguePorChamada, PALAVRAS_POR_ARTEFATO_ENTREGUE, PESO_SINTESE, PESO_SINOTICO,
  PALAVRAS_MAX_POR_OBJETIVO, PALAVRAS_ENTREGUES_POR_CHAMADA, TOKENS_POR_PALAVRA, MARGEM_ORCAMENTO
} = conteudoSecoes;

const FONTE_SECOES = fs.readFileSync(path.join(__dirname, '..', '..', 'conteudo-secoes.js'), 'utf-8');

/** Texto com exatamente `n` palavras, para medir contagem sem depender de conteúdo. */
const palavras = n => Array.from({ length: n }, (_, i) => `palavra${i}`).join(' ');

describe('faixaDaMeta', () => {
  test('o piso é a meta vezes o fator mínimo, e o teto é a meta', () => {
    expect(faixaDaMeta(1500)).toEqual({ piso: 1200, teto: 1500 });
    expect(faixaDaMeta(1000)).toEqual({ piso: Math.round(1000 * FATOR_MINIMO), teto: 1000 });
  });

  test('meta ausente ou inválida não inventa faixa', () => {
    expect(faixaDaMeta(0)).toEqual({ piso: 0, teto: 0 });
    expect(faixaDaMeta(undefined)).toEqual({ piso: 0, teto: 0 });
    expect(faixaDaMeta(-10)).toEqual({ piso: 0, teto: 0 });
  });

  test('o piso sai da MESMA constante que reprova a seção curta', () => {
    // Sabotagem coberta: trocar o fator por um literal ou por uma constante
    // própria de faixaDaMeta faz esta asserção cair, que é exatamente o defeito
    // que a change corrige — dois lugares falando do mesmo limite sem obrigação
    // de concordar.
    expect(FONTE_SECOES).toMatch(/function faixaDaMeta[\s\S]{0,220}FATOR_MINIMO/);

    for (const meta of [800, 1200, 1500, 4500]) {
      const { piso } = faixaDaMeta(meta);
      // Uma palavra abaixo do piso: reprovada. Exatamente no piso: aprovada.
      const abaixo = verificarCompletude({ secoes: [{ titulo: 'S', texto: palavras(piso - 1), meta }] });
      const emCima = verificarCompletude({ secoes: [{ titulo: 'S', texto: palavras(piso), meta }] });
      expect(abaixo.curtas).toEqual(['S']);
      expect(emCima.curtas).toEqual([]);
    }
  });
});

describe('o prompt pede o que a verificação cobra', () => {
  const ctxSecao = {
    secao: { titulo: 'Seção 1', objetivo: 'Objetivo 1', tipo: 'conteudo' },
    secoesPlanejadas: [{ titulo: 'Seção 1' }],
    resumoEscritas: '',
    nome: 'Curso X', aula: 'Aula 1', index: 0, total: 1, nivel: 'padrao'
  };

  test('a seção declara piso e teto, com o mínimo apresentado como obrigatório', () => {
    const { user } = skills.secaoConteudoSkill({ ...ctxSecao, metaPalavras: 1500 });
    expect(user).toContain('Extensão: ENTRE 1200 E 1500 palavras');
    expect(user).toContain('O mínimo é tão obrigatório quanto o máximo');
    expect(user).not.toContain('NO MÁXIMO 1500 palavras');
  });

  test('o piso declarado é o mínimo que a verificação exige para aquela meta', () => {
    for (const meta of [900, 1350, 1500]) {
      const { user } = skills.secaoConteudoSkill({ ...ctxSecao, metaPalavras: meta });
      const casado = user.match(/Extensão: ENTRE (\d+) E (\d+) palavras/);
      expect(casado).not.toBeNull();
      const pisoPedido = Number(casado[1]);
      expect(Number(casado[2])).toBe(meta);
      // O mesmo número, pedido e cobrado.
      expect(pisoPedido).toBe(faixaDaMeta(meta).piso);
      expect(verificarCompletude({ secoes: [{ titulo: 'S', texto: palavras(pisoPedido), meta }] }).curtas).toEqual([]);
      expect(verificarCompletude({ secoes: [{ titulo: 'S', texto: palavras(pisoPedido - 1), meta }] }).curtas).toEqual(['S']);
    }
  });

  test('o roteiro declara a faixa por seção de objetivo, não um número aproximado', () => {
    const { user } = skills.roteiroAulaSkill({
      metaPalavras: 1500, nome: 'Curso X', aula: 'Aula 1', index: 0, total: 1, nivel: 'padrao'
    });
    expect(user).toContain('Extensão de CADA seção de objetivo: entre 1200 e 1500 palavras');
    expect(user).not.toContain('Meta aproximada');
  });
});

describe('o teto padrão cabe na entrega medida', () => {
  test('o teto não excede o total que o modelo entrega por chamada', () => {
    // Sabotagem coberta: voltar PALAVRAS_MAX_POR_OBJETIVO a 6000 derruba este
    // teste (6000 contra 1200 entregues).
    expect(PALAVRAS_MAX_POR_OBJETIVO).toBeLessThanOrEqual(PALAVRAS_ENTREGUES_POR_CHAMADA);
  });

  test('nenhum nível pede mais que o teto', () => {
    // O fator de nível entra num min(), então só reduz: avançado empata com o teto.
    expect(metaPorObjetivo({ nivel: 'avancado' })).toBe(PALAVRAS_MAX_POR_OBJETIVO);
    expect(metaPorObjetivo({ nivel: 'padrao' })).toBe(PALAVRAS_MAX_POR_OBJETIVO);
    expect(metaPorObjetivo({ nivel: 'basico' })).toBeLessThan(PALAVRAS_MAX_POR_OBJETIVO);
  });

  test('a medição que sustenta o número está registrada junto dele', () => {
    expect(FONTE_SECOES).toMatch(/MEDIDO em [\d/]+[\s\S]{0,1600}const PALAVRAS_MAX_POR_OBJETIVO/);
    expect(PALAVRAS_ENTREGUES_POR_CHAMADA).toBeGreaterThan(0);
  });
});

// A segunda correção da change, descoberta medindo o curso gerado sob a
// primeira: o artefato de exemplo NÃO é texto extra — sai do mesmo total de
// ~1.200 palavras que o modelo escreve por chamada. A verificação mede só a
// prosa, então cada artefato pedido reduz a prosa disponível, e ignorar isso
// reprovou 88% das seções de objetivo com 2 exemplos cada.
describe('o artefato de exemplo sai da mesma chamada que a prosa', () => {
  test('cada artefato pedido desconta a prosa esperada', () => {
    expect(prosaEntreguePorChamada(0)).toBe(PALAVRAS_ENTREGUES_POR_CHAMADA);
    expect(prosaEntreguePorChamada(1)).toBe(PALAVRAS_ENTREGUES_POR_CHAMADA - PALAVRAS_POR_ARTEFATO_ENTREGUE);
    expect(prosaEntreguePorChamada(2)).toBe(PALAVRAS_ENTREGUES_POR_CHAMADA - 2 * PALAVRAS_POR_ARTEFATO_ENTREGUE);
    expect(prosaEntreguePorChamada(99)).toBe(0); // nunca negativo
  });

  test('a meta de prosa cai quando se pedem mais exemplos', () => {
    const semExemplo = orcamentoEtapa5.metaDeProsa({ nivel: 'padrao', exemplos: 0 });
    const comDois = orcamentoEtapa5.metaDeProsa({ nivel: 'padrao', exemplos: 2 });
    expect(comDois).toBeLessThan(semExemplo);
    expect(comDois).toBeLessThanOrEqual(prosaEntreguePorChamada(2));
    // Sabotagem coberta: tirar o limite medido de `metaMaxPorObjetivo` faz a
    // meta ficar igual com e sem exemplo, que é o defeito corrigido aqui.
    expect(faixaDaMeta(comDois).piso).toBeLessThanOrEqual(prosaEntreguePorChamada(2));
  });
});

describe('a consolidação não paga pelos artefatos que não carrega', () => {
  const secoes = [
    { titulo: 'Quadro Sinótico', tipo: 'sinótico' },
    { titulo: 'Objetivo A' },
    { titulo: 'Síntese' }
  ];

  test('o peso cai sobre a base informada, não sobre a meta descontada', () => {
    const [sinotico, objetivo, sintese] = metasPorSecao(900, secoes, { baseConsolidacao: 1200 });
    expect(objetivo).toBe(900);
    expect(sinotico).toBe(Math.round(1200 * PESO_SINOTICO));
    expect(sintese).toBe(Math.round(1200 * PESO_SINTESE));
    // Sem a base, o desconto dos artefatos encurtaria as duas seções que não
    // têm artefato nenhum.
    expect(metasPorSecao(900, secoes)[2]).toBeLessThan(sintese);
  });

  test('a consolidação pede menos que o objetivo quando a base é a mesma', () => {
    const metas = metasPorSecao(1200, secoes, { baseConsolidacao: 1200 });
    expect(metas[0]).toBeLessThan(metas[1]);
    expect(PESO_SINTESE).toBeLessThan(1);
  });

  test('o servidor calcula a base com zero exemplos e a propaga', () => {
    const servidor = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
    expect(servidor).toContain("metaDeProsa({ nivel, exemplos: 0 })");
    expect(servidor).toContain('{ baseConsolidacao: metaPalavrasConsolidacao }');
  });
});

describe('o orçamento continua derivado do teto', () => {
  test('o pedido de saída usa a meta cheia, não o piso', () => {
    // Sabotagem coberta: derivar o orçamento do piso devolveria o problema que
    // a derivação pela meta resolveu — a resposta deixaria de caber.
    const meta = 1500;
    expect(orcamentoDeSaida(meta)).toBe(Math.ceil(meta * TOKENS_POR_PALAVRA * MARGEM_ORCAMENTO));
    expect(orcamentoDeSaida(meta)).toBeGreaterThan(orcamentoDeSaida(faixaDaMeta(meta).piso));
  });
});

describe('meta inalcançável é denunciada, não perseguida em silêncio', () => {
  test('metade das seções curtas aciona o aviso, nomeando o parâmetro', () => {
    const avisar = criarAvisoDeMetaDesalinhada();
    const aviso = avisar({ totalSecoes: 6, curtas: 3, aula: 2 });
    expect(aviso).toContain('Aula 2');
    expect(aviso).toContain('3 de 6');
    expect(aviso).toContain('PALAVRAS_MAX_POR_OBJETIVO');
  });

  test('abaixo da metade não acusa a meta — a expansão é o mecanismo normal', () => {
    const avisar = criarAvisoDeMetaDesalinhada();
    expect(avisar({ totalSecoes: 6, curtas: 2, aula: 1 })).toBeNull();
    expect(avisar({ totalSecoes: 6, curtas: 0, aula: 2 })).toBeNull();
    expect(FRACAO_CURTAS_PARA_ALERTA).toBe(0.5);
  });

  test('o aviso sai uma vez por geração, não uma vez por aula', () => {
    const avisar = criarAvisoDeMetaDesalinhada();
    expect(avisar({ totalSecoes: 6, curtas: 6, aula: 1 })).toContain('6 de 6');
    expect(avisar({ totalSecoes: 6, curtas: 6, aula: 2 })).toBeNull();
    expect(avisar({ totalSecoes: 6, curtas: 5, aula: 3 })).toBeNull();
  });

  test('cada geração tem a sua instância, e a seguinte volta a poder avisar', () => {
    const primeira = criarAvisoDeMetaDesalinhada();
    primeira({ totalSecoes: 4, curtas: 4, aula: 1 });
    expect(criarAvisoDeMetaDesalinhada()({ totalSecoes: 4, curtas: 4, aula: 1 })).not.toBeNull();
  });

  test('aula sem seções (passada única) não dispara aviso', () => {
    expect(criarAvisoDeMetaDesalinhada()({ totalSecoes: 0, curtas: 0, aula: 1 })).toBeNull();
  });

  test('o servidor emite o aviso no fecho da aula, uma instância por geração', () => {
    const servidor = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');
    expect(servidor).toContain('conteudoSecoes.criarAvisoDeMetaDesalinhada()');
    expect(servidor).toMatch(/const avisoMeta = avisarMetaDesalinhada\(\{[\s\S]{0,200}curtas: resultado\.curtas\?\.length/);
    expect(servidor).toMatch(/if \(avisoMeta\) \{[\s\S]{0,160}logger\.warn[\s\S]{0,160}type: 'warning'/);
  });
});
