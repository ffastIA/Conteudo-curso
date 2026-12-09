'use strict';

/**
 * @module tests/unit/divisao-em-aulas
 * @description O prompt que corrige a divisão do curso manda CONSOLIDAR, não cortar.
 *
 * O caminho natural de um modelo para reduzir a contagem de aulas é descartar
 * conteúdo — e tema aprovado na curadoria não pode sair daqui: cada um é
 * obrigado a aparecer em algum módulo do plano de ensino. Quem decide cortar
 * escopo é o usuário, na Etapa 2.5. Sem esta instrução explícita, a retentativa
 * acertaria o número entregando um curso menor, e ninguém veria.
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

describe('bloco de correção de planLessonsSkill', () => {
  test('sem correção, o prompt não fala de tentativa anterior', () => {
    const { user } = skills.planLessonsSkill(dados);
    expect(user).not.toMatch(/sua resposta anterior/i);
    expect(user).toContain('exatamente 20 aulas');
  });

  test('com correção, diz quantas vieram e quantas são exigidas', () => {
    const { user } = skills.planLessonsSkill({ ...dados, correcao: 22 });
    expect(user).toMatch(/sua resposta anterior continha 22 aula\(s\)/i);
    expect(user).toMatch(/exigido é exatamente 20/i);
  });

  test('manda consolidar — fundir tópicos para caber', () => {
    const { user } = skills.planLessonsSkill({ ...dados, correcao: 22 });
    expect(user).toMatch(/CONSOLIDE/);
    expect(user).toMatch(/funda tópicos/i);
  });

  test('proíbe remover ou reduzir conteúdo', () => {
    const { user } = skills.planLessonsSkill({ ...dados, correcao: 22 });
    expect(user).toMatch(/NÃO remova nem reduza conteúdo/i);
    expect(user).toMatch(/continua obrigatoriamente coberto/i);
  });

  // Sem nomear a causa, "reduza de 22 para 20" soa como pedido de corte.
  test('nomeia o excesso como fragmentação, não como conteúdo a mais', () => {
    const { user } = skills.planLessonsSkill({ ...dados, correcao: 22 });
    expect(user).toMatch(/excesso é de fragmentação/i);
  });

  test('a correção aparece antes do pedido principal, para o modelo lê-la primeiro', () => {
    const { user } = skills.planLessonsSkill({ ...dados, correcao: 22 });
    expect(user.indexOf('IMPORTANTE')).toBeLessThan(user.indexOf('divida o curso em'));
  });
});
