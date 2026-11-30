module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
  ],
  ignorePatterns: ['dist', '.eslintrc.cjs', 'worker', 'rules-tests', 'scratch', 'scripts', '*.js', '*.cjs'],
  parser: '@typescript-eslint/parser',
  plugins: ['react-refresh'],
  rules: {
    'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    // Firestore documents are loosely typed; `any` is flagged for gradual cleanup, not blocking.
    '@typescript-eslint/no-explicit-any': 'warn',
    // Allow intentionally unused args/vars prefixed with _
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
  },
  overrides: [
    {
      // Tests use mocks and partial objects freely.
      files: ['**/*.test.ts', '**/*.test.tsx', 'src/setupTests.ts', 'src/services/__mocks__/**'],
      rules: { '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-var-requires': 'off' },
    },
  ],
}
