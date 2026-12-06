import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { DatasetRegistry } from '../../src/feature/evaluation/infrastructure/dataset-registry';
import { Secrets } from '../../src/feature/evaluation/infrastructure/secrets';
import { ExtractionFeature } from '../../src/feature/extraction/infrastructure/extraction-feature';
import { ExtractionProvider } from '../../src/feature/extraction/infrastructure/extraction-provider';
import { temporaryCase } from '../support/extraction-input';

const root = resolve(import.meta.dirname, '../../../..');

it('discovers deterministic manifests and rejects duplicates and mutable GitHub references', async () => {
  const path = await mkdtemp(join(tmpdir(), 'eval-dataset-'));
  const secrets = new Secrets({});
  const feature = new ExtractionFeature(new ExtractionProvider(root, {}, secrets), secrets);
  const registry = new DatasetRegistry(path, feature);
  try {
    expect(await registry.discover()).toEqual([]);
    const late = await temporaryCase(path, 'zulu');
    const early = await temporaryCase(path, 'alpha');
    const cases = await registry.discover();
    expect(cases.map(({ manifest }) => manifest.id)).toEqual(['alpha', 'zulu']);
    const firstDigest = cases[0]?.fixture;
    expect(firstDigest).toBe(cases[1]?.fixture);
    await writeFile(
      join(early.directory, 'repository', 'src', 'input.ts'),
      'export const probe = 2;\n',
    );
    expect((await registry.discover())[0]?.fixture).not.toBe(firstDigest);
    await writeFile(
      join(late.directory, 'manifest.json'),
      JSON.stringify({ ...late.entry, id: early.entry.id }),
    );
    await expect(registry.discover()).rejects.toThrow('Duplicate case alpha');
    await writeFile(
      join(late.directory, 'manifest.json'),
      JSON.stringify({
        ...late.entry,
        input: { kind: 'github', repository: 'owner/repo', revision: 'main', include: ['src'] },
      }),
    );
    await expect(registry.discover()).rejects.toThrow('Invalid case at zulu/manifest.json');
    await writeFile(
      join(late.directory, 'manifest.json'),
      JSON.stringify({
        ...late.entry,
        input: {
          kind: 'github',
          repository: 'owner/repo',
          revision: 'a'.repeat(40),
          include: ['src'],
        },
      }),
    );
    expect((await registry.discover()).map(({ manifest }) => manifest.id)).toEqual([
      'alpha',
      'zulu',
    ]);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});

it('rejects evaluator material and filesystem escapes before opening a provider', async () => {
  const path = await mkdtemp(join(tmpdir(), 'eval-dataset-'));
  const secrets = new Secrets({});
  const feature = new ExtractionFeature(
    new ExtractionProvider(root, {}, secrets, () => {
      throw new Error('Provider must not be constructed by validation');
    }),
    secrets,
  );
  try {
    const item = await temporaryCase(path, 'offline');
    const registry = new DatasetRegistry(path, feature);
    const link = join(item.directory, 'repository', 'src', 'link.ts');
    await symlink(join(item.directory, 'ground-truth.json'), link);
    await expect(registry.discover()).rejects.toThrow('link or non-regular file');
    await rm(link);
    const forbidden = join(item.directory, 'repository', 'ground-truth.json');
    await writeFile(forbidden, '{}');
    await expect(registry.discover()).rejects.toThrow('evaluation-only');
    await rm(forbidden);
    await writeFile(
      join(item.directory, 'manifest.json'),
      JSON.stringify({ ...item.entry, groundTruth: '../../private.json' }),
    );
    await expect(registry.discover()).rejects.toThrow('Invalid case');
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});

it('plans a nonempty dry run and applies profile limits without creating a provider', async () => {
  const { Arguments } = await import('../../src/feature/evaluation/api/arguments');
  const { EvaluationCommands } =
    await import('../../src/feature/evaluation/api/evaluation-commands');
  const { ExtractionVariants } =
    await import('../../src/feature/extraction/infrastructure/extraction-feature');
  const { FileRunStore } =
    await import('../../src/feature/evaluation/infrastructure/file-run-store');
  const { Provenance } = await import('../../src/feature/evaluation/infrastructure/provenance');
  const path = await mkdtemp(join(tmpdir(), 'eval-dry-run-'));
  const secrets = new Secrets({});
  const feature = new ExtractionFeature(
    new ExtractionProvider(root, {}, secrets, () => {
      throw new Error('Provider must not be constructed by a dry run');
    }),
    secrets,
  );
  try {
    await temporaryCase(path, 'offline');
    await writeFile(
      join(path, 'profiles.json'),
      JSON.stringify({
        version: 1,
        profiles: {
          smoke: {
            limits: { repetitions: 2, maxExecutions: 7 },
            policy: { minimumMetrics: { 'required-recall': 0.5 } },
          },
        },
      }),
    );
    const log: string[] = [];
    const commands = new EvaluationCommands({
      appRoot: path,
      artifacts: join(path, 'artifacts'),
      engine: {
        version: 'not-called',
        evaluate: () => {
          throw new Error('Dry run must not invoke the engine');
        },
      },
      allowLive: true,
      beforeLive: () => {
        throw new Error('Dry run must not use live settings');
      },
      feature,
      registry: new DatasetRegistry(path, feature),
      store: new FileRunStore(join(path, 'artifacts'), secrets),
      provenance: new Provenance(root, []),
      variants: new ExtractionVariants(
        path,
        root,
        { model: 'offline-model', spendLimitCents: 2 },
        secrets,
      ),
      log: (message) => {
        log.push(message);
      },
    });
    const args = Arguments.read([
      'run',
      '--profile',
      'smoke',
      '--profiles',
      'profiles.json',
      '--case',
      'offline',
      '--repetitions',
      '3',
      '--dry-run',
    ]);
    await expect(commands.execute(args, new AbortController().signal)).resolves.toBe(0);
    const plan: unknown = JSON.parse(log.join('\n'));
    expect(plan).toMatchObject({
      cases: ['offline'],
      profile: 'smoke',
      plannedExecutions: 3,
      limits: { repetitions: 3, maxExecutions: 7 },
    });
    await expect(
      commands.execute({ ...args, selection: { id: 'missing' } }, new AbortController().signal),
    ).rejects.toThrow('No cases were selected.');
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
