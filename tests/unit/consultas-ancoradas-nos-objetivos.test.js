'use strict';

// As consultas de pesquisa derivavam o assunto do NOME do curso (4 de 5), e os
// objetivos — único campo onde o assunto está escrito por extenso — ficavam com
// uma. Com um nome que não descreve o conteúdo (rótulo de trabalho, data,
// versão), o corpus inteiro saía de outro assunto e contaminava a curadoria.
// Change: objetivos-governam-o-conteudo.

const skills = require('../../skills');
const { planejarConsultasPesquisa, limitarTemasObjetivos, tetoConsultasObjetivos } = skills;

const CURSO = { nome: 'Rascunho v2', nivel: 'Básico', publico: 'adultos em formação inicial' };

describe('temas dos objetivos: teto e agrupamento', () => {
  test('lista abaixo do teto passa inteira', () => {
    expect(limitarTemasObjetivos(['a', 'b', 'c'], 4)).toEqual(['a', 'b', 'c']);
  });

  test('acima do teto, o excedente entra no último item — nenhum tema é descartado', () => {
    expect(limitarTemasObjetivos(['a', 'b', 'c', 'd', 'e'], 3)).toEqual(['a', 'b', 'c; d; e']);
  });

  test('entrada inválida ou vazia devolve lista vazia', () => {
    expect(limitarTemasObjetivos(null)).toEqual([]);
    expect(limitarTemasObjetivos(undefined)).toEqual([]);
    expect(limitarTemasObjetivos('um texto solto')).toEqual([]);
    expect(limitarTemasObjetivos(['  ', '', null])).toEqual([]);
  });

  test('o teto vem de CURADORIA_MAX_CONSULTAS_OBJETIVOS, com 4 como padrão', () => {
    const anterior = process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS;
    try {
      delete process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS;
      expect(tetoConsultasObjetivos()).toBe(4);
      process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS = '2';
      expect(tetoConsultasObjetivos()).toBe(2);
      expect(limitarTemasObjetivos(['a', 'b', 'c'])).toEqual(['a', 'b; c']);
      process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS = 'abc';
      expect(tetoConsultasObjetivos()).toBe(4);
      process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS = '0';
      expect(tetoConsultasObjetivos()).toBe(4);
    } finally {
      if (anterior === undefined) delete process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS;
      else process.env.CURADORIA_MAX_CONSULTAS_OBJETIVOS = anterior;
    }
  });
});

describe('prompt que extrai os temas e checa coerência', () => {
  const s = skills.temasDosObjetivosSkill({
    objetivos: 'Conceitos de alfa e de beta, com suas distinções.',
    nome: 'Rascunho v2',
    publico: 'quem quer aprender gama'
  });

  test('usa o modelo de economia e devolve JSON com schema', () => {
    expect(s.model).toBe(skills.modeloEconomia());
    expect(s.response_format.json_schema.schema).toBe(skills.SCHEMA_TEMAS_OBJETIVOS);
  });

  test('manda separar temas que aparecem na mesma frase', () => {
    expect(s.user).toContain('Separe temas que aparecem na mesma frase');
    expect(s.user).toContain('Conceitos de alfa e de beta');
  });

  test('exclui do conteúdo o que é forma: metodologia, avaliação, formato e público', () => {
    expect(s.user).toMatch(/NÃO inclua.*metodologia de ensino/s);
    expect(s.user).toMatch(/NÃO inclua.*avaliação/s);
    expect(s.user).toMatch(/NÃO inclua.*público-alvo/s);
  });

  test('pede a divergência de nome e público, e só quando há divergência', () => {
    expect(s.user).toContain('"nome" ou "publico"');
    expect(s.user).toContain('Rascunho v2');
    expect(s.user).toContain('quem quer aprender gama');
    expect(s.user).toContain('NÃO é divergência');
  });

  test('campos de identificação vazios não viram texto "undefined"', () => {
    const vazio = skills.temasDosObjetivosSkill({ objetivos: 'Aprender alfa' });
    expect(vazio.user).toContain('Nome do curso: (vazio)');
    expect(vazio.user).toContain('Público-alvo: (vazio)');
    expect(vazio.user).not.toContain('undefined');
  });
});

describe('planejamento das consultas', () => {
  test('o assunto vem dos temas dos objetivos, não do nome do curso', () => {
    const consultas = planejarConsultasPesquisa({
      ...CURSO,
      temasObjetivos: ['segurança da informação', 'proteção de dados']
    });
    const deConteudo = consultas.filter(c => c.eixo === 'conteudo');
    expect(deConteudo.length).toBeGreaterThan(0);
    for (const c of deConteudo) {
      expect(c.foco).toContain('segurança da informação');
      expect(c.foco).not.toContain('Rascunho v2');
    }
    // nenhuma consulta pede ao modelo que infira o assunto a partir do nome
    expect(consultas.every(c => !c.foco.includes('Rascunho v2'))).toBe(true);
  });

  test('cada consulta declara o eixo; didática fica nas duas que pedem como ensinar', () => {
    const consultas = planejarConsultasPesquisa({ ...CURSO, temasObjetivos: ['alfa'], bnccAtivo: true });
    expect(consultas.every(c => c.eixo === 'conteudo' || c.eixo === 'didatica')).toBe(true);
    const porId = Object.fromEntries(consultas.map(c => [c.id, c.eixo]));
    expect(porId).toMatchObject({ c1: 'conteudo', c2: 'conteudo', c3: 'didatica', c4: 'conteudo', c5: 'didatica' });
  });

  test('sem temas, o comportamento é o anterior: o nome volta a ser o assunto', () => {
    const consultas = planejarConsultasPesquisa({ ...CURSO, nome: 'Curso de Alfa', objetivos: 'Aprender alfa' });
    expect(consultas[0].foco).toContain('"Curso de Alfa"');
    expect(consultas.find(c => c.id === 'c_obj')).toBeTruthy();
  });

  test('sem temas e sem objetivos, nenhuma consulta de objetivos é planejada', () => {
    const consultas = planejarConsultasPesquisa({ ...CURSO });
    expect(consultas.map(c => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
  });

  test('temas acima do teto não somam consultas além do teto', () => {
    const consultas = planejarConsultasPesquisa({
      ...CURSO,
      temasObjetivos: ['a', 'b', 'c', 'd', 'e', 'f']
    });
    // o teto agrupa os temas no assunto; o número de consultas gerais não muda
    expect(consultas.map(c => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(consultas[0].foco).toContain('d; e; f');
  });
});
