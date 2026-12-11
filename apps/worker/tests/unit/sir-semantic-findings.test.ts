import Ajv2020 from 'ajv/dist/2020.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { ArtifactDigest } from '@narys/shared/architecture/application/repository-analysis-contract';
import type { TrackedRepositoryEntry } from '@narys/shared/architecture/domain/repository-analysis';
import {
  RepositoryAnalysisPolicy,
  RepositoryAnalysisPolicyKind,
} from '../../src/feature/architecture/infrastructure/analysis/repository-analysis-policy';
import { SemanticInvestigationPackage } from '../../src/feature/architecture/infrastructure/analysis/semantic-investigation-package';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';

const identity = { runId: 'offline/findings', federationSha256: 'a'.repeat(64) };
const range = { kind: 'lines', startLine: 3, endLine: 8 };
const evidence = { path: 'src/queue.ts', range };
const callable = { ...evidence, kind: 'callable', qualifiedSymbol: 'Queue.submit' };
const local = { kind: 'finding', id: 'responsibility' };
const source = { kind: 'source', anchor: callable };
const supported = { basis: 'source-supported', evidence: [evidence] };
const artifact = {
  version: 'narys-semantic-findings/v1',
  ...identity,
  ontologySelection: [{ module: 'software', applicability: 'applicable', evidence: [evidence] }],
  findings: [
    { ...supported, kind: 'system-purpose', id: 'system', name: 'Job queue', purpose: 'Run work.' },
    {
      ...supported,
      kind: 'responsibility',
      id: 'responsibility',
      name: 'Job admission',
      purpose: 'Queue an accepted job.',
      members: [{ role: 'owner', anchor: callable }],
    },
    {
      ...supported,
      kind: 'capability',
      id: 'submit',
      name: 'Submit job',
      purpose: 'Store a pending job.',
      exposedBy: local,
      entries: [callable],
      implementations: [callable],
    },
    {
      ...supported,
      kind: 'behavior-group',
      id: 'prepare',
      name: 'Prepare admission',
      region: { ...callable, kind: 'region' },
      members: [{ ...callable, kind: 'assignment' }],
    },
    {
      ...supported,
      kind: 'interpretation',
      id: 'append',
      subject: source,
      description: 'Records work for later processing.',
    },
    {
      ...supported,
      kind: 'workflow',
      id: 'workflow',
      name: 'Queue a job',
      objective: 'Submit and claim work.',
      entries: ['enqueue'],
      steps: [
        { id: 'enqueue', name: 'Enqueue', participant: source, occurrence: evidence },
        { id: 'claim', name: 'Claim', participant: source, occurrence: evidence },
      ],
      transitions: [
        {
          ...supported,
          from: 'enqueue',
          to: 'claim',
          progression: { kind: 'handoff', witness: { kind: 'finding', id: 'handoff' } },
        },
      ],
    },
    {
      ...supported,
      kind: 'qualified-relationship',
      id: 'handoff',
      relationship: {
        kind: 'static-work-handoff',
        producer: source,
        consumer: source,
        work: evidence,
        mediator: evidence,
        write: evidence,
        claim: evidence,
        dispatch: evidence,
        correlation: [{ producer: evidence, consumer: evidence }],
      },
    },
    {
      kind: 'limitation',
      id: 'missing',
      subject: local,
      reason: 'Retry scheduling could not be established.',
    },
  ],
};

describe('repository-independent semantic findings', () => {
  it('decodes all approved variants including forward references and unresolved findings', () => {
    const bytes = Buffer.from(JSON.stringify(artifact));
    expect(SemanticFindingsContract.decode(bytes, identity)).toEqual(artifact);
  });

  it('ships a strict JSON Schema generated from the same boundary definition', () => {
    const schema = SemanticFindingsContract.jsonSchema();
    const validate = new Ajv2020({ strict: true }).compile(schema);
    expect(validate(artifact), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...artifact, records: [] })).toBe(false);
    expect(JSON.stringify(schema)).not.toMatch(
      /offline\/findings|src\/queue|recordId|evidenceId|slots/,
    );
  });

  it.each([
    ['unsupported version', { ...artifact, version: 'future' }],
    ['wrong run', { ...artifact, runId: 'other' }],
    ['wrong federation', { ...artifact, federationSha256: 'b'.repeat(64) }],
    ['unknown finding', { ...artifact, findings: [{ kind: 'rdf-fact', id: 'invented' }] }],
    [
      'verification asserted by the producer',
      { ...artifact, findings: [{ ...artifact.findings[0], verified: true }] },
    ],
    ['missing evidence', { ...artifact, findings: [{ ...artifact.findings[0], evidence: [] }] }],
    [
      'unsafe anchor',
      {
        ...artifact,
        findings: [{ ...artifact.findings[0], evidence: [{ ...evidence, path: '../private.ts' }] }],
      },
    ],
    [
      'unknown specialist',
      {
        ...artifact,
        ontologySelection: [
          { module: 'invented', applicability: 'applicable', evidence: [evidence] },
        ],
      },
    ],
    [
      'unknown relationship',
      { ...artifact, findings: [{ ...artifact.findings[6], relationship: { kind: 'generic' } }] },
    ],
  ])('rejects %s', (_case, input) => {
    expect(() =>
      SemanticFindingsContract.decode(Buffer.from(JSON.stringify(input)), identity),
    ).toThrow();
  });
});

const run = {
  workspaceId: 'offline',
  runId: identity.runId,
  source: {
    branch: 'main',
    commit: 'a'.repeat(40),
    sourceCodeRepository: {
      id: '1',
      owner: 'demo',
      name: 'queue',
      url: 'https://example.test/queue',
    },
  },
};
const trusted = {
  federationSha256: identity.federationSha256,
  investigableModules: ['software'] as const,
  ontologyNotes: new Map([['software/relationships.md', Buffer.from('Ontology reference')]]),
  skill: new Map([['SKILL.md', Buffer.from('Read source. Report anchored semantic findings.')]]),
};
const policy = {
  kind: RepositoryAnalysisPolicyKind.Configured,
  directories: ['src'],
  configurationBlob: null,
  ignoreBlob: null,
  ignores: (path: string) => path === 'src/ignored.ts',
};

class SemanticFindingsFixture {
  private constructor() {}

  public static tracked(
    this: void,
    path: string,
    bytes: Uint8Array,
    mode: TrackedRepositoryEntry['mode'] = '100644',
  ): TrackedRepositoryEntry {
    const objectId = createHash('sha1')
      .update(`blob ${bytes.byteLength}\0`)
      .update(bytes)
      .digest('hex');
    return { path, objectId, mode };
  }
}

describe('source-only investigation package', () => {
  it('stages Narys runtime source and keeps evaluation and reference fixtures in inventory', async () => {
    const root = new URL('../../../../', import.meta.url);
    const controls = await Promise.all(
      ['.narysignore', 'narys.toml'].map(
        async (path) => [path, await readFile(new URL(path, root))] as const,
      ),
    );
    const sourcePaths = [
      'apps/narys/src/example.ts',
      'packages/semantic-model/src/domain/sir-snapshot.ts',
      'packages/shared/src/feature/workspace-publication/domain/workspace-model-head.ts',
    ];
    const excludedPaths = [
      'apps/narys/evals/extraction/assertions.ts',
      'apps/narys/tests/unit/sir-extraction-evaluation.test.ts',
      'packages/semantic-model/executable/generated/bank-account.sir.json',
      'packages/semantic-model/persistence/schema.sql',
    ];
    const input = new Map([
      ...controls,
      ...sourcePaths.map((path) => [path, Buffer.from('export const source = true;')] as const),
      ...excludedPaths.map((path) => [path, Buffer.from('Expected results')] as const),
    ]);
    const entries = [...input].map(([path, bytes]) => SemanticFindingsFixture.tracked(path, bytes));
    const pinnedPolicy = await RepositoryAnalysisPolicy.read({
      run,
      inventory: 'b'.repeat(64) as ArtifactDigest,
      entries,
      readFile: ({ path }) => Promise.resolve(input.get(path.value)),
      signal: new AbortController().signal,
    });
    const prepared = await SemanticInvestigationPackage.prepare({
      run,
      trusted,
      policy: pinnedPolicy,
      entries,
      read: ({ path }) => Promise.resolve(input.get(path)),
    });
    if (prepared.kind !== 'ready') throw new Error('Expected authorized source');
    for (const path of sourcePaths) {
      expect(prepared.files.get(`source/${path}`)).toEqual(input.get(path));
    }
    for (const path of excludedPaths) {
      expect(prepared.scope.excluded).toContainEqual({ inventoryPath: path, reason: 'ignored' });
      expect(prepared.files.has(`source/${path}`)).toBe(false);
      expect(prepared.scope.included.some((entry) => entry.path === path)).toBe(false);
    }
  });

  it('stages complete eligible bytes and no compiler or canonical inputs', async () => {
    const large = Buffer.from('💡'.repeat(128_300));
    const docs = Buffer.from('Repository guide');
    const scoped = new Map<string, Uint8Array>([
      ['src/large.ts', large],
      ['README.md', docs],
    ]);
    const entries = [
      SemanticFindingsFixture.tracked('src/ignored.ts', large),
      SemanticFindingsFixture.tracked('src/large.ts', large),
      SemanticFindingsFixture.tracked('src/symlink.ts', Buffer.from('/outside'), '120000'),
      SemanticFindingsFixture.tracked('tools/private.ts', large),
      SemanticFindingsFixture.tracked('README.md', docs),
    ];
    const read = async (entry: TrackedRepositoryEntry) => {
      await Promise.resolve();
      if (!scoped.has(entry.path)) throw new Error('Host read outside authorized scope');
      return scoped.get(entry.path);
    };
    const input = { run, policy, trusted, entries, read };
    const prepared = await SemanticInvestigationPackage.prepare(input);
    expect(prepared.kind).toBe('ready');
    if (prepared.kind !== 'ready') throw new Error('Expected authorized source');
    expect([...prepared.files.keys()].sort()).toEqual([
      'capabilities/skills/extract-semantic-model/SKILL.md',
      'inputs/ontology-guidance/index.json',
      'inputs/ontology-guidance/software/relationships.md',
      'inputs/repository-inventory.json',
      'inputs/run.json',
      'inputs/semantic-findings.schema.json',
      'source/README.md',
      'source/src/large.ts',
    ]);
    expect(prepared.files.get('source/src/large.ts')).toEqual(large);
    expect(prepared.files.get('source/README.md')).toEqual(docs);
    expect(prepared.scope.included.map(({ path }) => path)).toEqual(['README.md', 'src/large.ts']);
    expect(prepared.scope.excluded).toHaveLength(3);
    const smaller = await SemanticInvestigationPackage.prepare({
      ...input,
      entries: [
        SemanticFindingsFixture.tracked('README.md', docs),
        SemanticFindingsFixture.tracked('src/large.ts', large),
      ].slice(1),
    });
    if (smaller.kind !== 'ready') throw new Error('Expected authorized source');
    expect(smaller.files.get('inputs/semantic-findings.schema.json')).toEqual(
      prepared.files.get('inputs/semantic-findings.schema.json'),
    );
  });

  it('returns an unavailable outcome for an explicitly empty scope before reading source', async () => {
    const bytes = Buffer.from('export const value = true;');
    const result = await SemanticInvestigationPackage.prepare({
      run,
      trusted,
      entries: [SemanticFindingsFixture.tracked('src/file.ts', bytes)],
      policy: { ...policy, directories: [] },
      read: () => {
        throw new Error('An empty scope cannot cause a source read');
      },
    });
    expect(result).toMatchObject({ kind: 'unavailable', reason: 'empty-configured-scope' });
  });

  it('fails acquisition when the supplied source bytes differ from the pinned blob', async () => {
    const expected = Buffer.from('return true');
    await expect(
      SemanticInvestigationPackage.prepare({
        run,
        trusted,
        policy,
        entries: [SemanticFindingsFixture.tracked('src/file.ts', expected)],
        read: () => Promise.resolve(Buffer.from('return false')),
      }),
    ).rejects.toThrow(/pinned blob/i);
  });
});
