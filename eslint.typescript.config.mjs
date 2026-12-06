export function typescriptProfile(tseslint, tsdoc, tsconfigRootDir) {
  return [
    {
      files: ['**/*.{ts,tsx}'],
      extends: [tseslint.configs.recommendedTypeChecked],
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir } },
      plugins: { tsdoc },
      rules: {
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-non-null-assertion': 'error',
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
        'tsdoc/syntax': 'error',
      },
    },
    {
      files: ['src/**/*.{ts,tsx}'],
      rules: { 'no-console': 'error' },
    },
  ];
}
