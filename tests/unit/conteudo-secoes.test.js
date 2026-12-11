'use strict';

const {
  contarPalavras, parseRoteiroAula, metaPorObjetivo, metasPorSecao,
  verificarCompletude, caudaAberta, blocoDeCodigoAberto,
  tipoDaSecao, limparFechamentosForaDeEscopo,
  MAX_OBJETIVOS_PADRAO, MAX_SECOES_ABSOLUTO
} = require('../../conteudo-secoes');
const c = require('../../conteudo-secoes');

const palavras = (n, p = 'palavra') => Array.from({ length: n }, () => p).join(' ');

describe('tipoDaSecao', () => {
  test.each([
    ['tipo explícito sinótico', { titulo: 'Quadro Sinótico', tipo: 'sinótico' }, 'sinótico'],
    ['tipo explícito síntese', { titulo: 'Fechamento', tipo: 'sintese' }, 'sintese'],
    ['tipo com caixa e acento diferentes', { titulo: 'Fechamento', tipo: 'SINTESE' }, 'sintese'],
    ['tipo ausente, deduzido do título', { titulo: 'Síntese da Aula' }, 'sintese'],
    ['tipo fora do enum cai no título', { titulo: 'Quadro Sinótico — Revisão da Aula Anterior', tipo: 'teorica' }, 'sinótico'],
    ['seção comum com tipo', { titulo: 'Fundamentos da Lógica', tipo: 'teorica' }, 'conteudo'],
    ['seção comum sem tipo', { titulo: 'Fundamentos da Lógica' }, 'conteudo']
  ])('%s', (_nome, secao, esperado) => {
    expect(tipoDaSecao(secao)).toBe(esperado);
  });

  test('tipo ausente nunca vira síntese (regressão: toda seção fechava a aula)', () => {
    expect(tipoDaSecao({ titulo: 'Criação de Algoritmos Simples' })).toBe('conteudo');
    expect(tipoDaSecao({})).toBe('conteudo');
  });
});

describe('parseRoteiroAula', () => {
  test('lê o JSON de seções e garante a síntese por último', () => {
    const r = parseRoteiroAula(JSON.stringify({ secoes: [
      { titulo: 'Variáveis e tipos', objetivo: 'Declarar variáveis', tipo: 'teorica' },
      { titulo: 'Síntese', objetivo: 'fechar' },
      { titulo: 'Funções', objetivo: 'Criar funções', tipo: 'pratica' }
    ] }));
    expect(r.map(s => s.titulo)).toEqual(['Variáveis e tipos', 'Funções', 'Síntese']);
  });

  test('acrescenta a síntese quando o modelo não a planejou', () => {
    const r = parseRoteiroAula('{"secoes":[{"titulo":"Introdução ao tema"}]}');
    expect(r.map(s => s.titulo)).toEqual(['Introdução ao tema', 'Síntese']);
  });

  test('aceita cerca ```json e texto ao redor; remove # do título e duplicados', () => {
    const r = parseRoteiroAula('Aqui está:\n```json\n{"secoes":[{"titulo":"## Loops"},{"titulo":"loops"},{"titulo":"Arrays"}]}\n```');
    expect(r.map(s => s.titulo)).toEqual(['Loops', 'Arrays', 'Síntese']);
  });

  test.each([
    ['texto livre sem JSON', 'Conteúdo original da Aula 1.'],
    ['JSON inválido', '{secoes: [}'],
    ['sem seções', '{"secoes":[]}'],
    ['título curto demais', '{"secoes":[{"titulo":"A"}]}'],
    ['seções demais', JSON.stringify({ secoes: Array.from({ length: 13 }, (_, i) => ({ titulo: `Seção número ${i}` })) })],
    ['vazio', '']
  ])('inválido (%s) devolve null', (_nome, entrada) => {
    expect(parseRoteiroAula(entrada)).toBeNull();
  });

  describe('teto de objetivos — conta objetivos, não seções', () => {
    const objetivos = (n) => Array.from({ length: n }, (_, i) => ({ titulo: `Objetivo número ${i + 1}`, tipo: 'teorica' }));
    const roteiro = (secoes) => JSON.stringify({ secoes });

    // O teste que pune a contagem errada: síntese e quadro sinótico NÃO são
    // objetivos de aprendizagem. Contando seções, esta aula somaria 14 e seria
    // recusada por um limite de 12 — uma falha por dois que invalidaria aulas boas.
    test('12 objetivos mais sinótico e síntese passam no limite de 12', () => {
      const r = parseRoteiroAula(roteiro([
        { titulo: 'Quadro Sinótico — Revisão da Aula Anterior', tipo: 'sinótico' },
        ...objetivos(12),
        { titulo: 'Síntese da aula', tipo: 'sintese' }
      ]));
      expect(r).not.toBeNull();
      expect(r).toHaveLength(14);
      expect(r.filter(s => s.tipo === 'conteudo')).toHaveLength(12);
    });

    test('13 objetivos estouram o padrão', () => {
      expect(parseRoteiroAula(roteiro(objetivos(13)))).toBeNull();
    });

    test('o teto é parâmetro: com maxObjetivos=4, cinco objetivos são recusados', () => {
      expect(parseRoteiroAula(roteiro(objetivos(5)), { maxObjetivos: 4 })).toBeNull();
      expect(parseRoteiroAula(roteiro(objetivos(4)), { maxObjetivos: 4 })).not.toBeNull();
    });

    test('a guarda absoluta não é configurável: 50 seções caem mesmo com maxObjetivos alto', () => {
      expect(parseRoteiroAula(roteiro(objetivos(50)), { maxObjetivos: 99 })).toBeNull();
    });

    test('maxObjetivos acima da guarda absoluta é limitado a ela', () => {
      const acima = MAX_SECOES_ABSOLUTO + 1;
      expect(parseRoteiroAula(roteiro(objetivos(acima)), { maxObjetivos: 99 })).toBeNull();
    });

    // Sem o motivo, a retentativa reenvia o mesmo prompt — a mesma jogada de
    // dados com o mesmo dado. É este aviso que torna a segunda tentativa útil.
    test('aoRejeitar informa a causa e a contagem, para guiar a retentativa', () => {
      const recusas = [];
      parseRoteiroAula(roteiro(objetivos(9)), { maxObjetivos: 6, aoRejeitar: (m) => recusas.push(m) });
      expect(recusas).toEqual([{ motivo: 'objetivos-demais', objetivos: 9, max: 6 }]);
    });

    test('aoRejeitar distingue JSON inválido de objetivos demais', () => {
      const recusas = [];
      parseRoteiroAula('não é JSON', { aoRejeitar: (m) => recusas.push(m) });
      expect(recusas).toEqual([{ motivo: 'formato' }]);
    });

    test('aoRejeitar não é chamado quando o roteiro é aceito', () => {
      const recusas = [];
      const r = parseRoteiroAula(roteiro(objetivos(3)), { aoRejeitar: (m) => recusas.push(m) });
      expect(r).not.toBeNull();
      expect(recusas).toEqual([]);
    });

    test('o padrão exportado é o que o parse aplica sem parâmetro', () => {
      expect(parseRoteiroAula(roteiro(objetivos(MAX_OBJETIVOS_PADRAO)))).not.toBeNull();
      expect(parseRoteiroAula(roteiro(objetivos(MAX_OBJETIVOS_PADRAO + 1)))).toBeNull();
    });
  });

  test('normaliza o tipo de cada seção devolvida', () => {
    const r = parseRoteiroAula(JSON.stringify({ secoes: [
      { titulo: 'Variáveis e tipos', tipo: 'teorica' },
      { titulo: 'Fechamento da aula', tipo: 'SINTESE' }
    ] }));
    expect(r.map(s => s.tipo)).toEqual(['conteudo', 'sintese']);
  });

  test('move o quadro sinótico para a primeira posição', () => {
    const r = parseRoteiroAula(JSON.stringify({ secoes: [
      { titulo: 'Variáveis e tipos', tipo: 'teorica' },
      { titulo: 'Quadro Sinótico — Revisão da Aula Anterior', tipo: 'sinótico' },
      { titulo: 'Funções', tipo: 'pratica' }
    ] }));
    expect(r.map(s => s.titulo)).toEqual([
      'Quadro Sinótico — Revisão da Aula Anterior', 'Variáveis e tipos', 'Funções', 'Síntese'
    ]);
  });

  test('descarta o quadro sinótico na primeira aula do curso', () => {
    const r = parseRoteiroAula(JSON.stringify({ secoes: [
      { titulo: 'Quadro Sinótico — Revisão da Aula Anterior', tipo: 'sinótico' },
      { titulo: 'Variáveis e tipos', tipo: 'teorica' }
    ] }), { primeiraAula: true });
    expect(r.map(s => s.titulo)).toEqual(['Variáveis e tipos', 'Síntese']);
  });

  test('sem o parâmetro, o comportamento anterior é preservado', () => {
    const r = parseRoteiroAula(JSON.stringify({ secoes: [
      { titulo: 'Quadro Sinótico', tipo: 'sinótico' },
      { titulo: 'Variáveis e tipos', tipo: 'teorica' }
    ] }));
    expect(r.map(s => s.titulo)).toEqual(['Quadro Sinótico', 'Variáveis e tipos', 'Síntese']);
  });
});

describe('limparFechamentosForaDeEscopo', () => {
  const secao = (titulo, tipo, corpo) => ({ titulo, tipo, texto: `## ${titulo}\n\n${corpo}` });
  const DICA = '**💡 Dica de Ouro:** teste sempre em partes.';
  const VERIF = '**✅ Verificação de Aprendizagem:**\n1. O que é um algoritmo?\n2. Para que serve um laço?';
  const PROX = '**📌 Na Próxima Aula:** veremos funções.';
  const comTudo = (titulo, tipo) => secao(titulo, tipo, `corpo da seção\n\n${DICA}\n\n${VERIF}\n\n${PROX}`);

  test('seção de conteúdo perde Dica e Próxima Aula, mas mantém a Verificação', () => {
    const secoes = [comTudo('Fundamentos', 'conteudo')];
    const { removidos } = limparFechamentosForaDeEscopo(secoes);
    expect(removidos.map(r => r.bloco)).toEqual(['💡 Dica de Ouro', '📌 Na Próxima Aula']);
    expect(secoes[0].texto).toContain('✅ Verificação de Aprendizagem');
    expect(secoes[0].texto).toContain('Para que serve um laço?');
    expect(secoes[0].texto).not.toContain('Dica de Ouro');
    expect(secoes[0].texto).not.toContain('Na Próxima Aula');
  });

  test('quadro sinótico perde os três blocos', () => {
    const secoes = [comTudo('Quadro Sinótico', 'sinótico')];
    const { removidos } = limparFechamentosForaDeEscopo(secoes);
    expect(removidos).toHaveLength(3);
    expect(secoes[0].texto).toBe('## Quadro Sinótico\n\ncorpo da seção');
  });

  test('síntese preserva os três blocos', () => {
    const secoes = [comTudo('Síntese', 'sintese')];
    const { removidos } = limparFechamentosForaDeEscopo(secoes);
    expect(removidos).toEqual([]);
    expect(secoes[0].texto).toContain('Dica de Ouro');
    expect(secoes[0].texto).toContain('Na Próxima Aula');
  });

  test('na última aula do curso a síntese perde só a prévia', () => {
    const secoes = [comTudo('Síntese', 'sintese')];
    const { removidos } = limparFechamentosForaDeEscopo(secoes, { ultimaAula: true });
    expect(removidos.map(r => r.bloco)).toEqual(['📌 Na Próxima Aula']);
    expect(secoes[0].texto).toContain('Dica de Ouro');
    expect(secoes[0].texto).toContain('Verificação de Aprendizagem');
  });

  test('é idempotente', () => {
    const secoes = [comTudo('Fundamentos', 'conteudo'), comTudo('Síntese', 'sintese')];
    limparFechamentosForaDeEscopo(secoes);
    const antes = secoes.map(s => s.texto);
    const { removidos } = limparFechamentosForaDeEscopo(secoes);
    expect(removidos).toEqual([]);
    expect(secoes.map(s => s.texto)).toEqual(antes);
  });

  test('reconhece variação de emoji, negrito e cabeçalho', () => {
    const secoes = [
      secao('A', 'conteudo', 'corpo\n\n🎯 Dica de Ouro: comente o código.'),
      secao('B', 'conteudo', 'corpo\n\nDica de Ouro: sem emoji nenhum.'),
      secao('C', 'conteudo', 'corpo\n\n### 📌 Na Próxima Aula\nveremos laços.')
    ];
    const { removidos } = limparFechamentosForaDeEscopo(secoes);
    expect(removidos).toHaveLength(3);
    expect(secoes.map(s => s.texto)).toEqual(['## A\n\ncorpo', '## B\n\ncorpo', '## C\n\ncorpo']);
  });

  test('não corta menção em texto corrido', () => {
    const secoes = [secao('A', 'conteudo', 'Veremos na próxima aula o restante do assunto.')];
    const { removidos } = limparFechamentosForaDeEscopo(secoes);
    expect(removidos).toEqual([]);
    expect(secoes[0].texto).toContain('na próxima aula o restante');
  });

  test('o tipo é deduzido quando o roteiro não o informa', () => {
    const secoes = [{ titulo: 'Síntese da Aula', texto: `## Síntese da Aula\n\ncorpo\n\n${PROX}` }];
    expect(limparFechamentosForaDeEscopo(secoes).removidos).toEqual([]);
  });
});

describe('metas de palavras', () => {
  // A FÓRMULA, com densidade explícita: estes casos continuam válidos quando
  // PALAVRAS_POR_MINUTO for ajustado como decisão de produto. O padrão em si é
  // fixado por um teste só, em tests/unit/orcamento-de-saida.test.js.
  test('varia com o nível, respeitando teto e piso', () => {
    const max = 2000;
    expect(metaPorObjetivo({ nivel: 'intermediario', maxPorObjetivo: max })).toBe(2000);
    expect(metaPorObjetivo({ nivel: 'basico', maxPorObjetivo: max })).toBe(1800);
    expect(metaPorObjetivo({ nivel: 'avançado', maxPorObjetivo: max })).toBe(2000); // teto: o fator só reduz
    expect(metaPorObjetivo({ maxPorObjetivo: 300 })).toBe(800);                     // piso
  });

  test('aplica o peso do tipo: síntese e sinótico consolidam e pedem menos', () => {
    const metas = metasPorSecao(1000, [
      { titulo: 'A seção' }, { titulo: 'B seção' },
      { titulo: 'Quadro Sinótico', tipo: 'sinótico' }, { titulo: 'Síntese' }
    ]);
    expect(metas).toEqual([1000, 1000, 750, 750]);
  });
});

describe('verificarCompletude', () => {
  const secoes = (extra = {}) => [
    { titulo: 'Conceitos', texto: palavras(100), meta: 100 },
    { titulo: 'Prática', texto: palavras(100), meta: 100 },
    { titulo: 'Síntese', texto: palavras(50), meta: 50, ...extra }
  ];

  test('aula com todas as seções, no tamanho e terminando bem é completa', () => {
    const r = verificarCompletude({ secoes: secoes() });
    expect(r).toMatchObject({ estado: 'completa', motivos: [], ausentes: [], curtas: [], palavras: 250 });
  });

  test('seção abaixo de 80% da meta torna a aula curta (não incompleta)', () => {
    const s = secoes();
    s[0].texto = palavras(79);
    const r = verificarCompletude({ secoes: s });
    expect(r.estado).toBe('curta');
    expect(r.curtas).toEqual(['Conceitos']);
  });

  test('exatamente 80% da meta ainda é suficiente', () => {
    const s = secoes();
    s[0].texto = palavras(80);
    expect(verificarCompletude({ secoes: s }).estado).toBe('completa');
  });

  test('seção ausente (vazia) torna a aula incompleta', () => {
    const s = secoes();
    s[1].texto = '';
    const r = verificarCompletude({ secoes: s });
    expect(r.estado).toBe('incompleta');
    expect(r.ausentes).toEqual(['Prática']);
    expect(r.motivos.join(' ')).toMatch(/ausentes: Prática/);
  });

  test('seção truncada ou truncamento geral torna a aula incompleta', () => {
    expect(verificarCompletude({ secoes: secoes({ truncada: true }) }).estado).toBe('incompleta');
    expect(verificarCompletude({ texto: 'ok.', truncada: true }).estado).toBe('incompleta');
  });

  test('bloco de código aberto torna a aula incompleta', () => {
    const s = secoes();
    s[2].texto = `${palavras(50)}\n\`\`\`js\nconst a = 1;`;
    const r = verificarCompletude({ secoes: s });
    expect(r.codigoAberto).toBe(true);
    expect(r.estado).toBe('incompleta');
  });

  test('texto terminando em lista aberta ou dois-pontos torna a aula incompleta', () => {
    const s = secoes();
    s[2].texto = `${palavras(50)}\n- primeiro item\n-`;
    expect(verificarCompletude({ secoes: s }).caudaAberta).toBe(true);
    s[2].texto = `${palavras(50)} como veremos a seguir:`;
    expect(verificarCompletude({ secoes: s }).estado).toBe('incompleta');
  });

  test('síntese fora do final torna a aula incompleta', () => {
    const s = secoes();
    s.push({ titulo: 'Extra', texto: palavras(60), meta: 60 });
    const r = verificarCompletude({ secoes: s });
    expect(r.estado).toBe('incompleta');
    expect(r.motivos.join(' ')).toMatch(/síntese não está no final/);
  });

  // A síntese é reconhecida pelo TIPO, como no roteiro. O modelo pode batizá-la
  // "Reflexão sobre a Aplicação no Cotidiano"; condenar a aula pelo nome da seção
  // joga fora uma geração inteira que estava correta.
  test('última seção tipada como síntese fecha a aula, qualquer que seja o título', () => {
    const s = secoes();
    s[2] = { titulo: 'Reflexão sobre a Aplicação no Cotidiano', tipo: 'sintese', texto: palavras(50), meta: 50 };
    const r = verificarCompletude({ secoes: s });
    expect(r.motivos.join(' ')).not.toMatch(/síntese não está no final/);
    expect(r.estado).toBe('completa');
  });

  test('modo de passada única: só truncamento, código e cauda abertos são avaliados', () => {
    expect(verificarCompletude({ texto: 'Texto curto e fechado.' }).estado).toBe('completa');
    expect(verificarCompletude({ texto: 'Texto cortado no meio de' }).estado).toBe('incompleta');
    expect(verificarCompletude({ texto: '```js\nx' }).estado).toBe('incompleta');
  });
});

describe('auxiliares', () => {
  test('contarPalavras', () => {
    expect(contarPalavras('')).toBe(0);
    expect(contarPalavras('  um  dois\ntrês ')).toBe(3);
  });
  test('caudaAberta e blocoDeCodigoAberto', () => {
    expect(caudaAberta('Fim.')).toBe(false);
    expect(caudaAberta('Veja:')).toBe(true);
    expect(caudaAberta('1.')).toBe(true);
    expect(caudaAberta('Texto que termina em para')).toBe(true);
    // URL ou domínio terminando em "com" não é conector solto
    expect(caudaAberta('- fonte — https://exemplo.com')).toBe(false);
    expect(caudaAberta('Veja o site exemplo.com.br')).toBe(false);
    expect(blocoDeCodigoAberto('```a\n```')).toBe(false);
    expect(blocoDeCodigoAberto('```a')).toBe(true);
  });
});

// ── Exemplos como artefato ───────────────────────────────────────────────────
describe('contagem com artefatos de exemplo', () => {
  const COM_EXEMPLOS = [
    '## Laços',
    '',
    'Prosa da fundamentação com cinco palavras.',
    '',
    '### Exemplos práticos',
    '',
    'Analogia em prosa que deve continuar contando.',
    '',
    '#### Exemplo 1 — Soma de uma lista',
    '',
    'para cada item',
    'some ao total',
    '',
    '#### Exemplo 2 — Média',
    '',
    'divida o total',
    '',
    '### Erros comuns',
    '',
    'Texto final.'
  ].join('\n');

  test('conta os blocos de exemplo', () => {
    expect(c.contarExemplos(COM_EXEMPLOS)).toBe(2);
    expect(c.contarExemplos('sem exemplo nenhum')).toBe(0);
  });

  // O ponto da separação: sem ela, um algoritmo de 12 linhas conta 33 "palavras"
  // contra 49 de duas frases de prosa, e a seção rica em exemplo é marcada curta.
  test('a contagem sem exemplos descarta os blocos', () => {
    expect(c.contarPalavrasSemExemplos(COM_EXEMPLOS))
      .toBeLessThan(c.contarPalavras(COM_EXEMPLOS));
  });

  // Teste que pune uma remoção ampla demais: remover a subseção inteira levaria
  // junto a analogia em prosa, que sempre contou para a meta.
  test('a prosa de "### Exemplos práticos" continua contando', () => {
    const resto = c.semBlocosDeExemplo(COM_EXEMPLOS);
    expect(resto).toContain('Analogia em prosa que deve continuar contando');
    expect(resto).toContain('### Exemplos práticos');
    expect(resto).not.toContain('#### Exemplo');
    expect(resto).not.toContain('some ao total');
  });

  // É esta propriedade que faz a escolha "0 exemplos" preservar o comportamento
  // anterior à mudança.
  test('sem nenhum bloco, as duas contagens são iguais', () => {
    const semArtefato = '## S\n\n### Exemplos práticos\n\nanalogia aqui\n\n### Erros comuns\n\nfim';
    expect(c.contarPalavrasSemExemplos(semArtefato)).toBe(c.contarPalavras(semArtefato));
  });

  test('bloco no fim do texto é removido por inteiro', () => {
    const t = '## S\n\nprosa um dois\n\n#### Exemplo 1\n\ncodigo codigo codigo';
    expect(c.contarPalavrasSemExemplos(t)).toBe(5);
  });
});

describe('contagem de exemplos × cercas de código', () => {
  const CERCA = '```';

  // Material sobre documentação, Markdown ou modelos de documento mostra ao
  // aluno o cabeçalho que ele deve escrever. Dentro da cerca, `#### Exemplo 1`
  // é texto citado — não é um artefato que a seção entregou.
  const CITADO = [
    '### Conteudo',
    'Texto.',
    CERCA + 'markdown',
    '#### Exemplo 1',
    'modelo que o aluno deve preencher',
    CERCA,
    'Mais texto depois da cerca.'
  ].join('\n');

  test('cabeçalho de exemplo citado dentro de cerca não é artefato', () => {
    expect(c.contarExemplos(CITADO)).toBe(0);
  });

  // A falha oposta e pior: sem cabeçalho posterior fora da cerca, o bloco "de
  // exemplo" era comido até o fim da entrada e levava junto a prosa seguinte.
  // A seção boa aparecia com 4 palavras contra uma meta de milhares, era
  // marcada `curta` e reescrita à toa — uma chamada paga que degrada o texto.
  test('a prosa depois da cerca continua contando', () => {
    expect(c.contarPalavras(CITADO)).toBe(19);
    expect(c.contarPalavrasSemExemplos(CITADO)).toBe(19);
  });

  // Regressão oposta, que já funciona hoje: um exemplo REAL que contém uma
  // cerca dentro dele é um artefato, e o corpo inteiro sai da prosa.
  test('exemplo real com cerca dentro é contado e removido por inteiro', () => {
    const t = [
      '## S',
      'prosa um dois',
      '#### Exemplo 1',
      CERCA + 'js',
      'const x = 1;',
      CERCA,
      '### Erros comuns',
      'fim'
    ].join('\n');
    expect(c.contarExemplos(t)).toBe(1);
    const resto = c.semBlocosDeExemplo(t);
    expect(resto).not.toContain('const x = 1;');
    expect(resto).toContain('### Erros comuns');
    expect(c.contarPalavrasSemExemplos(t)).toBe(9); // ## S prosa um dois ### Erros comuns fim
  });

  // Comportamento preservado, não defeito: cerca aberta e nunca fechada depois
  // de um exemplo real faz o bloco correr até o fim da entrada.
  test('cerca aberta e não fechada depois de um exemplo real corre até o fim', () => {
    const t = ['## S', 'prosa um dois', '#### Exemplo 1', CERCA + 'js', 'const x = 1;', 'ainda dentro'].join('\n');
    expect(c.contarExemplos(t)).toBe(1);
    expect(c.contarPalavrasSemExemplos(t)).toBe(5); // ## S prosa um dois
  });

  // O caminho comum — 99% do material não tem cerca alguma. A varredura por
  // linha não pode alterar o resultado aqui, ou a correção troca um defeito
  // raro por uma regressão geral.
  test('texto sem cerca nenhuma: o caminho comum não muda', () => {
    const t = [
      '## S',
      'prosa um dois tres',
      '#### Exemplo 1',
      'corpo do primeiro',
      '#### Exemplo 2',
      'corpo do segundo',
      '### Erros comuns',
      'fim'
    ].join('\n');
    expect(c.contarExemplos(t)).toBe(2);
    expect(c.contarPalavras(t)).toBe(22);
    expect(c.contarPalavrasSemExemplos(t)).toBe(10); // ## S prosa um dois tres ### Erros comuns fim
  });

  test('vazio, null e undefined não lançam', () => {
    for (const v of ['', null, undefined]) {
      expect(c.contarExemplos(v)).toBe(0);
      expect(c.semBlocosDeExemplo(v)).toBe('');
      expect(c.contarPalavrasSemExemplos(v)).toBe(0);
    }
  });
});

describe('normalizarExemplos', () => {
  test.each([
    ['config ausente', undefined, { escopo: 'objetivo', quantidade: 1 }],
    ['escopo aula', { escopo: 'aula', quantidade: 2 }, { escopo: 'aula', quantidade: 2 }],
    ['quantidade como texto', { escopo: 'objetivo', quantidade: '3' }, { escopo: 'objetivo', quantidade: 3 }],
    ['acima do máximo', { quantidade: 9 }, { escopo: 'objetivo', quantidade: 3 }],
    ['negativa', { quantidade: -1 }, { escopo: 'objetivo', quantidade: 0 }],
    ['escopo desconhecido', { escopo: 'galaxia', quantidade: 1 }, { escopo: 'objetivo', quantidade: 1 }]
  ])('%s', (_n, entrada, esperado) => {
    expect(c.normalizarExemplos(entrada)).toEqual(esperado);
  });

  // Zero é escolha legítima ("sem artefatos numerados"), não ausência.
  test('zero sobrevive à normalização', () => {
    expect(c.normalizarExemplos({ quantidade: 0 }).quantidade).toBe(0);
  });
});

describe('exemplosPorSecao', () => {
  const SECOES = [
    { titulo: 'Quadro Sinótico', tipo: 'sinótico' },
    { titulo: 'Laços', tipo: 'teorica', exemplos: 2 },
    { titulo: 'Funções', tipo: 'pratica', exemplos: 0 },
    { titulo: 'Síntese', tipo: 'sintese' }
  ];

  test('escopo por objetivo ignora o declarado e aplica a quantidade a cada seção', () => {
    expect(c.exemplosPorSecao(SECOES, { escopo: 'objetivo', quantidade: 1 })).toEqual([0, 1, 1, 0]);
  });

  test('escopo por aula respeita o que o roteiro distribuiu', () => {
    expect(c.exemplosPorSecao(SECOES, { escopo: 'aula', quantidade: 2 })).toEqual([0, 2, 0, 0]);
  });

  test('síntese e sinótico nunca recebem artefato', () => {
    const r = c.exemplosPorSecao(SECOES, { escopo: 'objetivo', quantidade: 3 });
    expect(r[0]).toBe(0);
    expect(r[3]).toBe(0);
  });
});

describe('parseRoteiroAula — campo exemplos', () => {
  const roteiro = (secoes) => JSON.stringify({ secoes });
  const base = [
    { titulo: 'Laços de repetição', tipo: 'teorica', exemplos: 1 },
    { titulo: 'Funções puras', tipo: 'pratica', exemplos: 1 }
  ];

  test('lê o campo e o preserva nas seções', () => {
    const r = parseRoteiroAula(roteiro(base), { exemplosEsperados: 2 });
    expect(r.map(s => s.exemplos)).toEqual([1, 1, undefined]); // a síntese é acrescentada
  });

  test('soma divergente é recusada com o motivo certo', () => {
    const recusas = [];
    const r = parseRoteiroAula(roteiro(base), { exemplosEsperados: 3, aoRejeitar: (m) => recusas.push(m) });
    expect(r).toBeNull();
    expect(recusas).toEqual([{ motivo: 'exemplos-divergentes', exemplos: 2, esperado: 3 }]);
  });

  // Compatibilidade: roteiro gerado antes deste campo existir não pode quebrar.
  // "Não declarou" é diferente de "declarou zero".
  test('roteiro sem o campo não é recusado', () => {
    const semCampo = [{ titulo: 'Laços de repetição', tipo: 'teorica' }];
    expect(parseRoteiroAula(roteiro(semCampo), { exemplosEsperados: 2 })).not.toBeNull();
  });

  test('sem exemplosEsperados, a soma não é conferida', () => {
    expect(parseRoteiroAula(roteiro(base))).not.toBeNull();
  });
});

describe('verificarCompletude — exemplos declarados', () => {
  const comExemplo = (n) => Array.from({ length: n }, (_, i) => `#### Exemplo ${i + 1}\n\ncodigo`).join('\n\n');
  const secao = (titulo, exemplos, presentes) => ({
    titulo, exemplos, meta: 10,
    texto: `## ${titulo}\n\n${palavras(20)}\n\n${comExemplo(presentes)}`
  });

  // Exemplo faltando NÃO é `incompleta`: incompleta é saída quebrada e bloqueia
  // as etapas seguintes. É `curta` — ambição declarada e não alcançada.
  test('exemplo faltando rebaixa a curta, não a incompleta', () => {
    const r = verificarCompletude({ secoes: [secao('Laços', 2, 1), { titulo: 'Síntese', texto: `## Síntese\n\n${palavras(20)}` }] });
    expect(r.estado).toBe('curta');
    expect(r.semExemplos).toEqual(['Laços']);
    expect(r.motivos).toEqual([]);
  });

  test('exemplos entregues não rebaixam a aula', () => {
    const r = verificarCompletude({ secoes: [secao('Laços', 2, 2), { titulo: 'Síntese', texto: `## Síntese\n\n${palavras(20)}` }] });
    expect(r.estado).toBe('completa');
    expect(r.semExemplos).toEqual([]);
  });

  test('seção que não declara exemplos não é cobrada por eles', () => {
    const r = verificarCompletude({ secoes: [secao('Laços', 0, 0), { titulo: 'Síntese', texto: `## Síntese\n\n${palavras(20)}` }] });
    expect(r.estado).toBe('completa');
  });
});

describe('a meta é da PROSA — o artefato não entra na conta', () => {
  // Este é o teste que pune voltar a `contarPalavras` em verificarCompletude.
  //
  // O artefato infla o total sem acrescentar prosa. Contando tudo junto, uma
  // seção com pouca explicação e um exemplo volumoso parece atender à meta e
  // passa. Contando só a prosa, ela é marcada `curta` — que é a verdade: a
  // explicação ficou curta, e é a explicação que a expansão deve aprofundar.
  const META = 500;              // limiar de "curta": 400 palavras
  const PROSA = 300;             // abaixo do limiar
  const ARTEFATO = palavras(250, 'passo'); // infla o total para 550+

  const secao = {
    titulo: 'Laços',
    meta: META,
    texto: `## Laços\n\n${palavras(PROSA)}\n\n### Exemplos práticos\n\n#### Exemplo 1\n\n${ARTEFATO}`
  };
  const sintese = { titulo: 'Síntese', texto: `## Síntese\n\n${palavras(300)}` };

  test('a fixture realmente engana a contagem antiga', () => {
    expect(c.contarPalavras(secao.texto)).toBeGreaterThan(Math.round(META * c.FATOR_MINIMO));
    expect(c.contarPalavrasSemExemplos(secao.texto)).toBeLessThan(Math.round(META * c.FATOR_MINIMO));
  });

  test('a seção é marcada curta pela prosa, apesar do total inflado', () => {
    const r = verificarCompletude({ secoes: [secao, sintese] });
    expect(r.curtas).toEqual(['Laços']);
    expect(r.estado).toBe('curta');
  });
});
