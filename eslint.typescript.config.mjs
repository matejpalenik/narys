const classSyntax = [
  {
    selector: 'PropertyDefinition[accessibility="private"]',
    message: 'Use native private fields (TS-005).',
  },
  {
    selector: 'MethodDefinition[accessibility="private"]:not([kind="constructor"])',
    message: 'Use native private methods (TS-005).',
  },
  {
    selector: 'TSParameterProperty[accessibility="private"]',
    message: 'Declare the native private dependency and assign it in the constructor (TS-002).',
  },
  {
    selector: 'TSEnumDeclaration',
    message: 'Use a frozen constant object and literal types (TS-022).',
  },
];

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
      rules: {
        'no-console': 'error',
        '@typescript-eslint/explicit-member-accessibility': [
          'error',
          { overrides: { parameterProperties: 'off' } },
        ],
        'no-restricted-syntax': ['error', ...classSyntax],
      },
    },
    {
      files: ['src/**/domain/**/*.ts', 'src/**/application/**/*.ts'],
      rules: {
        'no-restricted-syntax': [
          'error',
          ...classSyntax,
          {
            selector:
              'Program > FunctionDeclaration[body], Program > ExportNamedDeclaration > FunctionDeclaration[body]',
            message: 'Keep domain and application implementation in cohesive classes (TS-007).',
          },
        ],
      },
    },
  ];
}
