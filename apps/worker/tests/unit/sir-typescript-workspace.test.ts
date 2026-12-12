import type { SirRecord } from '@narys/semantic-model';
import { describe, expect, it } from 'vitest';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const origin = { repository: 'fixture:configured-workspace', revision: 'fixed' };
const store = JSON.stringify({
  name: '@fixture/store',
  type: 'module',
  exports: { './jobs/*': './src/*.ts' },
});

class ConfiguredWorkspaceFixture {
  private constructor() {}

  public static boundTarget(
    this: void,
    options: {
      readonly dependency?: string;
      readonly roots?: readonly string[];
      readonly duplicate?: boolean;
      readonly specifier?: string;
      readonly compilerOptions?: Record<string, string | boolean>;
      readonly exports?: false | '';
    },
  ): SirRecord | undefined {
    const {
      dependency,
      roots,
      duplicate,
      specifier = '@fixture/store/jobs/queue',
      compilerOptions,
    } = options;
    const files = {
      'apps/api/package.json': JSON.stringify({
        name: '@fixture/api',
        type: 'module',
        ...(dependency === undefined ? {} : { dependencies: { '@fixture/store': dependency } }),
      }),
      'apps/api/src/main.ts': `import { claim } from '${specifier}'; export function process() { return claim(); }`,
      'packages/store/package.json':
        options.exports === undefined
          ? store
          : JSON.stringify({
              name: '@fixture/store',
              type: 'module',
              ...(options.exports === false ? {} : { exports: options.exports }),
            }),
      'packages/store/src/queue.ts': 'export function claim() { return 1; }',
      ...(compilerOptions === undefined
        ? {}
        : { 'apps/api/tsconfig.json': JSON.stringify({ compilerOptions }) }),
      ...(duplicate
        ? {
            'packages/alias/package.json': store,
            'packages/alias/src/queue.ts': 'export function claim() { return 2; }',
          }
        : {}),
    };
    const snapshot = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt: '2026-12-05T00:00:00Z',
        files: Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
        workspaceRoots: roots ?? ['apps/api', 'packages/store', 'packages/alias'],
      })
      .candidate();
    const target = snapshot.records.find(({ kind }) => kind === RecordKinds.TargetBinding);
    if (target?.kind !== RecordKinds.TargetBinding) return undefined;
    const callable = snapshot.records.find(({ id }) => id === target.callableId);
    return snapshot.records.find(
      ({ kind, id }) => kind === RecordKinds.SourceSpan && callable?.evidenceIds.includes(id),
    );
  }
}

describe('configured workspace package resolution', () => {
  it('uses the pinned package export of a declared local dependency', () => {
    expect(ConfiguredWorkspaceFixture.boundTarget({ dependency: 'workspace:*' })).toMatchObject({
      path: 'packages/store/src/queue.ts',
    });
  });

  it.each([
    ['an undeclared dependency', {}],
    ['a registry dependency', { dependency: '1.0.0' }],
    ['a package outside the configured roots', { dependency: 'workspace:*', roots: ['apps/api'] }],
    ['a duplicate package name', { dependency: 'workspace:*', duplicate: true }],
    ['an unexported path', { dependency: 'workspace:*', specifier: '@fixture/store/src/queue' }],
    [
      'a private path under Node10 resolution',
      {
        dependency: 'workspace:*',
        specifier: '@fixture/store/src/queue',
        compilerOptions: { module: 'CommonJS', moduleResolution: 'Node10' },
      },
    ],
    [
      'a private path when export enforcement is disabled',
      {
        dependency: 'workspace:*',
        specifier: '@fixture/store/src/queue',
        compilerOptions: {
          module: 'ESNext',
          moduleResolution: 'Bundler',
          resolvePackageJsonExports: false,
        },
      },
    ],
    [
      'a private path in a package without exports',
      { dependency: 'workspace:*', specifier: '@fixture/store/src/queue', exports: false as const },
    ],
    [
      'a private path with an empty export target',
      {
        dependency: 'workspace:*',
        specifier: '@fixture/store/src/queue',
        exports: '' as const,
        compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler' },
      },
    ],
  ])('leaves %s unresolved', (_reason, options) => {
    expect(ConfiguredWorkspaceFixture.boundTarget(options)).toBeUndefined();
  });
});

it('preserves both construction contexts when a shared call belongs to another compiler program', () => {
  const consumer = 'src/inventory.ts';
  const postgres = 'src/postgres.ts';
  const preview = 'src/preview.ts';
  const files = {
    [consumer]: `export interface Store { publish(): number }
export class Runner {
  constructor(private readonly deps: { readonly store: Store }) {}
  advance() { return this.deps.store.publish(); }
}`,
    [postgres]: `import { Runner } from './inventory.js';
class Postgres { publish() { return 1; } }
export function publish() { return new Runner({ store: new Postgres() }).advance(); }`,
    [preview]: `import { Runner } from './inventory.js';
class Preview { publish() { return 2; } }
export function preview() { return new Runner({ store: new Preview() }).advance(); }`,
  };
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
      projects: [consumer, postgres, preview].map((path) => ({
        rootFiles: [path],
        compilerOptions: {},
      })),
    })
    .candidate();
  const records = new Map(snapshot.records.map((record) => [record.id as string, record]));
  const calls = snapshot.records.filter(
    (record) =>
      record.kind === RecordKinds.CallSite &&
      snapshot.records.some(
        (reference) =>
          reference.id === record.targetReferenceId &&
          reference.kind === RecordKinds.WrittenCallTargetReference &&
          reference.writtenReferenceText === 'this.deps.store.publish',
      ),
  );
  expect(calls).toHaveLength(1);
  const [call] = calls;
  if (call?.kind !== RecordKinds.CallSite) throw new Error('Missing publication call');
  const targets = call.applicableBindingIds.map((id) => records.get(id));
  expect(targets.filter((binding) => binding?.kind === RecordKinds.TargetBinding)).toHaveLength(3);
  const implemented = targets.flatMap((binding) => {
    if (binding?.kind !== RecordKinds.TargetBinding || binding.bindingLevel !== 'implementation')
      return [];
    const owner = snapshot.associations.find(
      (relation) =>
        relation.kind === AssociationKinds.StructuralPart &&
        relation.targetId === binding.callableId,
    );
    const context = snapshot.contexts.find(({ id }) => id === binding.contextId);
    const inputs = context?.evidenceIds.flatMap((id) => {
      const span = records.get(id);
      return span?.kind === RecordKinds.SourceSpan ? [span.path] : [];
    });
    return [{ name: owner && records.get(owner.sourceId)?.descriptiveName, inputs }];
  });
  expect(implemented).toEqual(
    expect.arrayContaining([
      { name: 'Postgres', inputs: [postgres] },
      { name: 'Preview', inputs: [preview] },
    ]),
  );
});

it('keeps distinct application contexts for a shared allocation with different compiler resolutions', () => {
  const files = {
    'src/runner.ts': `export interface Store { publish(): number }
export class Runner {
  constructor(private readonly deps: { readonly store: Store }) {}
  advance() { return this.deps.store.publish(); }
}`,
    'src/factory.ts': `import { Concrete } from 'selected-store';
import { Runner } from './runner.js';
export function services() { return { runner: new Runner({ store: new Concrete() }) }; }`,
    'src/postgres.ts': 'export class Concrete { publish() { return 1; } }',
    'src/preview.ts': 'export class Concrete { publish() { return 2; } }',
    'apps/postgres.ts': `import { services } from '../src/factory.js';
export function publish() { return services().runner.advance(); }`,
    'apps/preview.ts': `import { services } from '../src/factory.js';
export function preview() { return services().runner.advance(); }`,
  };
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
      projects: ['postgres', 'preview'].map((name) => ({
        rootFiles: [`apps/${name}.ts`],
        compilerOptions: { paths: { 'selected-store': [`/narys-source/src/${name}.ts`] } },
      })),
    })
    .candidate();
  const records = new Map(snapshot.records.map((record) => [record.id as string, record]));
  const reference = snapshot.records.find(
    (record) =>
      record.kind === RecordKinds.WrittenCallTargetReference &&
      record.writtenReferenceText === 'this.deps.store.publish',
  );
  const targets = snapshot.records.filter(
    (record) =>
      record.kind === RecordKinds.TargetBinding &&
      record.referenceId === reference?.id &&
      record.bindingLevel === 'implementation',
  );
  expect(targets).toHaveLength(2);
  const applications = targets.flatMap((target) => {
    if (target.kind !== RecordKinds.TargetBinding || target.contextId === undefined) return [];
    const [callableSpan] = records.get(target.callableId)?.evidenceIds ?? [];
    const span = callableSpan === undefined ? undefined : records.get(callableSpan);
    const context = snapshot.contexts.find(({ id }) => id === target.contextId);
    return [
      {
        contextId: target.contextId,
        targetPath: span?.kind === RecordKinds.SourceSpan ? span.path : undefined,
        ingress: context?.evidenceIds.flatMap((id) => {
          const evidence = records.get(id);
          return evidence?.kind === RecordKinds.SourceSpan ? [evidence.path] : [];
        }),
      },
    ];
  });
  expect(new Set(applications.map(({ contextId }) => contextId)).size).toBe(2);
  expect(applications.map(({ targetPath, ingress }) => ({ targetPath, ingress }))).toEqual(
    expect.arrayContaining([
      { targetPath: 'src/postgres.ts', ingress: ['apps/postgres.ts'] },
      { targetPath: 'src/preview.ts', ingress: ['apps/preview.ts'] },
    ]),
  );
});
