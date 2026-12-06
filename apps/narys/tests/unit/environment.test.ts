import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Environment } from '../../src/config/environment';
import { WorkerEnvironmentParser } from '../../../worker/src/config/worker-environment';
import { StarterSettings } from '../fixtures/starter-settings';

describe('Narys runtime settings', () => {
  it('parses valid server settings and drops unrelated variables', () => {
    const env = StarterSettings.create('.data/test.sqlite');
    expect(Environment.parse({ ...env, UNRELATED: 'ignored' })).toEqual(env);
  });

  it('lists missing settings without printing credential values', () => {
    expect(() => Environment.parse({ GITHUB_CLIENT_SECRET: 'fixture-value' })).toThrow(
      /BETTER_AUTH_URL.*BETTER_AUTH_SECRET.*GITHUB_CLIENT_ID.*DATABASE_PATH/,
    );
    expect(() => Environment.parse({ BETTER_AUTH_SECRET: 'fixture-value' })).not.toThrow(
      /fixture-value/,
    );
  });

  it.each(['http://narys.example', 'https://narys.example/app', 'https://narys.example/?test=1'])(
    'rejects an invalid authentication origin %s',
    (origin) => {
      expect(() => Environment.parse(StarterSettings.create('test.sqlite', origin))).toThrow(
        /BETTER_AUTH_URL/,
      );
    },
  );

  it('requires a local dotenv file for interactive development', () => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-env-test-'));
    try {
      expect(() => Environment.requireDevelopmentFile(directory)).toThrow(/Missing apps\/narys/);
      writeFileSync(join(directory, '.env.local'), '');
      expect(() => Environment.requireDevelopmentFile(directory)).not.toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

it('requires canonical worker settings and ignores retired model routes', () => {
  const configuration = {
    DATABASE_PATH: 'fixture.sqlite',
    NARYS_WORKSPACE_ID: 'workspace',
    GITHUB_APP_ID: '123',
    GITHUB_INSTALLATION_ID: '456',
    GITHUB_APP_PRIVATE_KEY: 'test-key',
    NARYS_MANAGED_EXTRACTION_ROOT: '/narys/release',
    NARYS_JENA_BIN: '/tools/jena/bin',
    NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: '25',
    NARYS_MODEL_NAME: 'fixture-model',
    OPENAI_API_KEY: 'fixture-credential',
  };
  expect(
    WorkerEnvironmentParser.parse({ ...configuration, NARYS_MODEL_PROVIDER: 'ollama' }),
  ).toEqual({ ...configuration, NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: 25 });
  expect(() =>
    WorkerEnvironmentParser.parse({ ...configuration, OPENAI_API_KEY: '', NARYS_JENA_BIN: '' }),
  ).toThrow(/NARYS_JENA_BIN.*OPENAI_API_KEY/);
});
