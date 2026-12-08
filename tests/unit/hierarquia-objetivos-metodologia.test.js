'use strict';

// A hierarquia declarada nos prompts (change objetivos-governam-o-conteudo):
// metodologia, nível e modalidade governam a FORMA do ensino; o ASSUNTO vem dos
// objetivos do curso e dos temas aprovados na curadoria.
//
// O defeito que estes testes travam: `pedagCtxBlock` entregava o texto da
// metodologia sem nenhuma frase dizendo o que fazer com ele, e `NIVEL_PESO_ALTO`
// declarava a metodologia "subordinado apenas à Metodologia Pedagógica" sem
// nomear a dimensão. Com isso o modelo tratava a metodologia como pauta de
// conteúdo — era por isso que a curadoria devolvia temas de didática no lugar
// dos temas do curso.

const skills = require('../../skills');

const CABECALHO_METODOLOGIA = '## Metodologia Pedagógica Adotada';
const CABECALHO_ENQUADRAMENTO = '## Como usar o contexto pedagógico';

// Configuração genérica: as skills desestruturam o que precisam, então um objeto
// largo serve para quase todas. As que exigem formato específico são ignoradas.
const CTX = {
  nome: 'Curso X', publico: 'Público X', carga: 40, duracao: 90, nivel: 'Básico',
  objetivos: 'Objetivo A. Objetivo B', ementa: 'Ementa X', metodologia: 'Sala de aula invertida',
  bnccContext: null, modalidade: 'presencial', proporcaoTeoricoPratico: '50/50',
  preRequisitos: 'nenhum', topicos: '', pesquisa: '', pesquisaBloco: '', ajustes: '',
  numAulas: 8, index: 0, i: 0, aulaIndex: 0, indice: 0, total: 8, metaPalavras: 2700,
  palavrasAtuais: 1500, exemplos: 1, exemplosDaAula: 1, exemplosPresentes: 0,
  planoEnsino: 'Plano X', planoAula: 'Plano de aula X', conteudo: 'Conteúdo X',
  texto: 'Texto X', secao: { titulo: 'S', meta: 500, exemplos: 1 }, ano: 2026,
  aula: { titulo: 'Aula 1', objetivos: 'Obj', modulo: 'M1' }, aulas: [],
  temas_selecionados: [], consulta: { titulo: 'T', foco: 'F' }, tema: 'Tema',
  conteudo_pesquisa: 'Texto da pesquisa', pesquisa_id: 'c1', eixo: 'conteudo',
  objetivosDaAula: 'Obj', notas: '', melhorias: '', score: 8, observacoes: ''
};

function montar(nome) {
  try {
    const s = skills[nome](CTX);
    if (!s || typeof s.user !== 'string') return null;
    return s;
  } catch {
    return null; // skill com formato de entrada próprio; coberta nos testes dela
  }
}

const nomesDeSkill = Object.keys(skills).filter(k => /Skill$/.test(k) && typeof skills[k] === 'function');

describe('hierarquia objetivos × metodologia nos prompts', () => {
  test('pedagCtxBlock entrega o enquadramento junto com a metodologia', () => {
    const bloco = skills.pedagCtxBlock('Aprendizagem baseada em problemas', null);
    expect(bloco).toContain(CABECALHO_METODOLOGIA);
    expect(bloco).toContain(CABECALHO_ENQUADRAMENTO);
    expect(bloco).toContain('governa a FORMA do ensino');
    expect(bloco).toContain('objetivos do curso e dos temas aprovados');
  });

  test('só contexto BNCC também recebe o enquadramento', () => {
    const bloco = skills.pedagCtxBlock(null, '## Alinhamento BNCC\nX');
    expect(bloco).toContain('## Alinhamento BNCC');
    expect(bloco).toContain(CABECALHO_ENQUADRAMENTO);
  });

  test('sem metodologia e sem BNCC nada é emitido — não há o que enquadrar', () => {
    expect(skills.pedagCtxBlock(null, null)).toBe('');
    expect(skills.pedagCtxBlock('', '')).toBe('');
    expect(skills.pedagCtxBlock(undefined, undefined)).toBe('');
  });

  test('toda skill que injeta a metodologia injeta também o enquadramento', () => {
    const comMetodologia = [];
    const semEnquadramento = [];
    for (const nome of nomesDeSkill) {
      const s = montar(nome);
      if (!s) continue;
      const prompt = `${s.system || ''}\n${s.user}`;
      if (!prompt.includes(CABECALHO_METODOLOGIA)) continue;
      comMetodologia.push(nome);
      if (!prompt.includes(CABECALHO_ENQUADRAMENTO)) semEnquadramento.push(nome);
    }
    expect(semEnquadramento).toEqual([]);
    // Guarda contra o caso em que a injeção simplesmente desaparece e o teste
    // acima passa por vacuidade.
    expect(comMetodologia.length).toBeGreaterThanOrEqual(10);
  });

  test('o system das skills geradoras limita a precedência da metodologia à forma', () => {
    const comPesoAlto = [];
    const problemas = [];
    for (const nome of nomesDeSkill) {
      const s = montar(nome);
      if (!s || !String(s.system || '').includes('PESO ALTO')) continue;
      comPesoAlto.push(nome);
      if (!s.system.includes('governa a FORMA')) problemas.push(`${nome}: sem a dimensão`);
      if (!s.system.includes('vem dos objetivos do curso')) problemas.push(`${nome}: sem a origem do assunto`);
      // A redação antiga declarava a metodologia autoridade sobre tudo.
      if (/subordinado\s+apenas à Metodologia/.test(s.system)) problemas.push(`${nome}: precedência irrestrita`);
    }
    expect(problemas).toEqual([]);
    expect(comPesoAlto.length).toBeGreaterThanOrEqual(5);
  });

  test('plano de ensino: a ementa não exclui tema aprovado', () => {
    const s = skills.planoEnsinoSkill({
      ...CTX,
      temas_selecionados: [{ tema: 'Tema aprovado', sinonimos: [], nivel: 'Básico' }]
    });
    expect(s.user).toContain('expressão formal dos objetivos do curso');
    expect(s.user).toContain('nunca é motivo para excluir um deles');
    expect(s.user).not.toContain('temas que fujam da ementa');
  });
});
