'use strict';

/**
 * @module tests/unit/divisao-em-aulas
 * @description O prompt que corrige a divisão do curso: leva a divisão anterior
 * e manda a edição no sentido do erro.
 *
 * A versão anterior mandava um NÚMERO ("sua resposta continha 21") e a ordem de
 * consolidar — sempre, qualquer que fosse o sinal. Sem a lista em mãos, "funda
 * tópicos afins" é ordem sem objeto: o modelo rederivava o curso inteiro a cada
 * tentativa e caía onde caísse. Em 09/12/2026 um curso de 20 aulas rendeu 21,
 * 18 e 21 — e a tentativa que veio com 18, faltando duas, foi instruída a
 * fundir ainda mais.
 *
 * O caminho natural de um modelo para reduzir a contagem é descartar conteúdo,
 * e tema aprovado na curadoria não pode sair daqui: cada um é obrigado a
 * aparecer em algum módulo do plano de ensino. Quem corta escopo é o usuário,
 * na Etapa 2.5. Por isso a proibição vale nas duas direções.
 */

const skills = require('../../skills');

const dados = {
  nome: 'Curso Qualquer',
  carga: '20',
  duracao: '60',
  nivel: 'basico',
  publico: 'Equipe',
  planoEnsino: 'Módulo 1: tema A\nMódulo 2: tema B',
  numAulas: 20
};

const aulasDe = (n) => Array.from({ length: n }, (_, i) => ({
  titulo: `Aula ${i + 1}`, modulo: i < n / 2 ? 'Módulo 1' : 'Módulo 2', objetivos: 'obj'
}));
const prompt = (correcao, divisaoAnterior) =>
  skills.planLessonsSkill({ ...dados, correcao, divisaoAnterior }).user;

describe('primeira tentativa', () => {
  test('não fala de tentativa anterior nem de correção', () => {
    const user = skills.planLessonsSkill(dados).user;
    expect(user).not.toMatch(/sua resposta anterior/i);
    expect(user).not.toMatch(/FUNDA|DESDOBRE/);
    expect(user).toContain('exatamente 20 aulas');
  });
});

describe('a retentativa recebe a divisão anterior', () => {
  const user = prompt(22, aulasDe(22));

  test('diz quantas vieram e quantas são exigidas', () => {
    expect(user).toMatch(/sua resposta anterior continha 22 aula\(s\)/i);
    expect(user).toMatch(/exigido é exatamente 20/i);
  });

  test('lista as aulas da tentativa anterior, numeradas', () => {
    expect(user).toMatch(/Divisão que você devolveu:/);
    expect(user).toMatch(/^1\. Aula 1 \[Módulo 1\]$/m);
    expect(user).toMatch(/^22\. Aula 22 \[Módulo 2\]$/m);
  });

  test('a lista traz o módulo de cada aula — é ele que delimita a fusão', () => {
    expect(user).toMatch(/\[Módulo 1\]/);
    expect(user).toMatch(/\[Módulo 2\]/);
  });

  test('a lista vem antes da instrução, que se refere a ela', () => {
    expect(user.indexOf('Divisão que você devolveu:')).toBeLessThan(user.indexOf('FUNDA'));
  });

  test('lista ausente não quebra o prompt', () => {
    const semLista = prompt(22, undefined);
    expect(semLista).toContain('(lista indisponível)');
    expect(semLista).toMatch(/FUNDA exatamente 2 par/);
  });

  test('a correção aparece antes do pedido principal', () => {
    expect(user.indexOf('sua resposta anterior')).toBeLessThan(user.indexOf('Com base EXCLUSIVAMENTE'));
  });
});

describe('sobrando aulas, manda fundir', () => {
  const user = prompt(22, aulasDe(22));

  test('nomeia quantos pares, e não só "consolide"', () => {
    expect(user).toMatch(/Sobram 2 aula\(s\)/);
    expect(user).toMatch(/FUNDA exatamente 2 par\(es\)/);
  });

  test('restringe a fusão a aulas adjacentes do mesmo módulo', () => {
    expect(user).toMatch(/ADJACENTES e do MESMO módulo/);
  });

  test('manda preservar as demais aulas', () => {
    expect(user).toMatch(/Mantenha todas as demais aulas exatamente como estão/);
  });

  test('NÃO manda desdobrar', () => {
    expect(user).not.toMatch(/DESDOBRE/);
  });

  test('uma aula a mais pede um par só', () => {
    expect(prompt(21, aulasDe(21))).toMatch(/FUNDA exatamente 1 par\(es\)/);
  });
});

describe('faltando aulas, manda desdobrar — o caso que a versão anterior errava', () => {
  const user = prompt(18, aulasDe(18));

  test('nomeia quantas aulas desdobrar', () => {
    expect(user).toMatch(/Faltam 2 aula\(s\)/);
    expect(user).toMatch(/DESDOBRE exatamente 2 aula\(s\)/);
  });

  test('NÃO manda fundir nem consolidar', () => {
    expect(user).not.toMatch(/FUNDA/);
    expect(user).not.toMatch(/CONSOLIDE/i);
  });

  test('manda preservar as demais aulas', () => {
    expect(user).toMatch(/Mantenha todas as demais aulas exatamente como estão/);
  });
});

describe('proibição de cortar conteúdo, nas duas direções', () => {
  test.each([
    ['sobrando', 22],
    ['faltando', 18]
  ])('%s, o prompt proíbe remover ou reduzir conteúdo', (_rotulo, correcao) => {
    const user = prompt(correcao, aulasDe(correcao));
    expect(user).toMatch(/NÃO remova nem reduza conteúdo/i);
    expect(user).toMatch(/continua obrigatoriamente coberto/i);
    expect(user).toMatch(/exatamente 20 aulas/);
  });

  test('some a frase condicional sobre fragmentação, que contradizia a ordem', () => {
    expect(prompt(22, aulasDe(22))).not.toMatch(/excesso é de fragmentação/i);
  });
});

describe('modelo da divisão', () => {
  test('usa o papel próprio, não o econômico das demais etapas de texto', () => {
    expect(skills.planLessonsSkill(dados).model).toBe('gpt-4o');
  });

  test('respeita OPENAI_DIVISAO_MODEL', () => {
    const antes = process.env.OPENAI_DIVISAO_MODEL;
    process.env.OPENAI_DIVISAO_MODEL = 'gpt-4.1';
    try {
      expect(skills.planLessonsSkill(dados).model).toBe('gpt-4.1');
    } finally {
      if (antes === undefined) delete process.env.OPENAI_DIVISAO_MODEL;
      else process.env.OPENAI_DIVISAO_MODEL = antes;
    }
  });
});
