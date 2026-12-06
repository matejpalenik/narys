import tsdoc from 'eslint-plugin-tsdoc';
import nextVitals from 'eslint-config-next/core-web-vitals';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { typescriptProfile } from '../../eslint.typescript.config.mjs';

export default defineConfig([
  ...nextVitals,
  ...typescriptProfile(tseslint, tsdoc, import.meta.dirname),
  globalIgnores(['.next/**', 'coverage/**', 'playwright-report/**', 'test-results/**']),
]);
