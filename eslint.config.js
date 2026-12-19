'use strict';
// Lint of the whole package. The 602*.js modules are written to run in the browser (classic scripts, one global per module) and in Node (module.exports),
// so they are checked with both sets of globals; the rest is plain Node (CommonJS).
const js = require('@eslint/js');
const globals = require('globals');

const shared = {
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-prototype-builtins': 'error',
  'no-var': 'error',
  'prefer-const': ['error', { destructuring: 'all' }],
  'eqeqeq': ['error', 'smart'],
  'no-shadow-restricted-names': 'error',
  'no-throw-literal': 'error',
};

module.exports = [
  { ignores: ['node_modules/', 'dist/', 'samples/', 'fonts/', 'test/fixtures/', 'docs/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: shared,
  },
  {
    // the modules that the page loads with <script>: browser and Node at once
    files: ['602*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },    // the tests build a jsdom document and set global.document
  },
];
