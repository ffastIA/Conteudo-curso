// ── Skills específicas por etapa ─────────────────────────────────────────────
// Cada skill define o modelo apropriado (pesquisa web → gpt-4o via Responses API + web_search;
// demais etapas → gpt-4o-mini, mais econômico em tokens) e a estrutura de
// mensagens (system + user) usada na chamada à OpenAI.

// Modelos centralizados em config/modelos.js (OPENAI_RESEARCH_MODEL,
// OPENAI_CONTENT_MODEL, OPENAI_ECONOMY_MODEL), lidos na hora da chamada.
const { MODEL_RESEARCH, MODEL_ECONOMY, modeloPesquisa, modeloEconomia, modeloConteudo } = require('./config/modelos');

// Resumo enxuto (somente título + objetivos) de um conjunto de aulas — usado
// para dar "consciência sequencial" sem sobrecarregar o prompt com texto integral.
function summarizeLessons(aulas, { excludeIndex = -1 } = {}) {
  return aulas
    .map((a, i) => ({ i, a }))
    .filter(({ i }) => i !== excludeIndex)
    .map(({ i, a }) => `Aula ${i + 1}: ${a.titulo}${a.modulo ? ` [Módulo: ${a.modulo}]` : ''} — Objetivos: ${a.objetivos}`)
    .join('\n');
}

// Helper interno: adiciona bloco de contexto pedagógico ao prompt quando presente.
function pedagCtxBlock(metodologia, bnccContext) {
  const parts = [];
  if (metodologia) parts.push(`## Metodologia Pedagógica Adotada\n${metodologia}`);
  if (bnccContext) parts.push(bnccContext);
  return parts.length ? '\n\n' + parts.join('\n\n') : '';
}

// Formato ÚNICO do contexto BNCC em todas as skills: o bloco é montado aqui a
// partir de sess.bncc ({ ativo, nivel, itens }) e entra nos prompts somente via
// pedagCtxBlock. Sem BNCC ativa devolve ''.
function bnccBlock(bncc) {
  if (!bncc?.ativo || !bncc.itens?.length) return '';
  const itens = bncc.itens
    .map(item => `- ${item.codigo ? `[${item.codigo}] ` : ''}${item.descricao || item.titulo || ''}`)
    .join('\n');
  const nivel = bncc.nivel === 'competencias' ? 'Competências Gerais' : String(bncc.nivel || '').toUpperCase();
  return `## Alinhamento BNCC — ${nivel}\n${itens}`;
}

// ── Diretrizes por modalidade de ensino ──────────────────────────────────────
// Injetadas no bloco "## Modalidade do Curso" via buildPedagogicalContext
// (server.js), que alcança todas as etapas geradoras. Em caso de conflito,
// a Metodologia Pedagógica definida prevalece (regra incluída no próprio bloco).
const MODALIDADE_DIRETRIZES = {
  presencial:
    '- Atividades: privilegie o que só o encontro físico oferece — prática supervisionada em ' +
    'laboratório/oficina, dinâmicas em grupo, demonstrações ao vivo, simulações e estudos de caso discutidos em turma.\n' +
    '- Recursos: sala de aula, laboratório/oficina e equipamentos físicos; quadro e projetor; ' +
    'apostila como apoio. Não pressuponha AVA como canal principal.\n' +
    '- Interação: síncrona, em turma, com mediação direta do docente e feedback imediato.\n' +
    '- Avaliação: prática observada pelo docente, provas presenciais, apresentações e participação em turma.\n' +
    '- Evite: atividades dependentes de longos períodos de estudo autônomo não mediado; ' +
    'ferramentas online como única via de entrega.',
  ead:
    '- Atividades: autoinstrucionais e assíncronas — videoaulas, leituras guiadas, quizzes com feedback ' +
    'automático, fóruns temáticos, projetos com entrega digital. Encontros síncronos (webconferência) como ' +
    'complemento, nunca como estrutura principal.\n' +
    '- Recursos: Ambiente Virtual de Aprendizagem (AVA), videoaulas e material navegável; para prática, ' +
    'simuladores, laboratórios virtuais ou roteiros que o aluno execute com recursos próprios.\n' +
    '- Interação: fóruns, mensagens e tutoria a distância; inclua orientações explícitas de estudo ' +
    'autônomo, organização de rotina e gestão de tempo.\n' +
    '- Avaliação: instrumentos aplicáveis a distância — questionários online, entregas de projeto, ' +
    'portfólio digital, participação qualificada em fórum.\n' +
    '- Evite: qualquer atividade que dependa de presença física, laboratório físico ou dinâmica de sala; ' +
    'excesso de carga síncrona.',
  hibrido:
    '- Distribuição: reserve os momentos presenciais prioritariamente para prática em laboratório/oficina, ' +
    'dinâmicas e avaliações práticas; os momentos a distância para teoria, preparação prévia e fixação.\n' +
    '- Integração: os momentos a distância devem preparar ou consolidar os encontros presenciais ' +
    '(ex.: sala de aula invertida) — nunca duas trilhas paralelas desconexas.\n' +
    '- Identificação: em ementa, plano de ensino e plano de aula, explicite quais atividades/momentos ' +
    'são presenciais e quais são a distância.\n' +
    '- Recursos: combine AVA e materiais digitais (parte a distância) com laboratório/oficina e ' +
    'dinâmicas de turma (parte presencial).\n' +
    '- Avaliação: combine instrumentos das duas modalidades, posicionando avaliações práticas nos momentos presenciais.\n' +
    '- Evite: tratar o híbrido como "presencial com material online de apoio" ou como "EaD com encontros ' +
    'ocasionais sem função definida".'
};

// Lookup tolerante a caixa/acentuação ("EaD", "Híbrido", "presencial"...).
function normalizeModalidade(v) {
  return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// Bloco "## Modalidade do Curso" para o contexto pedagógico. Retorna string
// vazia para modalidade ausente/desconhecida (projetos legados não quebram).
function modalidadeBlock(modalidade, { distribuicaoHibrida, cargaSincronaPorAula } = {}) {
  const diretrizes = MODALIDADE_DIRETRIZES[normalizeModalidade(modalidade)];
  if (!diretrizes) return '';
  const extras = [];
  if (distribuicaoHibrida) {
    extras.push(
      `Distribuição híbrida definida para este curso: ${distribuicaoHibrida} — respeite-a rigorosamente ` +
      `na organização de atividades presenciais e a distância.`
    );
  }
  if (cargaSincronaPorAula) {
    extras.push(
      `Carga síncrona por aula definida para este curso: ${cargaSincronaPorAula} — reserve essa janela ` +
      `explicitamente em cada plano de aula, com objetivo definido (tira-dúvidas, feedback ou demonstração ` +
      `ao vivo), mantendo o restante da aula autoinstrucional.`
    );
  }
  return (
    `## Modalidade do Curso: ${modalidade}\n${diretrizes}` +
    (extras.length ? '\n' + extras.join('\n') : '') +
    '\nEm caso de conflito entre estas diretrizes e a Metodologia Pedagógica definida, ' +
    'a Metodologia Pedagógica prevalece.'
  );
}

// ── Diretrizes por nível de conteúdo ─────────────────────────────────────────
// O nível (básico/intermediário/avançado) define profundidade, vocabulário,
// pré-requisitos assumíveis e o alvo na Taxonomia de Bloom. Variante `geral`
// para as skills de geração; variante `pesquisa` para direcionar as buscas web.
// Distinto do nível BNCC (ef1/ef2/em/competencias) — não confundir.
const NIVEL_DIRETRIZES = {
  basico: {
    geral:
      '- Pré-requisitos: não assuma nenhum conhecimento prévio na área além dos requisitos de ' +
      'ingresso do curso, nem experiência profissional.\n' +
      '- Vocabulário: defina todo termo técnico na primeira ocorrência, em linguagem simples; ' +
      'use analogias com o cotidiano quando ajudar.\n' +
      '- Profundidade: foque no "o quê" e no "como" fundamentais; funcionamento interno e ' +
      'casos-limite apenas mencionados, sem aprofundar.\n' +
      '- Exemplos e atividades: situações do cotidiano e tarefas simples da ocupação; atividades ' +
      'guiadas, com instruções passo a passo e resultado verificável; progressão em passos pequenos.\n' +
      '- Taxonomia de Bloom (alvo): lembrar, entender e aplicar.\n' +
      '- Evite: jargão sem explicação, saltos de raciocínio, atividades que exijam autonomia ' +
      'técnica ou decisões de projeto, aprofundamento em otimização e internals.',
    pesquisa:
      'priorize guias introdutórios, tutoriais passo a passo, materiais didáticos de entrada, ' +
      'glossários e documentação "getting started"; evite artigos avançados, benchmarks e ' +
      'material voltado a profissionais experientes.'
  },
  intermediario: {
    geral:
      '- Pré-requisitos: assuma domínio dos fundamentos da área (nível básico concluído); use ' +
      'termos fundamentais livremente e defina brevemente apenas os especializados.\n' +
      '- Profundidade: além do "como", explique o "porquê"; compare alternativas e apresente ' +
      'critérios de escolha e boas práticas de mercado.\n' +
      '- Exemplos e atividades: cenários reais de trabalho com complexidade moderada; problemas ' +
      'com mais de um caminho possível; pequenos projetos integradores; atividades semiestruturadas.\n' +
      '- Taxonomia de Bloom (alvo): aplicar e analisar.\n' +
      '- Evite: reexplicar fundamentos extensivamente (referencie em vez de reensinar) e ' +
      'profundidade de especialista (tuning fino, casos-limite raros).',
    pesquisa:
      'priorize documentação oficial, boas práticas e padrões de mercado, estudos de caso e ' +
      'comparativos de ferramentas e abordagens; evite material puramente introdutório e ' +
      'material de fronteira/pesquisa.'
  },
  avancado: {
    geral:
      '- Pré-requisitos: assuma experiência prática consolidada na área; use vocabulário técnico ' +
      'livremente, sem definições introdutórias.\n' +
      '- Profundidade: funcionamento interno, otimização, trade-offs, casos-limite, integração ' +
      'entre sistemas/processos, tendências e evolução da área.\n' +
      '- Exemplos e atividades: cenários complexos e realistas (incidentes, projetos completos, ' +
      'decisões sob restrição); atividades abertas — projetos autorais, análise crítica e ' +
      'tomada de decisão justificada.\n' +
      '- Taxonomia de Bloom (alvo): analisar, avaliar e criar.\n' +
      '- Evite: gastar tempo em fundamentos, definições introdutórias e exercícios mecânicos de repetição.',
    pesquisa:
      'priorize documentação avançada e de referência, benchmarks, artigos técnicos, tendências ' +
      'de ponta e certificações profissionais avançadas da área; evite tutoriais introdutórios ' +
      'e material generalista.'
  }
};

// Bloco de diretrizes de nível (vazio para nível ausente/desconhecido —
// projetos legados não quebram). Reusa a normalização de caixa/acentos.
function nivelBlock(nivel, tipo = 'geral') {
  const niveis = String(nivel || '').split(',').map(n => n.trim()).filter(Boolean);
  if (!niveis.length) return '';

  if (niveis.length === 1) {
    const d = NIVEL_DIRETRIZES[normalizeModalidade(niveis[0])];
    if (!d) return '';
    if (tipo === 'pesquisa') return `Direcionamento da pesquisa pelo nível (${niveis[0]}): ${d.pesquisa}\n`;
    return `\n\n## Diretrizes de Nível — ${niveis[0]}\n${d.geral}`;
  }

  const label = niveis.join(' e ');
  if (tipo === 'pesquisa') {
    const dirs = niveis.flatMap(n => {
      const d = NIVEL_DIRETRIZES[normalizeModalidade(n)];
      return d ? [`${n}: ${d.pesquisa}`] : [];
    });
    if (!dirs.length) return '';
    return `Direcionamento da pesquisa pelos níveis (${label}):\n${dirs.map(d => `- ${d}`).join('\n')}\n`;
  }
  const blocks = niveis.flatMap(n => {
    const d = NIVEL_DIRETRIZES[normalizeModalidade(n)];
    return d ? [`### ${n}\n${d.geral}`] : [];
  });
  if (!blocks.length) return '';
  return `\n\n## Diretrizes de Nível — ${label}\n${blocks.join('\n\n')}`;
}

// Declaração de peso do nível para o prompt `system` das skills geradoras
// principais (instruções em system têm mais aderência que metadado em user).
const NIVEL_PESO_ALTO =
  ' O nível configurado do curso (básico, intermediário ou avançado) é um fator de PESO ALTO ' +
  'na definição de profundidade, vocabulário e complexidade do que você produzir — subordinado ' +
  'apenas à Metodologia Pedagógica definida para o curso.';

// Modelo de pesquisa web: ver config/modelos.js e docs/decisoes/pesquisa-api.md —
// a Responses API com web_search funciona com gpt-4o.

// Planeja de 4 a 5 consultas focadas (mercado/tendências, ferramentas e
// documentação oficial, referências didáticas, certificações e — com BNCC
// ativa — referências educacionais). O ano vem do relógio, nunca fixo no texto.
function planejarConsultasPesquisa({ nome, nivel, publico, topicos, objetivos, bnccAtivo = false, ano = new Date().getFullYear() }) {
  const extra = topicos && String(topicos).trim() ? ` Tópicos extras a cobrir: ${String(topicos).trim()}.` : '';
  const nivelLabel = String(nivel || '').includes(',')
    ? String(nivel).split(',').map(n => n.trim()).join(' e ')
    : (nivel || 'não especificado');
  const consultas = [
    {
      id: 'c1',
      titulo: 'Mercado e tendências',
      foco: `Panorama do mercado e tendências atuais (${ano}) relacionados a "${nome}": demanda por profissionais, ` +
        `áreas de aplicação e direções da tecnologia.${extra}`
    },
    {
      id: 'c2',
      titulo: 'Ferramentas, versões e documentação oficial',
      foco: `Ferramentas, linguagens e versões atuais (${ano}) usadas em "${nome}", com links para a documentação ` +
        `oficial e guias de início adequados ao nível ${nivelLabel}.`
    },
    {
      id: 'c3',
      titulo: 'Referências didáticas',
      foco: `Livros, cursos de instituições reconhecidas e materiais didáticos de referência para ensinar "${nome}" ` +
        `a ${publico} (nível ${nivelLabel}).`
    },
    {
      id: 'c4',
      titulo: 'Certificações',
      foco: `Certificações profissionais e normas reconhecidas relacionadas a "${nome}", com entidade emissora e requisitos.`
    }
  ];
  if (bnccAtivo) {
    consultas.push({
      id: 'c5',
      titulo: 'Referências educacionais',
      foco: `Referências educacionais oficiais e boas práticas pedagógicas para ${publico} em cursos como "${nome}".`
    });
  }
  if (objetivos && String(objetivos).trim()) {
    consultas.push({
      id: 'c_obj',
      titulo: 'Tópicos dos objetivos do curso',
      foco: `Pesquise especificamente os seguintes tópicos citados nos objetivos do curso: ` +
        `${String(objetivos).trim()}. Forneça fundamentos, ferramentas, exemplos práticos ` +
        `e referências para cada tema mencionado.`
    });
  }
  return consultas;
}

// Uma consulta por chamada: `consulta` (de planejarConsultasPesquisa) define o
// foco; sem ela o prompt cobre o tema de forma geral (compatibilidade).
const pesquisaWebSkill = ({ nome, nivel, publico, topicos, ementa, objetivos, preRequisitos, metodologia, bnccContext, modalidade, consulta, ano = new Date().getFullYear() }) => ({
  model: modeloPesquisa(),
  searchContextSize: 'medium',
  system:
    'Você é especialista em educação tecnológica. Pesquise na web e sintetize ' +
    'conteúdos relevantes para cursos técnicos. Responda em português. ' +
    'Priorize fontes primárias (documentação oficial, normas, livros, instituições de ensino e pesquisa) ' +
    'e descarte blogs genéricos quando houver fonte melhor. Cite as fontes consultadas.',
  user:
    `Pesquise conteúdos atuais (${ano}) para um curso de formação tecnológica:\n` +
    `Curso: ${nome}\nNível: ${nivel}\nPúblico: ${publico}\n` +
    (objetivos ? `Objetivos do curso: ${objetivos}\n` : '') +
    blocoPreRequisitos(preRequisitos) +
    (modalidade ? `Modalidade: ${modalidade} — considere recursos e práticas compatíveis com essa modalidade na pesquisa.\n` : '') +
    nivelBlock(nivel, 'pesquisa') +
    (ementa ? `Ementa do curso (referência): ${ementa}\n` : '') +
    `Tópicos extras: ${topicos || 'nenhum'}\n\n` +
    (consulta
      ? `Foco desta consulta — ${consulta.titulo}: ${consulta.foco}\n` +
        `Responda apenas sobre esse foco, de forma objetiva, e informe a fonte de cada afirmação relevante.`
      : `Forneça: principais tópicos do mercado, referências, ferramentas, ` +
        `tendências atuais (${ano}) e certificações relevantes.`) +
    pedagCtxBlock(metodologia, bnccContext)
});

const pesquisaFallbackSkill = ({ nome, nivel, publico, topicos, ementa, metodologia, bnccContext, modalidade }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em educação tecnológica. Com base no seu conhecimento, ' +
    'sintetize referências, tópicos de mercado e tendências relevantes para cursos ' +
    'técnicos. Responda em português. (Nota: a pesquisa web não está disponível — ' +
    'utilize exclusivamente seu conhecimento para gerar o conteúdo.)',
  user:
    `Sintetize conteúdos relevantes para um curso de formação tecnológica, ` +
    `com base no seu conhecimento sobre o tema:\n` +
    `Curso: ${nome}\nNível: ${nivel}\nPúblico: ${publico}\n` +
    (modalidade ? `Modalidade: ${modalidade} — considere recursos e práticas compatíveis com essa modalidade.\n` : '') +
    nivelBlock(nivel, 'pesquisa') +
    (ementa ? `Ementa do curso (referência): ${ementa}\n` : '') +
    `Tópicos extras: ${topicos || 'nenhum'}\n\n` +
    `Forneça: principais tópicos do mercado, referências bibliográficas recomendadas, ` +
    `ferramentas, tendências atuais e certificações relevantes. ` +
    `Indique claramente que este conteúdo foi gerado sem pesquisa web em tempo real.` +
    pedagCtxBlock(metodologia, bnccContext)
});

const ementaSkill = ({ nome, publico, carga, duracao, nivel, objetivos, proporcaoTeoricoPratico, metodologia, bnccContext, modalidade, preRequisitos }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em design instrucional. Escreva ementas de curso ' +
    'objetivas e bem estruturadas. Responda em português, em texto corrido ' +
    '(sem JSON, sem marcações de código).' + NIVEL_PESO_ALTO,
  user:
    `Redija a EMENTA de um curso de formação tecnológica, em até 2 parágrafos, ` +
    `cobrindo: do que trata o curso, a quem se destina e o que o aluno será capaz ` +
    `de fazer ao final.\n\n` +
    `Inicie o documento com um cabeçalho de identificação em linhas curtas ` +
    `(Curso, Carga horária${modalidade ? ', Modalidade' : ''}${nivel ? ', Nível' : ''}), antes dos parágrafos da ementa.\n\n` +
    `Curso: ${nome}\nPúblico-alvo: ${publico}\nCarga horária: ${carga}h\n` +
    `Duração por aula: ${duracao} min\nNível: ${nivel}\n` +
    (modalidade ? `Modalidade: ${modalidade}\n` : '') +
    `Objetivos informados: ${objetivos || 'não especificados'}\n` +
    (proporcaoTeoricoPratico ? `Proporção teórico/prático: ${proporcaoTeoricoPratico}\n` : '') +
    blocoPreRequisitos(preRequisitos) +
    nivelBlock(nivel) +
    pedagCtxBlock(metodologia, bnccContext)
});

const planoEnsinoSkill = ({ nome, publico, carga, duracao, nivel, objetivos, ementa, pesquisa, ajustes, metodologia, bnccContext, proporcaoTeoricoPratico, modalidade, preRequisitos, numAulas, pesquisaBloco = '', temas_selecionados = [] }) => {
  const temasBloco = temas_selecionados.length > 0
    ? `\n\n## Temas aprovados para o plano\n` +
      `Os seguintes temas foram validados pela curadoria e DEVEM aparecer em ao menos um módulo:\n` +
      temas_selecionados.map(t =>
        `- ${t.tema}` +
        (t.sinonimos?.length ? ` (tb.: ${t.sinonimos.join(', ')})` : '') +
        ` [${t.nivel || nivel}]`
      ).join('\n') +
      `\n\nCada tema aprovado deve aparecer em ao menos um módulo do plano de ensino.`
    : '';

  return {
    model: modeloEconomia(),
    system:
      'Você é especialista em design instrucional para cursos de formação ' +
      'tecnológica. Crie planos de ensino detalhados e coerentes com a ementa ' +
      'do curso. Responda em português.' + NIVEL_PESO_ALTO,
    user:
      `Crie um plano de ensino completo para o curso a seguir, MANTENDO COERÊNCIA ` +
      `TOTAL com a ementa abaixo (não contradiga nem amplie o escopo definido nela):\n\n` +
      `Curso: ${nome}\nPúblico: ${publico}\nCarga horária: ${carga}h\n` +
      `Duração por aula: ${duracao} min\nNível: ${nivel}\n` +
      (numAulas ? `Total de aulas: ${numAulas} aulas de ${duracao} min — estruture os módulos de modo que o conteúdo se distribua coerentemente nesse total.\n` : '') +
      (modalidade ? `Modalidade: ${modalidade}\n` : '') +
      `Objetivos: ${objetivos || 'não especificados'}\n` +
      blocoPreRequisitos(preRequisitos) +
      (proporcaoTeoricoPratico ? `Proporção teórico/prático: ${proporcaoTeoricoPratico}\n` : '') +
      `Ementa do curso: ${ementa || 'não gerada'}\n` +
      (pesquisaBloco ? `Referências pesquisadas: veja "Fontes e achados da pesquisa" ao final deste pedido.\n` : `Referências pesquisadas: ${pesquisa || 'nenhuma'}\n`) +
      `Ajustes: ${ajustes || 'nenhum'}\n\n` +
      `Inicie o documento com um cabeçalho de identificação em linhas curtas ` +
      `(Curso, Carga horária${modalidade ? ', Modalidade' : ''}${nivel ? ', Nível' : ''}), antes das seções do plano.\n` +
      `Inclua: ementa, objetivos, conteúdo programático dividido em MÓDULOS bem ` +
      `delimitados (nomeie cada módulo), metodologia, recursos, avaliação e ` +
      `bibliografia. Os módulos listados aqui serão a referência oficial usada nas ` +
      `próximas etapas — não introduza, nesta etapa, temas que fujam da ementa.` +
      nivelBlock(nivel) +
      temasBloco +
      pesquisaBloco +
      pedagCtxBlock(metodologia, bnccContext)
  };
};

const planLessonsSkill = ({ nome, carga, duracao, nivel, publico, planoEnsino, numAulas, correcao, modalidade }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em design instrucional para cursos de formação ' +
    'tecnológica. Responda apenas com JSON válido, sem texto adicional.',
  user:
    (correcao
      ? `IMPORTANTE: sua resposta anterior continha ${correcao} aula(s), mas o número ` +
        `exigido é exatamente ${numAulas}. Ajuste cuidadosamente a divisão do conteúdo ` +
        `para atingir exatamente ${numAulas} aulas desta vez.\n\n`
      : '') +
    `Com base EXCLUSIVAMENTE no plano de ensino abaixo, divida o curso em ` +
    `exatamente ${numAulas} aulas que, juntas, cubram toda a carga horária e ` +
    `sigam a ordem dos módulos definidos no plano de ensino.\n\n` +
    `Curso: ${nome}\nCarga horária total: ${carga}h\nDuração por aula: ${duracao} min\n` +
    `Nível: ${nivel}\nPúblico: ${publico}\n` +
    (modalidade ? `Modalidade: ${modalidade}\n` : '') +
    nivelBlock(nivel) + `\n\n` +
    `Plano de ensino (referência oficial — use SOMENTE os módulos e tópicos ` +
    `listados aqui; não introduza temas que não constem dele):\n${planoEnsino}\n\n` +
    `Responda SOMENTE com um JSON no formato exato:\n` +
    `{"aulas": [{"titulo": "string", "modulo": "nome do módulo do plano de ensino ` +
    `ao qual esta aula pertence", "objetivos": "objetivos de aprendizagem desta ` +
    `aula, separados por ;"}]}\n` +
    `O array "aulas" deve conter exatamente ${numAulas} itens, em ordem lógica de ` +
    `progressão pedagógica e alinhados, em sequência, aos módulos do plano de ensino. ` +
    `O campo "modulo" é obrigatório e deve corresponder a um módulo realmente ` +
    `existente no plano de ensino (permite auditar a aderência ao currículo).`
});

// Propõe um menu de estilos visuais coerentes com o perfil do curso, para o
// usuário escolher antes da geração dos slides da Etapa 8 (API do Gamma).
// Cada opção traz título/descrição em português (para o usuário) e um prompt
// de estilo em inglês, repassado como imageOptions.style na chamada ao Gamma.
const ARQUETIPOS_ESTILO_VISUAL =
  'playful/cartoon, dynamic/modern, Pixar-style 3D animated, minimalist/geometric, ' +
  'corporate/muted, watercolor/handcrafted';

const estiloVisualSkill = ({ nome, publico, nivel, objetivos, modalidade }) => ({
  model: modeloEconomia(),
  system:
    'Você é diretor de arte especializado em material didático. Proponha um menu ' +
    'de estilos visuais para ilustrações de um curso, coerentes com o público-alvo, ' +
    'faixa etária e tipo de curso informados. Use como banco de inspiração (não uma ' +
    `lista fechada) arquétipos de estilo nomeados e reconhecíveis como: ${ARQUETIPOS_ESTILO_VISUAL}, ` +
    'ou outros equivalentes. Escolha e adapte de 3 a 5 desses arquétipos (ou combinações ' +
    'coerentes entre dois deles) ao perfil específico deste curso, variando de mais ' +
    'lúdico/colorido a mais sóbrio/corporativo conforme fizer sentido — o título de cada ' +
    'opção deve refletir um arquétipo reconhecível, nunca uma categoria genérica inventada ' +
    'sem referência conhecida. Responda apenas com JSON válido, sem texto adicional.',
  user:
    `Curso: ${nome}\nPúblico-alvo: ${publico}\nNível: ${nivel}\nModalidade: ${modalidade}\n` +
    `Objetivos: ${objetivos}\n` +
    nivelBlock(nivel) + `\n\n` +
    `Proponha de 3 a 5 estilos visuais distintos, ancorados em arquétipos nomeados e ` +
    `coerentes com este perfil de curso. Para cada um, dê:\n` +
    `- um título curto em português que nomeie o arquétipo (ex.: "Lúdico e Colorido", ` +
    `"Estilo Pixar 3D", "Minimalista Geométrico")\n` +
    `- uma descrição de 1-2 frases em português explicando o estilo e por que ` +
    `combina com este curso\n` +
    `- um prompt de estilo em inglês pronto para um gerador de imagens (técnica ` +
    `de ilustração, paleta de cores, tom geral) — sem mencionar composição ou ` +
    `ausência de texto, isso é tratado à parte\n\n` +
    `Responda SOMENTE com um JSON no formato exato:\n` +
    `{"estilos": [{"id": "string-slug", "titulo": "string", "descricao": "string", ` +
    `"housePrompt": "string em inglês"}]}`
});

// Gera o roteiro de vídeo com avatar de uma aula (Etapa 9) a partir do prompt já
// montado (template PromptRoteiro.docx preenchido) e revisado/aprovado pelo
// usuário — diferente das demais skills, o corpo principal do "user" já vem
// pronto, a skill só envelopa com um "system" apropriado e anexa o contexto
// pedagógico ao final, como em todas as outras skills geradoras.
const roteiroSkill = ({ promptPreenchido, metodologia, bnccContext }) => ({
  model: modeloEconomia(),
  system:
    'Você é roteirista especializado em vídeos educacionais com avatar digital. ' +
    'Siga rigorosamente a estrutura, as regras de blocos e o formato pedido no ' +
    'prompt do usuário, sem adicionar seções fora do solicitado. Responda em português.',
  user: promptPreenchido + pedagCtxBlock(metodologia, bnccContext)
});

// Gera o roteiro de fala do avatar do HeyGen (Etapa 10) — texto corrido, sem
// blocos de cena/holograma (diferente de roteiroSkill/Etapa 9), calibrado
// para a duração-alvo em segundos informada pelo usuário. Heurística de
// cadência de fala natural em PT-BR: ~2,5 palavras/segundo (~150 palavras/min).
const PALAVRAS_POR_SEGUNDO_AVATAR = 2.5;

function estimarPalavrasAlvo(segundos) {
  return Math.round(segundos * PALAVRAS_POR_SEGUNDO_AVATAR);
}

const roteiroAvatarSkill = ({ aulaTitulo, aulaTexto, segundos, publico, nivel, metodologia, bnccContext }) => {
  const palavrasAlvo = estimarPalavrasAlvo(segundos);
  return {
    model: modeloEconomia(),
    system:
      'Você é roteirista de fala para avatar digital. Escreva um texto corrido, ' +
      'natural, para ser narrado em voz alta — sem marcações de cena, câmera ou ' +
      'holograma, sem headings markdown, sem bullets. Apenas a fala em si, pronta ' +
      'para leitura em voz alta. Tom natural, mas nunca monótono: o avatar deve ' +
      'soar envolvente, motivador e inspirador, como um bom instrutor entusiasmado ' +
      'pelo tema. Responda em português.',
    user:
      `Escreva o texto de fala de um avatar digital narrando o conteúdo da aula ` +
      `abaixo, para um vídeo de aproximadamente ${segundos} segundos de duração.\n\n` +
      `Aula: ${aulaTitulo}\n` +
      (publico ? `Público-alvo: ${publico}\n` : '') +
      (nivel ? `Nível: ${nivel}\n` : '') +
      `\nConteúdo da aula (fonte):\n${truncateAula(aulaTexto)}\n\n` +
      `Alvo de tamanho: aproximadamente ${palavrasAlvo} palavras (pode variar ±15%). ` +
      `Quanto maior a duração pedida, mais desenvolvido e detalhado deve ser o texto ` +
      `(mais exemplos, mais explicação) — quanto menor, mais direto e objetivo. ` +
      `Escreva em tom natural de voz humana, como se estivesse explicando o tema a ` +
      `um aluno, sem citar o número de palavras ou a duração no texto final.` +
      pedagCtxBlock(metodologia, bnccContext)
  };
};

// Trunca o conteúdo da aula usado como fonte — mesmo limite de 1.500 chars já
// usado em truncate() (server.js) para as demais skills que citam texto extenso.
function truncateAula(texto, max = 1500) {
  if (!texto) return '';
  return texto.length > max ? texto.slice(0, max) + '...' : texto;
}

const planoAulaSkill = ({ nome, duracao, nivel, publico, aula, index, total, ementa, planoEnsino, lessonSummaries, observacoes, objetivosCurso, metodologia, bnccContext, proporcaoTeoricoPratico, modalidade, preRequisitos, pesquisaBloco = '' }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em design instrucional. Crie planos de aula ' +
    'detalhados, engajantes e que respeitem rigorosamente o escopo de cada ' +
    'aula dentro da sequência do curso. Responda em português.' + NIVEL_PESO_ALTO,
  user:
    `Crie um plano de aula detalhado para:\n` +
    `Curso: ${nome}\nAula ${index + 1} de ${total}: ${aula.titulo}\n` +
    `Módulo do plano de ensino: ${aula.modulo || 'não especificado'}\n` +
    `Duração: ${duracao} min\nNível: ${nivel}\nPúblico: ${publico}\n` +
    (modalidade ? `Modalidade: ${modalidade}\n` : '') +
    `Objetivos desta aula: ${aula.objetivos || 'não especificados'}\n` +
    blocoPreRequisitos(preRequisitos) + `\n` +
    (objetivosCurso ? `Objetivos gerais do curso (referência — não confundir com os objetivos desta aula): ${objetivosCurso}\n` : '') +
    `Ementa do curso: ${ementa || 'não gerada'}\n\n` +
    `Plano de ensino (referência oficial — completo):\n${planoEnsino || 'não gerado'}\n\n` +
    `Mapa das demais aulas do curso (apenas título e objetivos — use só para se ` +
    `situar na sequência, NÃO repita o que já foi ou será coberto):\n${lessonSummaries || 'nenhuma outra aula'}\n\n` +
    `Observações complementares: ${observacoes || 'nenhuma'}\n\n` +
    `IMPORTANTE — limites de escopo: aborde ESTRITAMENTE os objetivos desta aula ` +
    `(${aula.titulo}). Mesmo que pareça pedagogicamente natural, NÃO introduza ` +
    `conceitos reservados a outras aulas listadas no mapa acima — eles serão ` +
    `tratados em seu devido momento.\n\n` +
    (proporcaoTeoricoPratico ? `Proporção teórico/prático do curso: ${proporcaoTeoricoPratico} — distribua as atividades desta aula respeitando essa proporção.\n\n` : '') +
    `Inicie o documento com um cabeçalho de identificação em linhas curtas ` +
    `(Curso, Aula, Duração${modalidade ? ', Modalidade' : ''}${nivel ? ', Nível' : ''}), antes da sequência didática.\n` +
    `Inclua: objetivos, pré-requisitos, sequência didática com tempos ` +
    `(abertura/desenvolvimento/encerramento), atividades, recursos e avaliação.` +
    nivelBlock(nivel) +
    pesquisaBloco +
    pedagCtxBlock(metodologia, bnccContext)
});

const conteudoSkill = ({ nome, duracao, nivel, publico, aula, index, total, ementa, planoAulaTrecho, lessonSummaries, objetivosCurso, metodologia, bnccContext, proporcaoTeoricoPratico, modalidade, preRequisitos, pesquisaBloco = '' }) => ({
  model: modeloConteudo(),
  system:
    'Você é um especialista técnico e educador, com profundo domínio do ' +
    'conteúdo da área. Produza material técnico robusto, preciso e ' +
    'aprofundado — referência de estudo para o instrutor, não um resumo ' +
    'superficial. Respeite rigorosamente o escopo da aula. Responda em português.' + NIVEL_PESO_ALTO,
  user:
    `Analise cuidadosamente os objetivos de aprendizagem desta aula e desenvolva ` +
    `um conteúdo técnico robusto e aprofundado, que sirva de material de apoio e ` +
    `consulta para o instrutor se preparar e embasar suas explicações:\n\n` +
    `Curso: ${nome}\nAula ${index + 1} de ${total}: ${aula.titulo}\n` +
    `Módulo do plano de ensino: ${aula.modulo || 'não especificado'}\n` +
    `Duração: ${duracao} min\nNível: ${nivel}\nPúblico: ${publico}\n` +
    (modalidade ? `Modalidade: ${modalidade}\n` : '') +
    `Objetivos de aprendizagem desta aula: ${aula.objetivos || 'não especificados'}\n` +
    blocoPreRequisitos(preRequisitos) + `\n` +
    (objetivosCurso ? `Objetivos gerais do curso: ${objetivosCurso}\n` : '') +
    `Ementa do curso: ${ementa || 'não gerada'}\n\n` +
    `Plano de aula desta aula (referência — trecho específico desta aula):\n${planoAulaTrecho || 'não disponível'}\n\n` +
    `Mapa das demais aulas do curso (apenas título e objetivos — para você se ` +
    `situar na sequência e EVITAR DUPLICAÇÃO; temas das aulas anteriores já foram ` +
    `cobertos e não devem ser reexplicados do zero, e temas das aulas seguintes ` +
    `ainda não devem ser antecipados):\n${lessonSummaries || 'nenhuma outra aula'}\n\n` +
    `IMPORTANTE — limites de escopo: aborde ESTRITAMENTE os objetivos desta aula. ` +
    `Não reintroduza conceitos já cobertos em aulas anteriores nem antecipe ` +
    `conceitos reservados a aulas futuras (consulte o mapa acima).\n\n` +
    (proporcaoTeoricoPratico ? `Proporção teórico/prático: ${proporcaoTeoricoPratico} — sinalize claramente no conteúdo quais seções são teóricas e quais são práticas.\n\n` : '') +
    `Para CADA objetivo listado, produza individualmente: fundamentação técnica ` +
    `aprofundada do conceito (definições, princípios de funcionamento, terminologia ` +
    `correta), exemplos práticos e analogias que facilitem o ensino, casos reais do ` +
    `mercado, erros comuns e pontos de atenção, e uma síntese consolidando o que o ` +
    `instrutor deve garantir que os alunos compreendam ao final.` +
    nivelBlock(nivel) +
    pesquisaBloco +
    pedagCtxBlock(metodologia, bnccContext)
});

// ── Fundamentação do conteúdo em pesquisa (change conteudo-fundamentado-em-pesquisa) ──

// Bloco "## Fontes e achados da pesquisa" para os prompts — IDs locais [F1],
// [F2]…, título, domínio e resumo. `achados`/`fontes` já vêm selecionados (ver
// selecionarFontesParaAula): nada é cortado no meio de um achado. Sempre usado
// junto com pedagCtxBlock (o contexto pedagógico nunca é omitido).
// `citar: true` acrescenta as regras de citação (skills geradoras de conteúdo);
// em modo 'sem_web' devolve a regra oposta (não citar nem simular referências).
function pesquisaBlock(achados, fontes, { modo = 'web', citar = false } = {}) {
  if (modo === 'sem_web') {
    return citar
      ? '\n\n## Pesquisa web\nEste projeto está SEM pesquisa web: NÃO cite fontes, NÃO use marcadores [F#], ' +
        'NÃO escreva seção de referências e NÃO invente referências, links, estatísticas ou dados de mercado.'
      : '';
  }
  if (!achados?.length || !fontes?.length) return '';
  const linhasFontes = fontes.map(f => `[${f.id}] ${f.titulo}${f.dominio ? ` — ${f.dominio}` : ''}`).join('\n');
  const linhasAchados = achados.map(a =>
    `- ${a.tema}: ${a.resumo}${a.fonteIds?.length ? ` (fontes: ${a.fonteIds.map(id => `[${id}]`).join(', ')})` : ''}`).join('\n');
  const regras = citar
    ? `\n\n### Regras de citação (obrigatórias)\n` +
      `- Use os achados acima quando forem relevantes ao tema.\n` +
      `- Marque com [F#] as afirmações factuais (dados, números, datas, versões, estatísticas, normas).\n` +
      `- Cite APENAS os IDs listados em "Fontes"; nunca invente fonte, link ou ID.\n` +
      `- Ao longo do texto, apoie-se em pelo menos 2 fontes distintas do dossiê, preferindo as mais relevantes ao tema.\n` +
      `- Se não houver achado no dossiê que sustente um dado numérico ou estatístico específico, prefira formulação qualitativa ("tipicamente", "em geral", "na maioria dos contextos"). Nunca apresente número específico sem [F#] correspondente.\n` +
      `- NÃO escreva a lista de referências: o sistema acrescenta ao final da aula a seção "### Referências da aula" ` +
      `com as fontes efetivamente citadas.`
    : '';
  return `\n\n## Fontes e achados da pesquisa\n\n### Fontes\n${linhasFontes}\n\n### Achados\n${linhasAchados}${regras}`;
}

// Linha de pré-requisitos do curso (ementa, plano de ensino, plano de aula e
// conteúdo passam a considerá-los, não só o PPC).
const blocoPreRequisitos = (preRequisitos) =>
  (preRequisitos && String(preRequisitos).trim() ? `Pré-requisitos do curso: ${String(preRequisitos).trim()}\n` : '');

// Pesquisa focada em UM módulo do plano de ensino: título do módulo, objetivos
// das aulas, nível e público. Compatível com executarPesquisaWeb.
const pesquisaModuloSkill = ({ nome, nivel, publico, modulo, ano = new Date().getFullYear(), metodologia, bnccContext, modalidade }) => ({
  model: modeloPesquisa(),
  searchContextSize: 'medium',
  system:
    'Você é especialista em educação tecnológica. Pesquise na web e sintetize conteúdos ' +
    'técnicos para fundamentar o material de um módulo de curso. Responda em português. ' +
    'Priorize fontes primárias (documentação oficial, normas, livros, instituições de ensino e pesquisa) ' +
    'e descarte blogs genéricos quando houver fonte melhor. Cite as fontes consultadas.',
  user:
    `Pesquise conteúdos atuais (${ano}) para fundamentar o módulo "${modulo.titulo}" do curso "${nome}".\n` +
    `Nível: ${nivel}\nPúblico: ${publico}\n` +
    (modalidade ? `Modalidade: ${modalidade}\n` : '') +
    `Objetivos das aulas do módulo:\n${(modulo.objetivos || []).map(o => `- ${o}`).join('\n') || '- não especificados'}\n\n` +
    nivelBlock(nivel) +
    `\nForneça: conceitos-chave e terminologia correta, versões e ferramentas atuais, boas práticas, ` +
    `exemplos reais e dados atualizados relevantes a esses objetivos, sempre indicando a fonte de cada afirmação.` +
    pedagCtxBlock(metodologia, bnccContext)
});

// ── Conteúdo da aula em duas passadas (change conteudo-completo-por-secoes) ──
// 1ª passada: o roteiro da aula (JSON) planeja as seções — uma por objetivo,
// mais a síntese — com títulos estáveis. 2ª passada: cada seção é redigida em
// sua própria chamada, com teto de saída por seção (não por aula inteira).

// Contexto comum às duas passadas (dados da aula, plano, mapa das demais aulas).
function contextoAulaConteudo({ nome, duracao, nivel, publico, aula, index, total, ementa, planoAulaTrecho, lessonSummaries, objetivosCurso, proporcaoTeoricoPratico, modalidade, preRequisitos }) {
  return (
    `Curso: ${nome}\nAula ${index + 1} de ${total}: ${aula.titulo}\n` +
    `Módulo do plano de ensino: ${aula.modulo || 'não especificado'}\n` +
    `Duração: ${duracao} min\nNível: ${nivel}\nPúblico: ${publico}\n` +
    (modalidade ? `Modalidade: ${modalidade}\n` : '') +
    `Objetivos de aprendizagem desta aula: ${aula.objetivos || 'não especificados'}\n` +
    blocoPreRequisitos(preRequisitos) + `\n` +
    (objetivosCurso ? `Objetivos gerais do curso: ${objetivosCurso}\n` : '') +
    `Ementa do curso: ${ementa || 'não gerada'}\n\n` +
    `Plano de aula desta aula (referência — trecho específico desta aula):\n${planoAulaTrecho || 'não disponível'}\n\n` +
    `Mapa das demais aulas do curso (apenas título e objetivos — para se situar na ` +
    `sequência e EVITAR DUPLICAÇÃO; temas das aulas anteriores já foram cobertos e ` +
    `os das seguintes ainda não devem ser antecipados):\n${lessonSummaries || 'nenhuma outra aula'}\n\n` +
    `IMPORTANTE — limites de escopo: aborde ESTRITAMENTE os objetivos desta aula.\n` +
    (proporcaoTeoricoPratico ? `Proporção teórico/prático: ${proporcaoTeoricoPratico}.\n` : '')
  );
}

const roteiroAulaSkill = ({ metaPalavras, ...ctx }) => ({
  model: modeloConteudo(),
  system:
    'Você é um designer instrucional e especialista técnico. Planeje a estrutura de ' +
    'uma aula como uma lista de seções. Responda APENAS com JSON válido, sem texto adicional.' + NIVEL_PESO_ALTO,
  user:
    `Planeje as seções do material de apoio técnico desta aula:\n\n${contextoAulaConteudo(ctx)}\n` +
    `Regras do planejamento:\n` +
    `- Uma seção para CADA objetivo de aprendizagem (na ordem dos objetivos), mais uma seção final "Síntese".\n` +
    `- Títulos curtos (até 80 caracteres), sem numeração nem pontuação final, específicos do tema.\n` +
    `- Meta aproximada de ${metaPalavras} palavras no total, distribuídas pelas seções.\n` +
    (ctx.proporcaoTeoricoPratico ? `- Indique em "tipo" se a seção é "teorica" ou "pratica", respeitando a proporção teórico/prático.\n` : '') +
    `\nResponda SOMENTE com este JSON:\n` +
    `{"secoes": [{"titulo": "string", "objetivo": "o que esta seção cobre", "tipo": "teorica|pratica|sintese"}]}` +
    (ctx.pesquisaDossie || '') +
    nivelBlock(ctx.nivel) +
    pedagCtxBlock(ctx.metodologia, ctx.bnccContext)
});

const secaoConteudoSkill = ({ secao, secoesPlanejadas, resumoEscritas, metaPalavras, ...ctx }) => {
  const sintese = /s[ií]ntese/i.test(secao.titulo);
  return {
    model: modeloConteudo(),
    system:
      'Você é um especialista técnico e educador, com profundo domínio do conteúdo da área. ' +
      'Produza material técnico robusto, preciso e aprofundado — referência de estudo para ' +
      'o instrutor, não um resumo superficial. Respeite rigorosamente o escopo da aula. ' +
      'Responda em português.' + NIVEL_PESO_ALTO,
    user:
      // Prefixo estável (igual em todas as seções da aula, para o cache de prompt da OpenAI): contexto da aula,
      // seções planejadas, dossiê, nível e contexto pedagógico. O variável (resumo, seção atual) vem por último.
      `Redija UMA seção do material de apoio técnico desta aula.\n\n${contextoAulaConteudo(ctx)}\n` +
      `Seções planejadas para a aula (na ordem):\n${secoesPlanejadas.map((t, n) => `${n + 1}. ${t}`).join('\n')}` +
      (ctx.pesquisaBloco || '') +
      nivelBlock(ctx.nivel) +
      pedagCtxBlock(ctx.metodologia, ctx.bnccContext) + `\n\n` +
      `Resumo das seções já escritas (não repita o que já foi dito):\n${resumoEscritas || 'nenhuma — esta é a primeira seção'}\n\n` +
      `SEÇÃO A REDIGIR AGORA: "${secao.titulo}"${secao.objetivo ? ` — ${secao.objetivo}` : ''}\n` +
      `Meta: cerca de ${metaPalavras} palavras. Escreva a seção COMPLETA, sem interrompê-la, e não escreva outras seções.\n` +
      (ctx.pesquisaBloco && ctx.pesquisaBloco.includes('Regras de citação')
        ? `Nesta seção, cite com [F#] pelo menos uma fonte do dossiê (de preferência duas) nas afirmações factuais aplicáveis.\n`
        : '') + `\n` +
      `Formato: comece exatamente com a linha "## ${secao.titulo}". ` +
      (sintese
        ? `Consolide em tópicos o que o instrutor deve garantir que os alunos compreendam ao final da aula.`
        : `Depois use as subseções "### Fundamentação técnica" (definições, princípios, terminologia correta), ` +
          `"### Exemplos práticos" (exemplos, analogias e casos reais do mercado) e ` +
          `"### Erros comuns e pontos de atenção".`)
  };
};

const expandirSecaoSkill = ({ secao, textoAtual, metaPalavras, palavrasAtuais, aulaTitulo, nivel, metodologia, bnccContext }) => ({
  model: modeloConteudo(),
  system:
    'Você é um especialista técnico e educador. Aprofunde uma seção de material didático ' +
    'sem mudar seu escopo. Responda em português.' + NIVEL_PESO_ALTO,
  user:
    `A seção "${secao.titulo}" da aula "${aulaTitulo}" ficou curta (${palavrasAtuais} palavras; a meta é ` +
    `cerca de ${metaPalavras}). Reescreva-a de forma mais aprofundada: mais explicação dos princípios, ` +
    `exemplos práticos adicionais, casos reais e erros comuns — mantendo o escopo, o título ` +
    `"## ${secao.titulo}" e as subseções existentes. Devolva a seção COMPLETA reescrita, sem comentários.\n\n` +
    `Seção atual:\n${textoAtual}` +
    nivelBlock(nivel) +
    pedagCtxBlock(metodologia, bnccContext)
});

// ── Avaliação sobre o conteúdo integral (change avaliacao-conteudo-integral) ──
// Map: cada seção da aula é avaliada com os 5 critérios da rubrica. Reduce: uma
// chamada final consolida (ver revisaoQualidadeSkill com `avaliacoesSecoes`).

const CRITERIOS_JSON =
  `{"criterios": {"planoAula": N, "planoEnsinoEmenta": N, "nivelPublicoModalidade": N, ` +
  `"qualidadeDidatica": N, "clarezaEstrutura": N}, "observacoes": "1 a 3 frases", ` +
  `"melhorias": ["ação concreta", "..."], "citacoesFracas": ["trecho ou [F#] que a fonte não sustenta"]}`;

const revisaoSecaoSkill = ({ config, ementa, planoEnsino, planoAulaTrecho, aulaTitulo, aulaObjetivos, secao, indice, total, metodologia, bnccContext, pesquisaBloco = '' }) => ({
  model: modeloEconomia(),
  response_format: { type: 'json_object' },
  system:
    'Você é um revisor pedagógico sênior especializado em design instrucional. Avalie UMA seção de uma ' +
    'aula, de forma objetiva, comparando-a com os documentos de referência. Responda APENAS com JSON válido.',
  user:
    // Prefixo estável (igual em todas as seções da aula, para o cache de prompt): referências e critérios;
    // a seção avaliada vem por último.
    `Avalie UMA seção da aula "${aulaTitulo}" do curso "${config?.nome || '?'}".\n\n` +
    `## Dados da Aula\nObjetivos: ${aulaObjetivos || 'não especificados'}\n` +
    (config?.modalidade ? `Modalidade do curso: ${config.modalidade}\n` : '') +
    (config?.nivel ? `Nível declarado do curso: ${config.nivel}\n` : '') +
    (config?.publico ? `Público: ${config.publico}\n` : '') + `\n` +
    `## Plano de Aula desta Aula (referência)\n${planoAulaTrecho || 'não disponível'}\n\n` +
    `## Plano de Ensino do Curso (referência)\n${planoEnsino || 'não disponível'}\n\n` +
    `## Ementa do Curso (referência)\n${ementa || 'não gerada'}\n\n` +
    (bnccContext ? `${pedagCtxBlock(null, bnccContext).trimStart()}\n\n` : '') +
    (pesquisaBloco ? `${pesquisaBloco}\n\n` : '') +
    `Dê uma nota de 0 a 10 para CADA critério considerando SOMENTE a seção indicada ao final:\n` +
    `1. planoAula — aderência aos objetivos e à sequência do plano de aula\n` +
    `2. planoEnsinoEmenta — aderência ao escopo do módulo, plano de ensino e ementa\n` +
    `3. nivelPublicoModalidade — adequação a nível, público e modalidade\n` +
    `4. qualidadeDidatica — fundamentação, exemplos, erros comuns\n` +
    `5. clarezaEstrutura — organização, progressão, ausência de redundância\n` +
    (pesquisaBloco ? `Se houver citações [F#], confira se a fonte realmente sustenta a afirmação e liste as fracas em "citacoesFracas".\n` : '') +
    `\nResponda SOMENTE com este JSON:\n${CRITERIOS_JSON}\n\n` +
    `## Seção a avaliar (seção ${indice + 1} de ${total}: "${secao.titulo}")\n${secao.texto}\n`
});

// Checagem global de coerência da aula completa quando o texto não cabe inteiro
// numa chamada: o juiz vê o resumo de TODAS as seções das duas versões.
const coerenciaGlobalSkill = ({ aulaTitulo, aulaObjetivos, resumoOriginal, resumoCandidato }) => ({
  model: modeloEconomia(),
  response_format: { type: 'json_object' },
  system:
    'Você é um avaliador pedagógico técnico. Avalie a coerência global de duas versões de uma aula ' +
    '(progressão entre as seções, ausência de redundância e contradição). Responda APENAS com JSON válido.',
  user:
    `Compare a coerência global das duas versões da aula "${aulaTitulo}" (objetivos: ${aulaObjetivos || 'não especificados'}), ` +
    `a partir do resumo de TODAS as seções de cada versão. Nota de 0 a 10 para cada versão.\n\n` +
    `## Versão ORIGINAL (seções)\n${resumoOriginal}\n\n## Versão CANDIDATA (seções)\n${resumoCandidato}\n\n` +
    `Responda SOMENTE com: {"original": N, "candidato": N}`
});

// Etapa 1 do relatório técnico-pedagógico em duas etapas: análise de UM módulo
// a partir do conteúdo integral das aulas dele (ou do resumo de todas as seções).
const qualidadeModuloSkill = ({ config, modulo, conteudoModulo, notasAulas }) => ({
  model: modeloEconomia(),
  system:
    'Você é um especialista sênior em design instrucional e avaliação de cursos. Analise criticamente ' +
    'UM módulo de um curso, fundamentando cada apontamento. Responda em português.',
  user:
    `Analise o módulo "${modulo.titulo}" do curso "${config?.nome || '?'}" ` +
    `(público: ${config?.publico || '?'} | nível: ${config?.nivel || '?'} | modalidade: ${config?.modalidade || '?'}).\n\n` +
    (notasAulas ? `## Notas de qualidade das aulas do módulo\n${notasAulas}\n\n` : '') +
    `## Conteúdo das aulas do módulo\n${conteudoModulo}\n\n` +
    `Produza uma análise com: (1) cobertura dos objetivos de cada aula, (2) pontos fortes, ` +
    `(3) lacunas e problemas — cada um com aula e seção afetadas, (4) coerência e progressão dentro do módulo, ` +
    `(5) aderência à carga horária e à proporção teórico/prático. Seja específico: cite aula e seção.`
});

// Extrai, de UMA aula, o resumo e os recursos mencionados (ferramentas, software,
// hardware, materiais) — alimenta a infraestrutura do PPC quando o conteúdo
// completo não cabe numa chamada.
const recursosAulaSkill = ({ aulaTitulo, texto }) => ({
  model: modeloEconomia(),
  response_format: { type: 'json_object' },
  system: 'Você extrai informações de material didático. Responda APENAS com JSON válido.',
  user:
    `Da aula "${aulaTitulo}" abaixo, extraia um resumo de 2 a 3 frases e a lista de TODOS os recursos mencionados ` +
    `(ferramentas, software, hardware, equipamentos, materiais, plataformas) em qualquer seção.\n\n` +
    `## Aula\n${texto}\n\n` +
    `Responda SOMENTE com: {"resumo": "string", "recursos": ["string"]}`
});

// Analisa a qualidade de uma aula individualmente comparando com os documentos
// de referência do curso. Usa Jaccard como reporte e inclui espaço para revisor.
const revisaoQualidadeSkill = ({ config, ementa, planoEnsino, planoAulaTrecho, aulaIndex, aulaTitulo, aulaObjetivos, aulaConteudo, sobreposicoes, metodologia, bnccContext, pesquisaBloco = '', avaliacoesSecoes = '', notasFixas = null }) => {
  const sobreposicoesStr = sobreposicoes && sobreposicoes.length > 0
    ? sobreposicoes.map(s => `- Aula ${s.indice}: ${s.titulo} (similaridade: ${s.similaridade}%)`).join('\n')
    : 'Nenhuma sobreposição significativa detectada.';

  return {
    model: modeloEconomia(),
    system:
      'Você é um revisor pedagógico sênior especializado em design instrucional. ' +
      'Analise criticamente o conteúdo de cada aula comparando-o com os documentos ' +
      'de referência do curso. Seja preciso e objetivo. Responda em português.',
    user:
      `Analise o conteúdo da Aula ${aulaIndex + 1} do curso "${config?.nome || '?'}" e produza ` +
      `uma revisão de qualidade estruturada nas seções abaixo.\n\n` +
      `## Dados da Aula\n` +
      `Título: ${aulaTitulo}\nObjetivos: ${aulaObjetivos || 'não especificados'}\n` +
      (config?.modalidade ? `Modalidade do curso: ${config.modalidade}\n` : '') +
      (config?.nivel ? `Nível declarado do curso: ${config.nivel}\n` : '') + `\n` +
      `## Plano de Aula desta Aula (referência)\n${planoAulaTrecho || 'não disponível'}\n\n` +
      `## Plano de Ensino do Curso (referência)\n${planoEnsino || 'não disponível'}\n\n` +
      `## Ementa do Curso (referência)\n${ementa || 'não gerada'}\n\n` +
      (avaliacoesSecoes
        ? `## Avaliação por seção (a aula foi analisada seção a seção — considere TODAS as seções abaixo)\n${avaliacoesSecoes}\n\n`
        : `## Conteúdo Gerado da Aula\n${aulaConteudo}\n\n`) +
      `## Sobreposições Detectadas (Jaccard ≥ 55%)\n${sobreposicoesStr}\n` +
      (bnccContext ? `${pedagCtxBlock(null, bnccContext)}\n` : '') +
      (pesquisaBloco ? `${pesquisaBloco}\n` : '') +
      `\nProduza a revisão com EXATAMENTE as seguintes seções:\n\n` +
      `### Compatibilidade com o Plano de Aula\n` +
      `Avalie se o conteúdo gerado cobre os objetivos definidos no plano de aula. ` +
      `Indique o que está bem coberto, o que está superficial ou ausente.\n\n` +
      `### Compatibilidade com Plano de Ensino e Ementa\n` +
      `Avalie se o conteúdo está alinhado ao módulo e aos objetivos gerais do curso ` +
      `definidos no plano de ensino e na ementa.\n\n` +
      `### Adequação à Faixa Etária e Perfil de Público\n` +
      `Avalie se linguagem, vocabulário, complexidade dos conceitos, exemplos e abordagem didática ` +
      `são adequados ao público "${config?.publico || 'não informado'}". ` +
      `Justifique pedagogicamente e proponha ajustes concretos quando houver inadequação. ` +
      `Se o público não estiver informado, indique que a avaliação não pode ser realizada.\n\n` +
      (config?.modalidade
        ? `### Adequação à Modalidade (${config.modalidade})\n` +
          `Avalie se as atividades, recursos e formas de avaliação propostos no conteúdo são ` +
          `operacionalizáveis na modalidade declarada do curso. Sinalize qualquer atividade ` +
          `incompatível (ex.: dinâmica presencial em curso EaD) e proponha substituição.\n\n`
        : '') +
      (config?.nivel
        ? `### Adequação ao Nível Declarado (${config.nivel})\n` +
          `Avalie se profundidade, vocabulário, pré-requisitos assumidos e complexidade das ` +
          `atividades correspondem ao nível declarado do curso. Sinalize desvios (ex.: jargão ` +
          `sem definição em curso básico; tempo excessivo em fundamentos em curso avançado) ` +
          `e proponha ajustes concretos.\n\n`
        : '') +
      `### Sobreposições Detectadas\n` +
      `Liste as sobreposições informadas acima e avalie se representam um problema pedagógico ` +
      `ou se são legítimas dado o contexto das aulas.\n\n` +
      (bnccContext
        ? `### Alinhamento BNCC\nAvalie quais competências/habilidades BNCC selecionadas são contempladas, ` +
          `quais estão parcialmente cobertas e quais estão ausentes nesta aula.\n\n`
        : '') +
      `### Deficiências e Melhorias Sugeridas\n` +
      `Liste as principais deficiências identificadas e proponha melhorias concretas e objetivas.\n\n` +
      (pesquisaBloco
        ? `### Alertas de Citação\nConfira se as fontes citadas ([F#]) realmente sustentam o texto de cada seção. ` +
          `Liste as citações fracas, ausentes ou inexistentes no dossiê (ou escreva "Nenhum alerta").\n\n`
        : '') +
      `### Nota de Qualidade\n` +
      `Avalie separadamente CADA um dos 5 critérios abaixo, em escala de 0 a 10, com uma frase ` +
      `curta de justificativa por critério. Responda com uma linha isolada por critério, no ` +
      `formato EXATO "Nome do Critério: N/10" (ex.: "Aderência ao Plano de Aula: 8/10"), ` +
      `podendo incluir a justificativa na mesma linha ou logo abaixo — a nota SEMPRE no formato ` +
      `"N/10":\n\n` +
      `- Aderência ao Plano de Aula: 0-10\n` +
      `- Aderência ao Plano de Ensino e Ementa: 0-10\n` +
      `- Adequação a Nível/Público/Modalidade: 0-10\n` +
      `- Qualidade Didática: 0-10\n` +
      `- Clareza e Estrutura: 0-10\n\n` +
      `NÃO calcule nem informe uma nota final única — o sistema calcula a nota consolidada a ` +
      `partir dos 5 critérios acima.\n\n` +
      (notasFixas
        ? `Use EXATAMENTE estas notas consolidadas (média ponderada das notas por seção), sem alterá-las:\n` +
          Object.entries(notasFixas).map(([nome, v]) => `${nome}: ${v}/10`).join('\n') + `\n\n`
        : '') +
      `### Resumo de Melhorias Propostas\n` +
      `Liste em bullets curtos, UM POR LINHA, cada melhoria concreta proposta nesta revisão, ` +
      `contendo apenas a ação a executar, sem prosa nem justificativa. REGRA DE PRIORIZAÇÃO ` +
      `(nivelamento): derive as melhorias EXCLUSIVAMENTE do(s) 1-2 critério(s) com MENOR nota ` +
      `na sua Nota de Qualidade acima — critérios que já estão altos não geram melhoria aqui ` +
      `(elevar um critério baixo vale mais que polir um critério já bom). Prefixe CADA melhoria ` +
      `com o critério-alvo entre colchetes, no formato exato ` +
      `"[Nome do Critério] ação a executar" (ex.: "[Adequação a Nível/Público/Modalidade] ` +
      `Reescrever a definição de edição avançada com um exemplo concreto"). ` +
      `Se TODOS os 5 critérios estiverem com nota 9 ou 10, escreva apenas "Nenhuma".\n\n` +
      `### Observações do Revisor\n`
  };
};

// Aplica melhorias a uma aula — usa gpt-4o-mini (sem busca web).
// `melhorias` (lista de itens da seção estruturada "Melhorias a serem Aplicadas")
// tem precedência sobre `observacoesRevisor` (texto livre do modo legado) e
// habilita a rastreabilidade numerada em "### Melhorias Aplicadas".
//
// Historicamente usava gpt-4o-search-preview (busca web); trocado para
// gpt-4o-mini por dois motivos concretos: (1) teste empírico mostrou que o
// search-preview não é mais confiável que o mini nesta tarefa — ambos
// declaram melhorias como "aplicadas" sem que o texto realmente mude (ver
// change verificacao-mecanica-melhorias, que cobre os dois); (2) o teto de
// tokens-por-minuto da conta para o search-preview é baixo o suficiente para
// que uma única chamada com conteúdo integral de aula + metodologia + BNCC +
// melhorias já estoure o limite (HTTP 429 "Request too large"), sem que
// nenhuma quantidade de retry resolva — é um problema de tamanho da
// requisição, não de frequência. O mini tem teto de TPM muito mais alto por
// padrão, mesmo em contas básicas, e é mais barato.
//
// Pede PATCH POR SEÇÃO (<<<SECAO: título>>>...<<<FIM_SECAO>>>), não a reescrita
// integral da aula: conteudoSkill não usa um vocabulário fixo de seções (varia
// nível de heading e organização por objetivo entre aulas), então o título é
// copiado literalmente do original em vez de depender de um heading Markdown
// previsível. Isso reduz drasticamente o volume de saída necessário — aulas
// densas (Fundamentação Técnica + Exemplos + Erros Comuns + Atividade Prática)
// facilmente excediam o teto de tokens quando a resposta precisava reproduzir
// a aula inteira. server.js (mergeSecoesConteudo) funde o patch no texto
// original; resposta sem nenhum "<<<SECAO:" é tratada como reescrita integral
// (fallback, mesmo comportamento de antes desta mudança).
const aplicarMelhoriasSkill = ({ config, aulaIndex, aulaTitulo, aulaObjetivos, conteudoAtual, observacoesRevisor, melhorias, metodologia, bnccContext }) => ({
  model: modeloEconomia(),
  system:
    'Você é um especialista técnico e educador sênior. Revise e melhore o ' +
    'conteúdo didático de uma aula aplicando as melhorias indicadas. Responda em português.',
  user:
    `Revise e melhore o conteúdo técnico da Aula ${aulaIndex + 1} do curso "${config?.nome || '?'}", ` +
    `aplicando as melhorias indicadas pelo revisor humano.\n\n` +
    `## Dados da Aula\n` +
    `Título: ${aulaTitulo}\nObjetivos: ${aulaObjetivos || 'não especificados'}\n` +
    (config?.modalidade
      ? `Modalidade do curso: ${config.modalidade} — mantenha as atividades e recursos do ` +
        `conteúdo melhorado compatíveis com essa modalidade.\n`
      : '') + `\n` +
    `## Observações e Melhorias Indicadas\n` +
    (Array.isArray(melhorias) && melhorias.length
      ? melhorias.map((m, n) => `${n + 1}. ${m}`).join('\n')
      : (observacoesRevisor || 'Nenhuma observação específica. Melhore o conteúdo com base em boas práticas de ensino.')) + `\n\n` +
    `## Conteúdo Atual da Aula\n${conteudoAtual}\n\n` +
    `FORMATO DE RESPOSTA — PATCH POR SEÇÃO (MUITO IMPORTANTE):\n` +
    `NÃO reescreva a aula inteira. Produza APENAS as seções que precisam mudar para ` +
    `aplicar as melhorias indicadas, cada uma delimitada exatamente assim:\n\n` +
    `<<<SECAO: título da seção>>>\n` +
    `(conteúdo revisado completo desta seção, pronto para substituir a seção original)\n` +
    `<<<FIM_SECAO>>>\n\n` +
    `Regras do patch:\n` +
    `1. Se a seção JÁ EXISTE no "Conteúdo Atual da Aula" acima, copie o título EXATAMENTE ` +
    `como está escrito lá (mesma grafia, sem adicionar ou remover palavras) — é assim que o ` +
    `sistema localiza e substitui a seção certa.\n` +
    `2. Se a melhoria exige conteúdo novo que não existe em nenhuma seção atual, use um título ` +
    `novo e descritivo — será acrescentado à aula.\n` +
    `3. Produza um bloco <<<SECAO:>>> para CADA seção afetada; seções não mencionadas ` +
    `permanecem como estão e NÃO devem ser reproduzidas.\n` +
    `4. Só reescreva a aula INTEIRA, sem usar o formato de blocos acima, se a melhoria ` +
    `pedida genuinamente exigir refazer o texto todo (isso é exceção, não a regra).\n` +
    `5. Se uma melhoria começar com um critério entre colchetes (ex.: "[Qualidade Didática] ..."), ` +
    `esse é o critério de qualidade que a melhoria visa elevar: concentre as mudanças ` +
    `EXCLUSIVAMENTE nas seções do conteúdo relacionadas a esse critério e NÃO toque seções ` +
    `que já atendem bem os demais critérios. Melhoria sem colchetes segue as regras acima ` +
    `normalmente.` +
    nivelBlock(config?.nivel) +
    pedagCtxBlock(metodologia, bnccContext) +
    `\n\nAo final da resposta (depois do(s) bloco(s) <<<SECAO:>>>, fora deles), adicione ` +
    `obrigatoriamente a seguinte seção:\n\n` +
    `### Melhorias Aplicadas\n` +
    (Array.isArray(melhorias) && melhorias.length
      ? `Referencie CADA melhoria da lista numerada acima PELO NÚMERO, uma por linha, no ` +
        `formato exato "N. <ação tomada>" ou "N. Não aplicado: <motivo em uma frase>". ` +
        `Não omita nenhum número da lista.`
      : `Liste em bullets curtos cada melhoria aplicada. Um bullet por melhoria. ` +
        `Não inclua texto explicativo — apenas a melhoria em si. ` +
        `Se uma observação não foi aplicada, inclua um bullet indicando "Não aplicado: <motivo em uma frase>".`)
});

// Julgamento pareado original × candidato — gate de aceite do ciclo de
// melhorias (ver capability quality-scoring). Compara as duas versões da
// aula NO MESMO PROMPT, para que o viés de calibração do LLM seja
// compartilhado pelos dois julgamentos e o que sobre seja o delta real —
// comparar dois scores de chamadas separadas (uma antes, uma depois) é
// exatamente o padrão que se mostrou pouco confiável antes desta mudança.
// Machine-only: sem prosa, JSON estrito, existe só para alimentar o gate.
const scoreAulaSkill = ({ aulaTitulo, aulaObjetivos, textoOriginal, textoCandidato, planoAulaTrecho, ementa, planoEnsino, nivel, publico, modalidade, pesquisaBloco = '', secoesAlteradas = null }) => ({
  model: modeloEconomia(),
  response_format: { type: 'json_object' },
  system:
    'Você é um avaliador pedagógico técnico. Compare duas versões do conteúdo de uma ' +
    'aula (original e candidata) nos mesmos 5 critérios, de forma objetiva e consistente ' +
    'entre as duas. Responda APENAS com JSON válido, sem texto adicional.',
  user:
    // Prefixo estável (referências, dossiê, critérios e formato); as duas versões vêm por último.
    `Avalie as duas versões da Aula "${aulaTitulo}" (informadas ao final) nos mesmos 5 critérios, cada um ` +
    `em escala de 0 a 10. Seja consistente: se um trecho é igual nas duas versões, atribua ` +
    `a mesma nota para esse aspecto nas duas.\n\n` +
    `## Referências\n` +
    `Objetivos da aula: ${aulaObjetivos || 'não especificados'}\n` +
    `Trecho do Plano de Aula: ${planoAulaTrecho || 'não disponível'}\n` +
    `Ementa (resumo): ${ementa || 'não disponível'}\n` +
    `Plano de Ensino (resumo): ${planoEnsino || 'não disponível'}\n` +
    `Nível: ${nivel || 'não informado'} | Público: ${publico || 'não informado'} | ` +
    `Modalidade: ${modalidade || 'não informada'}\n\n` +
    (pesquisaBloco ? `${pesquisaBloco.trim()}\n\n` : '') +
    `Critérios (0 a 10 cada):\n` +
    `1. planoAula — aderência aos objetivos e à sequência do plano de aula\n` +
    `2. planoEnsinoEmenta — aderência ao escopo do módulo, plano de ensino e ementa\n` +
    `3. nivelPublicoModalidade — adequação a nível, público e modalidade declarados\n` +
    `4. qualidadeDidatica — fundamentação, exemplos, erros comuns, síntese\n` +
    `5. clarezaEstrutura — organização, progressão, ausência de redundância\n\n` +
    `Responda SOMENTE com um JSON no formato exato:\n` +
    `{"original": {"planoAula": N, "planoEnsinoEmenta": N, "nivelPublicoModalidade": N, ` +
    `"qualidadeDidatica": N, "clarezaEstrutura": N}, "candidato": {"planoAula": N, ` +
    `"planoEnsinoEmenta": N, "nivelPublicoModalidade": N, "qualidadeDidatica": N, ` +
    `"clarezaEstrutura": N}}\n\n` +
    (secoesAlteradas?.length ? `Seções alteradas nesta versão (foco da comparação; o restante é idêntico): ${secoesAlteradas.join(', ')}\n\n` : '') +
    `## Versão ORIGINAL\n${textoOriginal}\n\n` +
    `## Versão CANDIDATA (revisada)\n${textoCandidato}\n`
});

// Realinha a seção do plano de aula de UMA aula com o conteúdo melhorado no
// ciclo da Etapa 6. Nunca altera ementa/plano de ensino — extrapolações de
// escopo são sinalizadas em linhas "> ⚠️ ALERTA DE ESCOPO:" que o server
// extrai para o relatório (não ficam no plano persistido).
//
// `melhorias` (mesma lista já passada a aplicarMelhoriasSkill) é opcional e
// cobre o caso em que uma melhoria descreve algo que só existe no PLANO (ex.:
// uma atividade/dinâmica incompatível com a modalidade) — aplicarMelhoriasSkill
// não tem como corrigir isso porque edita só o conteúdo; sem essa lista aqui,
// a melhoria nunca era aplicada em lugar nenhum e a mesma observação reaparecia
// em todo ciclo de revisão seguinte.
const realinharPlanoAulaSkill = ({ nome, duracao, nivel, publico, aula, index, total, planoAulaTrechoAtual, conteudoMelhorado, ementa, planoEnsinoResumo, melhorias, metodologia, bnccContext }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em design instrucional. Atualize planos de aula para ' +
    'refletir o conteúdo efetivamente ministrado, sem jamais alterar objetivos, ' +
    'título ou escopo da aula. Responda em português.' + NIVEL_PESO_ALTO,
  user:
    `O conteúdo da aula abaixo foi melhorado por um ciclo de revisão e a seção ` +
    `correspondente do plano de aula ficou desatualizada. Atualize essa seção para ` +
    `refletir o conteúdo melhorado — atividades, recursos, exemplos e sequência ` +
    `didática com tempos — MANTENDO o título, os objetivos e o escopo originais ` +
    `da aula e a mesma estrutura de seções do plano atual.\n\n` +
    `Curso: ${nome}\nAula ${index + 1} de ${total}: ${aula.titulo}\n` +
    `Duração: ${duracao} min\nNível: ${nivel}\nPúblico: ${publico}\n` +
    `Objetivos (IMUTÁVEIS): ${aula.objetivos || 'não especificados'}\n\n` +
    `## Seção atual do plano de aula (base — mantenha a estrutura)\n` +
    `${planoAulaTrechoAtual || 'não disponível'}\n\n` +
    `## Conteúdo melhorado da aula (referência do que mudou)\n${conteudoMelhorado}\n\n` +
    (Array.isArray(melhorias) && melhorias.length
      ? `## Melhorias pedidas pelo revisor para esta aula\n` +
        melhorias.map((m, n) => `${n + 1}. ${m}`).join('\n') + `\n` +
        `IMPORTANTE: algumas dessas melhorias podem descrever uma atividade, dinâmica ou recurso ` +
        `que existe NESTA SEÇÃO DO PLANO (não necessariamente no conteúdo da aula) — por exemplo, ` +
        `uma dinâmica presencial incompatível com a modalidade do curso. Se identificar isso, ` +
        `corrija diretamente a atividade na seção do plano, mesmo que o conteúdo melhorado acima ` +
        `não mencione essa mudança.\n\n`
      : '') +
    `## Escopo oficial do curso (você NÃO PODE ampliá-lo)\n` +
    `Ementa: ${ementa || 'não disponível'}\n` +
    `Plano de ensino (resumo): ${planoEnsinoResumo || 'não disponível'}\n\n` +
    `REGRAS DE SAÍDA:\n` +
    `1. Responda SOMENTE com o corpo atualizado da seção, SEM a linha de título ` +
    `"# Aula ${index + 1}: ..." (ela é recomposta pelo sistema).\n` +
    `2. Se o conteúdo melhorado abordar tema que NÃO conste da ementa/plano de ensino ` +
    `acima, NÃO incorpore esse tema ao plano e acrescente ao FINAL uma linha no formato ` +
    `exato: "> ⚠️ ALERTA DE ESCOPO: <tema> não consta da ementa/plano de ensino".\n` +
    `3. Não invente atividades sem relação com o conteúdo melhorado ou com as melhorias pedidas.` +
    nivelBlock(nivel) +
    pedagCtxBlock(metodologia, bnccContext)
});

// ── Skills novas — Base Pedagógica e PPC ──────────────────────────────────────

const metodologiaSkill = ({ nome, publico, carga, duracao, nivel, proporcaoTeoricoPratico, modalidade, objetivos, preRequisitos, bnccContext }) => ({
  model: modeloEconomia(),
  system:
    'Você é um especialista em design instrucional e pedagogia, com profundo ' +
    'conhecimento em metodologias de ensino-aprendizagem. Analise o perfil do ' +
    'curso e recomende a metodologia pedagógica mais adequada, fundamentando ' +
    'sua escolha em princípios didáticos reconhecidos. Responda em português.',
  user:
    `Analise o perfil do curso abaixo e recomende a metodologia pedagógica mais ` +
    `adequada, considerando as seguintes opções: Aprendizagem Baseada em Problemas ` +
    `(ABP), Instrução Direta, Sala de Aula Invertida, Andragogia, Aprendizagem por ` +
    `Projetos, Ensino Híbrido. Use a Taxonomia de Bloom como estrutura de objetivos.\n\n` +
    `Curso: ${nome || 'não informado'}\n` +
    `Público-alvo: ${publico || 'não informado'}\n` +
    `Carga horária: ${carga || '?'}h\n` +
    (duracao ? `Duração por aula: ${duracao} min\n` : '') +
    `Nível: ${nivel || 'não informado'}\n` +
    (modalidade
      ? `Modalidade: ${modalidade} — a metodologia recomendada DEVE ser compatível e ` +
        `operacionalizável nessa modalidade (não recomende dinâmicas exclusivamente ` +
        `presenciais para EaD, nem estratégias dependentes de estudo remoto para presencial).\n`
      : '') +
    `Proporção teórico/prático: ${proporcaoTeoricoPratico || 'não informada'}\n` +
    (objetivos ? `Objetivos do curso: ${objetivos}\n` : '') +
    blocoPreRequisitos(preRequisitos) +
    nivelBlock(nivel) + `\n\n` +
    `Responda com:\n` +
    `1. **Metodologia recomendada** (nome)\n` +
    `2. **Justificativa pedagógica** (por que essa metodologia se encaixa neste perfil)\n` +
    `3. **Como aplicar** (3 a 5 orientações práticas para o professor)\n` +
    `4. **Nível de Bloom predominante** esperado ao final do curso\n` +
    `5. **Atenção especial** (1 ponto crítico dado o perfil do público e a proporção teórico/prático)` +
    pedagCtxBlock(null, bnccContext)
});

const qualidadeSkill = ({ config, ementa, planoEnsino, planoAula, resumosAulas, metodologia, bncc, pesquisaBloco = '', rotuloConteudo = 'Conteúdo Integral das Aulas', notasAulas = '' }) => {
  return {
    model: modeloEconomia(),
    system:
      'Você é um especialista sênior em design instrucional, pedagogia e avaliação ' +
      'de cursos. Sua função é analisar criticamente a qualidade pedagógica de ' +
      'materiais didáticos e emitir pareceres fundamentados em princípios didáticos ' +
      'reconhecidos. Você não apenas descreve problemas — você os justifica ' +
      'pedagogicamente e propõe melhorias concretas. Responda em português.',
    user:
      `Emita um Relatório Técnico-Pedagógico completo sobre o curso "${config?.nome || 'não informado'}".\n\n` +
      `## Perfil do Curso\n` +
      `Público: ${config?.publico || '?'} | Nível: ${config?.nivel || '?'} | ` +
      `Carga: ${config?.carga || '?'}h | Modalidade: ${config?.modalidade || '?'}\n` +
      `Proporção teórico/prático: ${config?.proporcaoTeoricoPratico || 'não informada'}\n` +
      pedagCtxBlock(metodologia, bnccBlock(bncc)) +
      `\n\n## Ementa\n${ementa || 'não gerada'}\n\n` +
      `## Plano de Ensino\n${planoEnsino || 'não gerado'}\n\n` +
      `## Plano de Aula\n${planoAula || 'não gerado'}\n\n` +
      `## ${rotuloConteudo}\n${resumosAulas || 'não gerado'}\n\n` +
      (notasAulas ? `## Notas de Qualidade por Aula (revisão da Etapa 6)\n${notasAulas}\n\n` : '') +
      (pesquisaBloco ? `${pesquisaBloco.trim()}\n\n` : '') +
      `Produza o relatório com EXATAMENTE as seguintes seções:\n\n` +
      `### 1. Parecer Geral\n` +
      `Síntese executiva (3 a 5 parágrafos) sobre a qualidade pedagógica geral do material.\n\n` +
      (bncc?.ativo ? `### 2. Alinhamento BNCC\nAvalie cada competência/habilidade selecionada: contemplada, parcialmente contemplada ou ausente. Justifique.\n\n` : '') +
      `### ${bncc?.ativo ? '3' : '2'}. Aderência à Metodologia Pedagógica\n` +
      `Boas práticas observadas e lacunas identificadas. Fundamente em princípios didáticos.\n\n` +
      `### ${bncc?.ativo ? '4' : '3'}. Coerência entre Etapas\n` +
      `Analise a relação lógica: ementa → plano de ensino → planos de aula → conteúdo das aulas.\n\n` +
      `### ${bncc?.ativo ? '5' : '4'}. Aderência à Carga Horária e Proporção Teórico/Prático\n` +
      `Avalie se o volume de conteúdo é compatível com a carga horária e se a proporção é respeitada.\n\n` +
      `### ${bncc?.ativo ? '6' : '5'}. Apontamentos Específicos\n` +
      `Lista de pontos a melhorar, cada um com: localização, problema identificado e fundamentação pedagógica.\n\n` +
      `### ${bncc?.ativo ? '7' : '6'}. Recomendações Priorizadas\n` +
      `Lista ordenada por impacto pedagógico: o que ajustar, em qual etapa e por quê.`
  };
};

const perfilEgressoSkill = ({ config, ementa, planoEnsino }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em design instrucional para cursos livres. ' +
    'Redija perfis de egresso claros, objetivos e orientados a competências. ' +
    'Responda em português.',
  user:
    `Redija o Perfil do Egresso para o curso abaixo. Descreva o que o aluno ` +
    `será capaz de fazer, que competências terá desenvolvido e que áreas de ` +
    `atuação estarão abertas para ele ao concluir o curso.\n\n` +
    `Curso: ${config?.nome || '?'}\nPúblico: ${config?.publico || '?'}\n` +
    `Nível: ${config?.nivel || '?'}\nCarga: ${config?.carga || '?'}h\n\n` +
    `Ementa: ${ementa || 'não gerada'}\n\n` +
    `Plano de ensino (referência): ${planoEnsino || 'não gerado'}`
});

const competenciasSkill = ({ config, ementa, planoEnsino, bncc }) => {
  return {
    model: modeloEconomia(),
    system:
      'Você é especialista em design instrucional. Liste competências e habilidades ' +
      'de forma clara, estruturada e orientada a resultados de aprendizagem. ' +
      'Responda em português.',
    user:
      `Liste as competências e habilidades que o aluno desenvolverá ao longo do curso.\n\n` +
      `Curso: ${config?.nome || '?'}\nNível: ${config?.nivel || '?'}\n` +
      `Ementa: ${ementa || 'não gerada'}\n` +
      `Plano de ensino: ${planoEnsino || 'não gerado'}` +
      pedagCtxBlock(null, bnccBlock(bncc)) +
      `\n\nOrganize em:\n` +
      `1. **Competências Gerais** (atitudes e valores)\n` +
      `2. **Competências Técnicas** (saber fazer)\n` +
      `3. **Habilidades Específicas** (por módulo)\n` +
      (bncc?.ativo ? `4. **Alinhamento BNCC** (como cada item selecionado é desenvolvido no curso)\n` : '')
  };
};

const perfilDocenteSkill = ({ config, ementa }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em gestão de cursos livres. Descreva perfis docentes ' +
    'de forma objetiva e prática. Responda em português.',
  user:
    `Descreva o Perfil do Corpo Docente recomendado para ministrar este curso.\n\n` +
    `Curso: ${config?.nome || '?'}\nPúblico: ${config?.publico || '?'}\n` +
    `Nível: ${config?.nivel || '?'}\nModalidade: ${config?.modalidade || '?'}\n` +
    `Ementa: ${ementa || 'não gerada'}\n\n` +
    `Inclua: formação mínima recomendada, experiência prática exigida, ` +
    `competências pedagógicas necessárias e perfil comportamental desejado.`
});

const infraestruturaSkill = ({ config, conteudo }) => ({
  model: modeloEconomia(),
  system:
    'Você é especialista em planejamento de cursos livres. Liste recursos e ' +
    'infraestrutura de forma prática e objetiva. Responda em português.',
  user:
    `Liste os recursos e a infraestrutura necessários para ministrar este curso.\n\n` +
    `Curso: ${config?.nome || '?'}\nModalidade: ${config?.modalidade || '?'}\n` +
    `Carga: ${config?.carga || '?'}h\nPúblico: ${config?.publico || '?'}\n` +
    `Proporção teórico/prático: ${config?.proporcaoTeoricoPratico || 'não informada'}\n\n` +
    `Conteúdo do curso (referência): ${conteudo || 'não disponível'}\n\n` +
    `Organize em:\n` +
    `1. **Espaço Físico** (para modalidade presencial/híbrida)\n` +
    `2. **Equipamentos e Hardware**\n` +
    `3. **Software e Ferramentas Digitais**\n` +
    `4. **Material Didático**\n` +
    `5. **Recursos para EaD** (se aplicável à modalidade)`
});

const ppcAssemblySkill = ({ config, ementa, pesquisa, planoEnsino, planoAula, metodologia, bncc, perfilEgresso, competencias, perfilDocente, infraestrutura, pesquisaBloco = '' }) => {
  return {
    model: modeloEconomia(),
    system:
      'Você é especialista em elaboração de Projetos Pedagógicos de Curso (PPC) ' +
      'para cursos livres. Monte documentos formais, bem estruturados e coerentes ' +
      'com as boas práticas institucionais. Responda em português.',
    user:
      `Monte o Projeto Pedagógico de Curso (PPC) completo para curso livre, ` +
      `organizando as informações fornecidas nas seções abaixo. ` +
      `Escreva de forma formal e institucional.\n\n` +
      `## Dados do Curso\n` +
      `Nome: ${config?.nome || '?'}\nModalidade: ${config?.modalidade || '?'}\n` +
      `Carga horária: ${config?.carga || '?'}h | Duração por aula: ${config?.duracao || '?'} min\n` +
      `Nível: ${config?.nivel || '?'} | Público-alvo: ${config?.publico || '?'}\n` +
      `Pré-requisitos: ${config?.preRequisitos || 'Nenhum'}\n` +
      `Proporção teórico/prático: ${config?.proporcaoTeoricoPratico || 'não informada'}\n` +
      (pedagCtxBlock(null, bnccBlock(bncc)).trimStart() || 'Alinhamento BNCC: Não aplicável') + `\n\n` +
      `## Conteúdo Gerado (use para as seções do PPC)\n` +
      `EMENTA: ${ementa || 'não gerada'}\n\n` +
      `JUSTIFICATIVA (baseada na pesquisa de mercado): ${pesquisaBloco ? 'use os achados estruturados e as fontes abaixo' : (pesquisa || 'não disponível')}\n\n` +
      (pesquisaBloco ? `${pesquisaBloco.trim()}\n\n` : '') +
      `ESTRUTURA CURRICULAR: ${planoEnsino || 'não gerado'}\n\n` +
      `METODOLOGIA: ${metodologia || 'não definida'}\n\n` +
      `PERFIL DO EGRESSO: ${perfilEgresso || 'não gerado'}\n\n` +
      `COMPETÊNCIAS E HABILIDADES: ${competencias || 'não geradas'}\n\n` +
      `PERFIL DOCENTE: ${perfilDocente || 'não gerado'}\n\n` +
      `INFRAESTRUTURA: ${infraestrutura || 'não gerada'}\n\n` +
      `Monte o PPC com as seguintes seções numeradas:\n` +
      `1. Identificação do Curso\n2. Apresentação e Justificativa\n` +
      `3. Objetivos (Geral e Específicos)\n4. Perfil do Egresso\n` +
      `5. Competências e Habilidades Desenvolvidas\n6. Estrutura Curricular\n` +
      `7. Ementas por Módulo\n8. Metodologia de Ensino\n` +
      `9. Critérios de Avaliação\n10. Perfil do Corpo Docente\n` +
      `11. Infraestrutura e Recursos\n12. Bibliografia`
  };
};

// --- Curadoria de Temas (inserida entre Etapas 2 e 3) ---

const SCHEMA_TOPICOS = {
  type: 'object',
  properties: {
    pesquisa_id: { type: 'string' },
    topicos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nome:      { type: 'string' },
          descricao: { type: 'string' },
          evidencia: { type: 'string' },
          url_fonte: { type: 'string' }
        },
        required: ['nome', 'descricao', 'evidencia', 'url_fonte'],
        additionalProperties: false
      }
    }
  },
  required: ['pesquisa_id', 'topicos'],
  additionalProperties: false
};

const SCHEMA_CATALOGO = {
  type: 'object',
  properties: {
    temas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id:            { type: 'string' },
          tema:          { type: 'string' },
          sinonimos:     { type: 'array', items: { type: 'string' } },
          fontes:        { type: 'array', items: { type: 'string' } },
          frequencia:    { type: 'number' },
          nivel:         { type: 'string' },
          sugerido:      { type: 'boolean' },
          justificativa: { type: 'string' },
          origem:        { type: 'string' },
          selecionado:   { type: 'boolean' }
        },
        required: ['id','tema','sinonimos','fontes','frequencia','nivel','sugerido','justificativa','origem','selecionado'],
        additionalProperties: false
      }
    }
  },
  required: ['temas'],
  additionalProperties: false
};

const extrairTopicosSkill = ({ pesquisa_id, conteudo_pesquisa, nome, nivel }) => ({
  model: modeloEconomia(),
  response_format: {
    type: 'json_schema',
    json_schema: { name: 'topicos', strict: false, schema: SCHEMA_TOPICOS }
  },
  system:
    'Você é especialista em design instrucional e curadoria de conteúdo educacional. ' +
    'Analise resultados de pesquisa e extraia os tópicos relevantes para um curso, ' +
    'com descrição clara e evidência da fonte. Responda SOMENTE com JSON válido.',
  user:
    `Analise o resultado da consulta "${pesquisa_id}" e extraia os tópicos relevantes ` +
    `para o curso "${nome}" (nível: ${nivel || 'não especificado'}).\n\n` +
    `Para cada tópico encontrado, informe:\n` +
    `- nome: nome conciso do tópico\n` +
    `- descricao: o que é e por que é relevante para o curso (1-2 frases)\n` +
    `- evidencia: trecho ou dado da pesquisa que evidencia sua relevância\n` +
    `- url_fonte: URL de onde veio a evidência (ou "" se não disponível)\n\n` +
    `Resultado da consulta:\n${conteudo_pesquisa}\n\n` +
    `Responda com JSON: { "pesquisa_id": "${pesquisa_id}", "topicos": [...] }`
});

const consolidarCatalogoSkill = ({ topicos_por_pesquisa, nome, nivel, niveis_selecionados, objetivos }) => {
  const niveis = (niveis_selecionados && niveis_selecionados.length > 0)
    ? niveis_selecionados
    : ['basico'];
  const niveisStr = niveis.join(', ');
  return {
    model: modeloPesquisa(),
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'catalogo', strict: false, schema: SCHEMA_CATALOGO }
    },
    system:
      'Você é especialista em design instrucional e curadoria de conteúdo educacional. ' +
      'Consolide tópicos de múltiplas fontes em um catálogo de temas canônico, ' +
      'identificando sinônimos e agrupando conceitos relacionados. Responda SOMENTE com JSON válido.',
    user:
      `Consolide os tópicos extraídos de ${topicos_por_pesquisa.length} consultas de pesquisa ` +
      `em um catálogo de temas para o curso "${nome}" (nível do curso: ${nivel || 'não especificado'}).\n\n` +
      `IMPORTANTE: O usuário quer incluir tópicos dos seguintes níveis de dificuldade: ${niveisStr}. ` +
      `Inclua no catálogo todos os tópicos relevantes para esses níveis, mesmo que o nível do curso seja diferente. ` +
      `Se o objetivo do curso mencionar um tema de nível superior (ex: APIs REST em um curso básico), ` +
      `inclua-o e classifique-o corretamente com o nível que melhor o descreve.\n\n` +
      `Para cada tema no catálogo:\n` +
      `- id: identificador único (ex: "T01", "T02")\n` +
      `- tema: nome canônico do tema\n` +
      `- sinonimos: outros nomes encontrados para o mesmo conceito\n` +
      `- fontes: lista de pesquisa_ids onde apareceu\n` +
      `- frequencia: fração de consultas em que apareceu (0.0 a 1.0)\n` +
      `- nivel: "basico", "intermediario" ou "avancado" — classifique pelo nível intrínseco do tema\n` +
      `- sugerido: true se frequencia >= 0.4 ou for conceito fundamental para os objetivos do curso\n` +
      `- justificativa: por que este tema é relevante para o curso (1-2 frases)\n` +
      `- origem: "pesquisa"\n` +
      `- selecionado: copiar de sugerido (será ajustado pelo usuário)\n\n` +
      (objetivos && String(objetivos).trim()
        ? `\nObjetivos declarados do curso:\n${String(objetivos).trim()}\n\n` +
          `REGRA OBRIGATÓRIA: Todo tema, ferramenta ou tecnologia explicitamente mencionado ` +
          `nos objetivos acima DEVE aparecer no catálogo final. Se não foi encontrado nas ` +
          `pesquisas, adicione-o como tema independente com sugerido: true, selecionado: true ` +
          `e origem: "objetivo".\n\n`
        : '') +
      `Total de consultas: ${topicos_por_pesquisa.length}\n` +
      `Tópicos por consulta:\n${JSON.stringify(topicos_por_pesquisa, null, 2)}`
  };
};

module.exports = {
  MODEL_RESEARCH,
  revisaoSecaoSkill,
  coerenciaGlobalSkill,
  qualidadeModuloSkill,
  recursosAulaSkill,
  pesquisaBlock,
  blocoPreRequisitos,
  pesquisaModuloSkill,
  modeloConteudo,
  roteiroAulaSkill,
  secaoConteudoSkill,
  expandirSecaoSkill,
  modeloPesquisa,
  planejarConsultasPesquisa,
  MODEL_ECONOMY,
  modeloEconomia,
  bnccBlock,
  pedagCtxBlock,
  summarizeLessons,
  MODALIDADE_DIRETRIZES,
  modalidadeBlock,
  NIVEL_DIRETRIZES,
  nivelBlock,
  // Pipeline principal
  pesquisaWebSkill,
  pesquisaFallbackSkill,
  ementaSkill,
  planoEnsinoSkill,
  planLessonsSkill,
  planoAulaSkill,
  conteudoSkill,
  estiloVisualSkill,
  roteiroSkill,
  roteiroAvatarSkill,
  estimarPalavrasAlvo,
  // Ciclo de revisão e melhoria (Etapas 5★ e 6)
  revisaoQualidadeSkill,
  aplicarMelhoriasSkill,
  scoreAulaSkill,
  realinharPlanoAulaSkill,
  // Base pedagógica e PPC
  metodologiaSkill,
  qualidadeSkill,
  perfilEgressoSkill,
  competenciasSkill,
  perfilDocenteSkill,
  infraestruturaSkill,
  ppcAssemblySkill,
  // Curadoria de temas (Etapa 2.5)
  SCHEMA_TOPICOS,
  SCHEMA_CATALOGO,
  extrairTopicosSkill,
  consolidarCatalogoSkill
};
