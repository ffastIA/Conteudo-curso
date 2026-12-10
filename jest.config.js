'use strict';

module.exports = {
  testEnvironment: 'node',
  // Testes de integração fazem várias requisições SSE; 5 s (padrão) estoura sob carga.
  // 30 s também era pouco: medido em 09/12/2026, `sse.test.js` leva 8–11 s sozinho
  // e 33–47 s sob a suíte inteira — margem de ~3×, dentro da variação de contenção
  // que a medição de maxWorkers abaixo mostra. O orçamento existe para pegar
  // travamento, não para medir desempenho: 60 s ainda estão muito acima de
  // qualquer teste são da suíte, e a margem passa a ~6×.
  testTimeout: 60000,
  // Metade dos núcleos, não um worker por núcleo (o padrão do Jest): cada worker
  // carrega o `server.js` inteiro, então o padrão multiplica a memória sem ganho.
  // Medido em 09/12/2026, máquina de 16 núcleos lógicos, suíte inteira verde:
  // 2 workers 39,6 s · 4 workers 22,6 s · 8 workers 15,9 s · padrão (15) 23,7 s.
  // E sob pressão de memória o padrão não é só mais lento: as suítes de integração
  // estouram o `testTimeout` acima e a suíte falha sem que nada no código esteja errado.
  maxWorkers: '50%',
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/setup-env.js'],
  coverageThreshold: {
    global: { lines: 70 }
  },
  collectCoverageFrom: [
    'server.js',
    'skills.js',
    'conteudo-secoes.js',
    'orcamento-etapa5.js',
    'fundamentacao.js',
    'avaliacao.js',
    'observabilidade.js',
    'custo.js',
    'orcamento.js',
    'pesquisa-cache.js',
    'logger.js',
    'docx-markdown.js',
    'config/modelos.js',
    'public/markdown.js'
  ],
  moduleNameMapper: {
    '^openai$': '<rootDir>/tests/__mocks__/openai.js'
  }
};
