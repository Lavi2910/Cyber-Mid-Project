import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default [
  { ignores: ['**/node_modules/', '**/dist/', '**/build/', '**/coverage/'] },
  js.configs.recommended,
  // TypeScript rules for .ts/.tsx files.
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs,jsx,ts,tsx}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  // Express API runs in Node.
  {
    files: ['server/**/*.{js,ts}', '*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },
  // React app runs in the browser.
  {
    files: ['client/**/*.{js,jsx,ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  // Must stay last: turns off rules that clash with Prettier.
  prettier,
];
