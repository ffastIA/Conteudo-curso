// Lint da documentação JSDoc. Só as regras do eslint-plugin-jsdoc estão ativas:
// ele aponta funções exportadas sem comentário e blocos JSDoc inválidos
// (parâmetro com nome errado, tipo malformado, @returns ausente…).
// Rode com `npm run lint:docs`.
import jsdoc from 'eslint-plugin-jsdoc';

export default [
  {
    ignores: [
      'node_modules/**', 'coverage/**', 'docs/**', 'tests/**', 'scripts/**',
      'openspec/**', 'improve/**', 'plans/**', 'saidas/**', 'saídas/**', '.claude/**'
    ]
  },
  {
    files: ['*.js', 'config/**/*.js', 'public/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs' },
    plugins: { jsdoc },
    settings: { jsdoc: { mode: 'jsdoc' } },
    rules: {
      ...jsdoc.configs['flat/recommended'].rules,
      // Toda função exportada (module.exports) precisa de comentário JSDoc.
      'jsdoc/require-jsdoc': ['warn', { publicOnly: { cjs: true, esm: false, window: false } }],
      'jsdoc/require-description': 'warn',
      // Funções internas e callbacks podem ter descrição curta sem todas as tags.
      'jsdoc/require-param-description': 'off',
      'jsdoc/require-returns-description': 'off',
      'jsdoc/require-property-description': 'off',
      // Tipos usados no projeto que vêm de bibliotecas (docx, Express…).
      'jsdoc/no-undefined-types': 'off',
      // Convenções do JSDoc clássico adotadas no projeto: valor padrão em
      // [param=valor], `Object` e `Function` como tipos genéricos.
      'jsdoc/no-defaults': 'off',
      'jsdoc/check-types': 'off',
      'jsdoc/reject-function-type': 'off',
      'jsdoc/reject-any-type': 'off',
      // Parâmetros desestruturados ({ nome, nivel, … }) são documentados pelas
      // propriedades relevantes, não obrigatoriamente uma a uma.
      'jsdoc/require-param': ['warn', { checkDestructured: false }],
      'jsdoc/check-param-names': ['warn', { checkDestructured: false }]
    }
  }
];
