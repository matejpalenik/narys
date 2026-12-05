import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Environment } from '../../src/config/environment';
import { WorkerEnvironmentParser } from '../../src/config/worker-environment';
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

it('starts the pinned repository worker with blank optional model and SCIP settings', () => {
  expect(
    WorkerEnvironmentParser.parse({
      DATABASE_PATH: 'fixture.sqlite',
      NARYS_WORKSPACE_ID: 'workspace',
      NARYS_REPOSITORY_ID: 'example/private',
      NARYS_REPOSITORY_BRANCH: 'release/v1',
      GITHUB_APP_ID: '123',
      GITHUB_INSTALLATION_ID: '456',
      GITHUB_APP_PRIVATE_KEY: 'test-key',
      NARYS_MODEL_PROVIDER: '',
      NARYS_MODEL_NAME: '',
      OPENAI_API_KEY: '',
      NARYS_SCIP_NODE: '',
      NARYS_SCIP_TOOL_DIRECTORY: '',
    }),
  ).toMatchObject({
    NARYS_REPOSITORY_BRANCH: 'release/v1',
    NARYS_MODEL_PROVIDER: undefined,
    NARYS_SCIP_NODE: undefined,
  });
});
