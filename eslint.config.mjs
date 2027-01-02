import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

const DATABASE = ['mongoose', 'mongodb', '**/models', '**/models/**', '**/mongo-*', '**/shared/money', '**/shared/wallet-settings'];
const AI = ['openai', '@ai-sdk/**', 'ai', '@modelcontextprotocol/**'];
const only = (group, message) => ({
  'no-restricted-imports': 'off',
  '@typescript-eslint/no-restricted-imports': ['error', { patterns: [{ group, message, allowTypeImports: true }] }],
});

/**
 * The assistant and the database do not know each other (openspec add-composable-finance-tools).
 * `services/tools/index.ts` and `queries/register.ts` are where they are joined.
 */
const boundaries = [
  {
    files: ['packages/backend-apis/src/services/tools/**/*.ts', 'packages/backend-apis/src/queries/transaction-queries.ts'],
    ignores: ['**/__tests__/**', '**/services/tools/index.ts'],
    rules: only([...DATABASE, ...AI, 'express'], 'A tool knows neither the database nor who calls it. Take what it needs through an interface.'),
  },
  {
    files: ['packages/backend-apis/src/services/chat/**/*.ts'],
    rules: only(DATABASE, 'The chat does not know the database. Use a tool or a service.'),
  },
  {
    files: ['packages/backend-apis/src/queries/mongo-*.ts'],
    rules: only([...AI, '**/services/**'], 'The queries do not know who asks.'),
  },
];

/** Type-aware rules: they catch forgotten awaits and unsafe values, not style. */
export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/*.js', '**/*.d.ts'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  ...boundaries,
  {
    // Tests read untyped JSON responses and replace functions with fakes.
    files: ['**/__tests__/**', '**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'it', 'describe', 'suite', 'before', 'after', 'beforeEach', 'afterEach'] }] },
      ],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
);
