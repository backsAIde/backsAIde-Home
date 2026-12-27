import tseslint from 'typescript-eslint';
export default tseslint.config(
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-explicit-any': 'error' } },
  // No stray debug output in product code: errors and warnings only.
  { files: ['packages/*/src/**/*.{ts,tsx}'], rules: { 'no-console': ['error', { allow: ['error', 'warn'] }] } },
  { files: ['**/test/**/*.ts'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
  { ignores: ['**/dist/**', '**/dist-web/**', '**/dist-test/**', '**/out/**', '**/*.generated.ts', '**/node_modules/**'] },
);
