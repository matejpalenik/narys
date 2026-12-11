import tsdoc from 'eslint-plugin-tsdoc';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { typescriptProfile } from '../../eslint.typescript.config.mjs';

export default defineConfig(
  globalIgnores(['datasets/extraction/**/repository/', 'datasets/holdout/']),
  typescriptProfile(tseslint, tsdoc, import.meta.dirname),
);
