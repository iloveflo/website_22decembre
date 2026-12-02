const js = require('@eslint/js');
const globals = require('globals');
const playwright = require('eslint-plugin-playwright');

module.exports = [
  {
    ignores: ['playwright-report/**', 'test-results/**', 'node_modules/**'],
  },
  js.configs.recommended,
  {
    ...playwright.configs['flat/recommended'],
    files: ['tests/**/*.js'],
  },
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
  },
];