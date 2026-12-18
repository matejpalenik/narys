import { expect, it } from 'vitest';
import { WorkerEnvironmentParser } from '../../src/config/worker-environment';

it('requires canonical worker settings and ignores retired model routes', () => {
  const configuration = {
    DATABASE_URL: 'postgresql://narys@127.0.0.1/narys_test',
    NARYS_REPOSITORY_ARTIFACTS_DIR: '.data/repository-artifacts',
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
  for (const setting of ['on', 'off']) {
    expect(
      WorkerEnvironmentParser.parse({ ...configuration, NARYS_SIR_ASSEMBLY_CACHE: setting })
        .NARYS_SIR_ASSEMBLY_CACHE,
    ).toBe(setting);
  }
  expect(() =>
    WorkerEnvironmentParser.parse({ ...configuration, NARYS_SIR_ASSEMBLY_CACHE: 'enabled' }),
  ).toThrow(/NARYS_SIR_ASSEMBLY_CACHE/);
  expect(() =>
    WorkerEnvironmentParser.parse({ ...configuration, OPENAI_API_KEY: '', NARYS_JENA_BIN: '' }),
  ).toThrow(/NARYS_JENA_BIN.*OPENAI_API_KEY/);
});

it.each([true, '0x10', '1e2', '0', '9007199254740992'])(
  'rejects an invalid spending cap (%s) before startup',
  (value) => {
    expect(() =>
      WorkerEnvironmentParser.parse({ NARYS_MANAGED_EXTRACTION_LIMIT_CENTS: value }),
    ).toThrow(/NARYS_MANAGED_EXTRACTION_LIMIT_CENTS/);
  },
);
