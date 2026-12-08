'use strict';

/**
 * @file Eixo da consulta, enquadramento da metodologia na pesquisa e selo de origem
 * (change objetivos-governam-o-conteudo).
 *
 * O catálogo medido num curso real trouxe 18 temas, 14 pré-marcados, e 13 deles
 * eram de outros assuntos — seis de uma área técnica alheia ao curso e sete de
 * design instrucional. Duas das cinco consultas pedem didática por construção, e
 * o corte de frequência (>= 0,4 sobre TODAS as consultas) bastava para esses
 * temas chegarem sugeridos. Estes testes travam as três peças do conserto: a
 * metodologia enquadrada como contexto, o eixo chegando à extração e à
 * consolidação, e a origem visível na tela.
 *
 * Limite declarado: o que o MODELO responde não é testável aqui; o que se prova é
 * que a instrução chega ao prompt e que a tela sabe exibir o resultado.
 */

const fs = require('node:fs');
const path = require('node:path');
const skills = require('../../skills');

const raiz = path.join(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(raiz, 'public', 'app.js'), 'utf-8');

describe('metodologia enquadrada como contexto na pesquisa', () => {
  test('o prompt leva o bloco de metodologia E a instrução de que ela não é o assunto', () => {
    const s = skills.pesquisaWebSkill({
      nome: 'C', nivel: 'Básico', publico: 'P', metodologia: 'Aprendizagem por projetos',
      consulta: { titulo: 'Mercado', foco: 'F' }
    });
    expect(s.user).toContain('## Metodologia Pedagógica Adotada');
    expect(s.user).toContain('não é o assunto a pesquisar');
    expect(s.user).toContain('a menos que o tema do curso seja ensino');
  });

  test('sem metodologia, nenhuma das duas coisas aparece', () => {
    const s = skills.pesquisaWebSkill({ nome: 'C', nivel: 'Básico', publico: 'P', consulta: { titulo: 'T', foco: 'F' } });
    expect(s.user).not.toContain('## Metodologia Pedagógica Adotada');
    expect(s.user).not.toContain('não é o assunto a pesquisar');
  });
});

describe('extração ciente dos objetivos e do eixo', () => {
  test('o prompt nomeia os objetivos e o eixo recebido', () => {
    const s = skills.extrairTopicosSkill({
      pesquisa_id: 'c3', conteudo_pesquisa: 'TEXTO DA PESQUISA', nome: 'C', nivel: 'Básico',
      objetivos: 'Conceitos de alfa e de beta', eixo: 'didatica'
    });
    expect(s.user).toContain('Conceitos de alfa e de beta');
    expect(s.user).toContain('é deles que vem o CONTEÚDO a ensinar');
    expect(s.user).toContain('eixo "didatica"');
    expect(s.user).toContain('TEXTO DA PESQUISA');
  });

  test('o eixo padrão é conteudo e o schema exige o campo por tópico', () => {
    const s = skills.extrairTopicosSkill({ pesquisa_id: 'c1', conteudo_pesquisa: 'T', nome: 'C' });
    expect(s.user).toContain('eixo "conteudo"');
    const item = skills.SCHEMA_TOPICOS.properties.topicos.items;
    expect(item.properties.eixo).toEqual({ type: 'string' });
    expect(item.required).toContain('eixo');
  });

  test('manda marcar, não descartar, e proíbe inventar fonte', () => {
    const s = skills.extrairTopicosSkill({ pesquisa_id: 'c1', conteudo_pesquisa: 'T', nome: 'C' });
    expect(s.user).toContain('Marque, não descarte');
    expect(s.user).toContain('não invente fonte');
    expect(s.user).toContain('Não complete com conhecimento');
  });

  test('objetivos sobre ensino tornam didática o conteúdo do curso', () => {
    const s = skills.extrairTopicosSkill({ pesquisa_id: 'c3', conteudo_pesquisa: 'T', nome: 'C', eixo: 'didatica' });
    expect(s.user).toMatch(/objetivos do curso tratarem de ensino.*recebem\s+eixo "conteudo"/s);
  });
});

describe('consolidação: denominador e as três regras de sugerido', () => {
  const entradas = [
    { pesquisa_id: 'c1', eixo: 'conteudo', topicos: [] },
    { pesquisa_id: 'c2', eixo: 'conteudo', topicos: [] },
    { pesquisa_id: 'c3', eixo: 'didatica', topicos: [] },
    { pesquisa_id: 'c_obj1', eixo: 'conteudo', topicos: [] }
  ];

  test('declara ao modelo o total de consultas de conteúdo, não o total geral', () => {
    const s = skills.consolidarCatalogoSkill({ topicos_por_pesquisa: entradas, nome: 'C', objetivos: 'alfa' });
    expect(s.user).toContain('Consultas de conteúdo nesta pesquisa: 3');
    expect(s.user).toContain('Total de consultas: 4');
    expect(s.user).toContain('fração das 3 consultas de EIXO CONTEUDO');
    expect(s.user).toContain('consultas de didática NÃO entram no denominador');
  });

  test('o total informado pelo servidor prevalece sobre a contagem das entradas', () => {
    const s = skills.consolidarCatalogoSkill({
      topicos_por_pesquisa: entradas, nome: 'C', totalConsultasConteudo: 7
    });
    expect(s.user).toContain('Consultas de conteúdo nesta pesquisa: 7');
  });

  test('entrada antiga sem eixo conta como conteúdo', () => {
    const s = skills.consolidarCatalogoSkill({
      topicos_por_pesquisa: [{ pesquisa_id: 'c1', topicos: [] }, { pesquisa_id: 'c2', topicos: [] }], nome: 'C'
    });
    expect(s.user).toContain('Consultas de conteúdo nesta pesquisa: 2');
  });

  test('as três regras de sugerido vêm em ordem', () => {
    const s = skills.consolidarCatalogoSkill({ topicos_por_pesquisa: entradas, nome: 'C', objetivos: 'alfa' });
    const i1 = s.user.indexOf('citado nos objetivos do curso → sempre true');
    const i2 = s.user.indexOf('eixo "conteudo" com frequencia >= 0.4 → true');
    const i3 = s.user.indexOf('eixo "didatica" → false');
    expect(i1).toBeGreaterThan(-1);
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
    expect(s.user).toContain('NESTA ORDEM');
    // tema de didática continua no catálogo
    expect(s.user).toContain('ele continua no catálogo');
  });

  test('a regra obrigatória dos objetivos não depende de frequência', () => {
    const s = skills.consolidarCatalogoSkill({ topicos_por_pesquisa: entradas, nome: 'C', objetivos: 'alfa' });
    expect(s.user).toContain('qualquer que seja sua frequencia');
    expect(s.user).toContain('origem: "objetivo"');
  });

  test('o schema do catálogo exige eixo em cada tema', () => {
    const item = skills.SCHEMA_CATALOGO.properties.temas.items;
    expect(item.properties.eixo).toEqual({ type: 'string' });
    expect(item.required).toContain('eixo');
  });
});

describe('selo de origem na tela da curadoria', () => {
  // O mapa é lido do fonte: a suíte roda em `node`, sem DOM (ver
  // tests/unit/exemplos-controle-ui.test.js).
  const trecho = APP.match(/const SELO_ORIGEM = \{[\s\S]*?\};/);

  test('há um selo para cada um dos três valores de origem', () => {
    expect(trecho).not.toBeNull();
    // eslint-disable-next-line no-eval
    const selo = eval(`(${trecho[0].replace('const SELO_ORIGEM = ', '').replace(/;$/, '')})`);
    expect(Object.keys(selo).sort()).toEqual(['complementar', 'objetivo', 'pesquisa']);
    expect(selo.objetivo).not.toBe(selo.pesquisa);
    expect(selo.objetivo).toContain('objetivo');
  });

  test('a linha da tabela carrega a origem, e o rótulo sai do mapa', () => {
    expect(APP).toContain("tr.dataset.origem = t.origem || 'pesquisa';");
    expect(APP).toContain('const origemLabel = SELO_ORIGEM[t.origem] || SELO_ORIGEM.pesquisa;');
  });

  test('desmarcar tema dos objetivos avisa que o assunto foi declarado pelo usuário', () => {
    expect(APP).toContain("if (!cb.checked && cb.closest('tr').dataset.origem === 'objetivo') {");
    expect(APP).toContain('declarado nos objetivos do curso');
    // o alerta de alta frequência continua existindo, no ramo seguinte
    expect(APP).toContain('} else if (!cb.checked) {');
    expect(APP).toContain('das consultas da pesquisa');
  });
});
