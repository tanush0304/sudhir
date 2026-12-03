// ESLint flat config: React + Vite (browser), Vitest tests, Node scripts.
import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'

export default [
  // dist = build output; templates = reference-only copies of old screens (never imported);
  // scripts = old-app checks against tables/utils that no longer exist (candidates for deletion).
  { ignores: ['dist/**', 'node_modules/**', 'templates/**', 'src/node_modules/**', 'scripts/**', 'playwright-report/**', 'test-results/**'] },

  js.configs.recommended,

  {
    files: ['src/**/*.{js,jsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules, // React 17+ JSX transform: no `import React` needed
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-undef': 'error',
      'react/prop-types': 'off', // plain JS project, no PropTypes
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },

  // Tests run in Node/jsdom under Vitest (describe/it are imported, not global).
  {
    files: ['src/**/*.test.{js,jsx}', 'src/test/**'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },

  // Playwright end-to-end tests (npm run e2e) run in Node.
  {
    files: ['e2e/**/*.js'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },

  // Config files run in Node.
  {
    files: ['*.config.js'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },
]
