import tsdoc from 'eslint-plugin-tsdoc';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { typescriptProfile } from '../../eslint.typescript.config.mjs';

export default defineConfig(typescriptProfile(tseslint, tsdoc, import.meta.dirname));
