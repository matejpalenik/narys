import { expect, it, vi } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { CanonicalExtractionComponents } from '../../src/feature/architecture/infrastructure/analysis/canonical-extraction-components';
import {
  TypeScriptSirAnalysis,
  type TypeScriptAnalysisInput,
} from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptBodyAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-body-analysis';
import { BodyCapture } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-body-fragment';
import { StructuralKnowledge } from '../../src/feature/semantic-model/domain/structural-knowledge';
import { TypeScriptBodyCache } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-body-cache';

const input = (
  revision: string,
  files: Record<string, string>,
  repository = 'synthetic:parcels',
) => ({
  origin: { repository, revision: 'sha256:' + CanonicalIdentity.sha256(revision) },
  startedAt: '2026-12-01T00:00:00Z',
  files: Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
});
const compare = (cache: TypeScriptBodyCache, source: TypeScriptAnalysisInput) => {
  const incremental = new TypeScriptSirAnalysis(cache).extract(source);
  const clean = new TypeScriptSirAnalysis().extract(source);
  expect(JSON.stringify(incremental.candidate())).toEqual(JSON.stringify(clean.candidate()));
  expect(incremental.candidate()).toStrictEqual(clean.candidate());
  const read = {
    read: (origin: typeof source.origin, path: string) =>
      origin.repository === source.origin.repository && origin.revision === source.origin.revision
        ? source.files.find((file) => file.path === path)?.bytes
        : undefined,
  };
  expect(incremental.verifyEvidence(read, source.origin, [])).toBe(
    clean.verifyEvidence(read, source.origin, []),
  );
  return incremental.candidate();
};
const unchanged = `export function dispatch(input?:string[]) {
  const name = input?.[0];
  if (!name || name.trim().length === 0) return false;
  return true;
}`;
it('skips unchanged bodies and reissues the exact new revision, even on a repeated read', () => {
  const cache = new TypeScriptBodyCache();
  const files = { 'queue.ts': unchanged, 'output.ts': 'export function report(){return "first";}' };
  const old = new TypeScriptSirAnalysis(cache).extract(input('start', files)).candidate();
  const changed = input('edit', { ...files, 'output.ts': 'export function report(){return "π";}' });
  const body = vi.spyOn(TypeScriptBodyAnalysis.prototype, 'analyze');
  try {
    const next = new TypeScriptSirAnalysis(cache).extract(changed).candidate();
    expect(body).toHaveBeenCalledTimes(1);
    expect(cache.statistics).toMatchObject({ reused: 1, built: 1 });
    expect(next.snapshotId).not.toBe(old.snapshotId);
    expect(next).toStrictEqual(new TypeScriptSirAnalysis().extract(changed).candidate());
    expect(compare(cache, changed)).toStrictEqual(next);
    expect(cache.statistics).toMatchObject({ reused: 2, built: 0 });
  } finally {
    body.mockRestore();
  }
});

it('resolves previously missing imports, a competing name, remapped paths and deletion again', () => {
  const cache = new TypeScriptBodyCache();
  const files = (target: string, include = true) => ({
    'tsconfig.json': JSON.stringify({
      compilerOptions: { baseUrl: '.', paths: { '@sink': [target] } },
    }),
    'main.ts':
      "import type { Port } from '@sink'; export function route(sink: Port) { sink.send(); }",
    'other.ts': 'export interface Port { send(): void }',
    ...(include ? { 'sink.ts': 'export interface Port { send(): void }' } : {}),
  });
  const targets = (source: ReturnType<typeof input>) => {
    const { records } = compare(cache, source);
    return records
      .filter((r) => r.kind === 'TargetBinding')
      .map((binding) => {
        const declaration = records.find((r) => r.id === binding.callableId);
        const span = records.find((r) => r.id === declaration?.evidenceIds[0]);
        return span?.kind === 'SourceSpan' ? span.path : undefined;
      });
  };
  expect(targets(input('absent', files('sink.ts', false)))).toEqual([]);
  expect(targets(input('added', files('sink.ts')))).toEqual(['sink.ts']);
  expect(cache.statistics).toMatchObject({ reused: 1, built: 0 });
  expect(targets(input('swapped', files('other.ts')))).toEqual(['other.ts']);
  expect(cache.statistics.reused).toBe(1);
  expect(targets(input('removed', files('sink.ts', false)))).toEqual([]);
  expect(cache.statistics.reused).toBe(1);
});

it('rechecks negative symbol lookups and falls back when a declaration appears in a different file', () => {
  const cache = new TypeScriptBodyCache();
  const files = { 'check.ts': "function check() {return typeof supplied === 'string';}" };
  new TypeScriptSirAnalysis(cache).extract(input('absent', files));
  compare(
    cache,
    input('ambient', {
      ...files,
      'ambient.ts': 'export {}; declare global { const supplied: string; }',
    }),
  );
  expect(cache.statistics).toMatchObject({ invalidated: 1, reused: 0, built: 1, retained: 0 });
  compare(cache, input('back', files));
  expect(cache.statistics).toMatchObject({ reused: 0, built: 1 });
});

it('preserves local guards, numeric proofs, partial flow, exceptions and current run provenance', () => {
  const cache = new TypeScriptBodyCache();
  const files = {
    'overview.ts': `export function sum(items: string[]) {
      let count=0;
      for(const item of items) {
        if(!item) continue;
        switch(item){case 'π':count++;break;default:continue;}
      }
      return count>0 ? count : 0;
    }
    export async function send(bus?:{emit?:(n:string)=>Promise<void>}) {
      try { await bus?.emit?.("urn:narys:sir:record:example"); } catch (problem){throw problem;}
    }
    export function leave(){ try{return 1;} finally {return 2;} }
    export const format=(s:string)=>s.toUpperCase();`,
  };
  new TypeScriptSirAnalysis(cache).extract(input('earlier', files));
  const later = { ...input('later', files), startedAt: '2026-12-12T10:00:00Z' };
  const draft = compare(cache, later);
  expect(cache.statistics).toMatchObject({ reused: 3, built: 1 });
  expect(cache.statistics.reusedRanges).toBeGreaterThan(0);
  expect(draft.coverage.some((c) => c.analysis === 'behavior' && c.status === 'partial')).toBe(
    true,
  );
  expect(draft.provenance.runs[0]?.startedAt).toBe(later.startedAt);
  expect(draft.records.some((r) => r.kind === 'FinallyClause')).toBe(true);
  expect(
    draft.records.some(
      (r) => r.kind === 'ControlFlowTransition' && r.transitionKind === 'continue',
    ),
  ).toBe(true);
  compare(
    cache,
    input('edit', { 'overview.ts': files['overview.ts'].replace('if(!item)', 'if(item)') }),
  );
  expect(cache.statistics).toMatchObject({ reused: 0, built: 4 });
});

it('discards failed builds, isolates repositories, evicts removed files and works with zero capacity', () => {
  const cache = new TypeScriptBodyCache();
  const source = input('first', { 'a.ts': unchanged });
  const producer = new TypeScriptSirAnalysis(cache);
  producer.extract(source);
  expect(() => producer.extract({ ...source, files: [...source.files, ...source.files] })).toThrow(
    /Duplicate/,
  );
  compare(cache, source);
  expect(cache.statistics.reused).toBe(1);
  compare(cache, input('second', { 'a.ts': unchanged }, 'synthetic:ships'));
  expect(cache.statistics.reused).toBe(0);
  compare(cache, input('renamed', { 'moved.ts': unchanged }, 'synthetic:ships'));
  expect(cache.statistics.reused).toBe(0);
  compare(cache, input('return', { 'a.ts': unchanged }, 'synthetic:ships'));
  expect(cache.statistics.reused).toBe(0);
  const none = new TypeScriptBodyCache(0);
  compare(none, source);
  compare(none, source);
  expect(none.statistics).toMatchObject({ reused: 0, built: 1, retained: 0 });
});

it('rechecks SQL dispatch when only the provider changes', () => {
  const cache = new TypeScriptBodyCache();
  const provider = `import {DatabaseSync} from "node:sqlite";
    export const ledger = new DatabaseSync(':memory:');
    ledger.exec('CREATE TABLE invoice (id INTEGER PRIMARY KEY)');`;
  const files = (extra: string) => ({
    'ledger.ts': provider + extra,
    'erase.ts': `import {ledger} from "./ledger";
      export function erase(){ledger.prepare('DELETE FROM invoice').run();}`,
  });
  const calls = (revision: string, extra: string) => {
    const snapshot = compare(cache, input(revision, files(extra)));
    return snapshot.associations.filter((a) => a.kind === 'sql_database.HasStatementInvocation');
  };
  expect(calls('valid', '')).toHaveLength(1);
  expect(calls('reassigned', 'ledger.prepare = () => ({ run() {} });')).toHaveLength(0);
  expect(cache.statistics.reused).toBe(1);
  expect(calls('restored', '')).toHaveLength(1);
  expect(cache.statistics.reused).toBe(1);
});

it('checks the current authorized workspace roots and export map for unchanged callers', () => {
  const cache = new TypeScriptBodyCache();
  const files = {
    'api/package.json': JSON.stringify({
      name: '@mail/api',
      type: 'module',
      dependencies: { '@mail/inbox': 'workspace:*' },
    }),
    'api/send.ts':
      "import { enqueue } from '@mail/inbox'; export function send() { return enqueue(); }",
    'inbox/package.json': JSON.stringify({
      name: '@mail/inbox',
      type: 'module',
      exports: './store.ts',
    }),
    'inbox/store.ts': 'export function enqueue(){return 1;}',
  };
  const bindings = (revision: string, roots: string[], sources = files) => {
    const snapshot = compare(cache, { ...input(revision, sources), workspaceRoots: roots });
    return snapshot.records.filter((r) => r.kind === 'TargetBinding');
  };
  expect(bindings('linked', ['api', 'inbox'])).toHaveLength(1);
  expect(bindings('outside', ['api'])).toHaveLength(0);
  expect(cache.statistics.reused).toBe(2);
  expect(
    bindings('wrong path', ['api', 'inbox'], {
      ...files,
      'inbox/package.json': files['inbox/package.json'].replace('store', 'removed'),
    }),
  ).toHaveLength(0);
  expect(cache.statistics.reused).toBe(2);
  expect(bindings('back', ['api', 'inbox'])).toHaveLength(1);
});

it('uses the worker admission dependency with newly pinned bytes even on a revision-only change', async () => {
  const cache = new TypeScriptBodyCache();
  const components = await CanonicalExtractionComponents.load(process.cwd());
  const file =
    'export function other(text:string) { const key="🌿"; return text?.trim() || key; }\r\n';
  const build = (name: string) => {
    const data = input(name, { 'domain.ts': file });
    const { structure } = components.admission({ jena: 'unused', bodyCache: cache });
    const files = new Map(data.files.map((f) => [f.path, f.bytes]));
    const draft = structure(data.origin, files, data.startedAt, [...files.keys()], []);
    expect(draft.candidate()).toStrictEqual(new TypeScriptSirAnalysis().extract(data).candidate());
    return { draft, origin: data.origin, files };
  };
  const first = build('v1');
  const second = build('v2');
  expect(cache.statistics).toMatchObject({ reused: 1, built: 0 });
  expect(second.draft.candidate().snapshotId).not.toEqual(first.draft.candidate().snapshotId);
  const read = { read: (_: typeof first.origin, path: string) => first.files.get(path) };
  expect(() => second.draft.verifyEvidence(read, first.origin, [])).toThrow();
  expect(() => second.draft.verifyEvidence({ read: () => undefined }, second.origin, [])).toThrow();
  expect(first.draft.verifyEvidence(read, first.origin, [])).toBeGreaterThan(0);
  expect(second.draft.verifyEvidence(read, second.origin, [])).toBeGreaterThan(0);
});

it('indexes a deeply nested initializer outside the body without exhausting the call stack', () => {
  const files = {
    'main.ts': 'export class Invoice { rate=' + '1+'.repeat(3000) + '1; send(){return 1;} }',
  };
  const cache = new TypeScriptBodyCache();
  const first = input('first', files);
  const clean = new TypeScriptSirAnalysis().extract(first).candidate();
  expect(new TypeScriptSirAnalysis(cache).extract(first).candidate()).toStrictEqual(clean);
  compare(cache, input('second', files));
  expect(cache.statistics.reused).toBe(1);
});

it('keeps the previous complete generation if a later draft fails after body construction', () => {
  const cache = new TypeScriptBodyCache();
  const old = input('old', { 'stable.ts': unchanged });
  const producer = new TypeScriptSirAnalysis(cache);
  producer.extract(old);
  const prior = cache.statistics;
  const assembly = vi
    .spyOn(StructuralKnowledge.prototype, 'assemble')
    .mockImplementationOnce(() => {
      throw new Error('Rejected assembly');
    });
  try {
    expect(() => producer.extract(input('failed', { 'different.ts': unchanged }))).toThrow(
      'Rejected assembly',
    );
  } finally {
    assembly.mockRestore();
  }
  expect(cache.statistics).toBe(prior);
  compare(cache, old);
  expect(cache.statistics).toMatchObject({ reused: 1, built: 0 });
});

it('retains ordinals without source text, compiler objects or old evidence identifiers', () => {
  const cache = new TypeScriptBodyCache();
  const files = {
    'home.ts': `export function lookup(confidentialSource: string[]) {
    for(const entry of confidentialSource) {
      if(!entry) continue;
      switch(entry) {
        case 'confidentialTag': return confidentialSource.join(entry);
        default: break;
      }
    }
    return confidentialSource?.[0] ? "confidentialChoice" : "confidentialAlternative";
  }`,
  };
  const source = input('v1', files);
  const capture = vi.spyOn(BodyCapture.prototype, 'finish');
  try {
    new TypeScriptSirAnalysis(cache).extract(source);
    expect(cache.statistics.retained).toBe(1);
    const plan = JSON.stringify(capture.mock.results[0]?.value);
    expect(plan).not.toMatch(/confidential|urn:narys|sha256:|home\.ts/);
  } finally {
    capture.mockRestore();
  }
  compare(cache, input('v2', files));
  expect(cache.statistics.reused).toBe(1);
});

it('rebinds a shared call when one of two application contexts leaves the program', () => {
  const cache = new TypeScriptBodyCache();
  const files = {
    'reader.ts': `export interface Port { pull(): number }
    export class Reader {
      constructor(private readonly deps:{readonly port:Port}) {}
      read(){return this.deps.port.pull();}
    }`,
    'inbox.ts': `import { Reader } from './reader.js';
      class Inbox { pull(){return 1;} }
      export function live(){return new Reader({port:new Inbox()}).read();}`,
    'backup.ts': `import { Reader } from './reader.js';
      class Backup { pull(){return 2;} }
      export function replay(){return new Reader({port:new Backup()}).read();}`,
  };
  const callers = (revision: string, roots: string[]) => {
    const snapshot = compare(cache, {
      ...input(revision, files),
      projects: roots.map((path) => ({ rootFiles: [path], compilerOptions: { noLib: true } })),
    });
    const targets = snapshot.records.filter(
      (record) => record.kind === 'TargetBinding' && record.bindingLevel === 'implementation',
    );
    return snapshot.contexts
      .filter((context) => targets.some((target) => target.contextId === context.id))
      .flatMap((context) =>
        context.evidenceIds.map((id) => {
          const span = snapshot.records.find((record) => record.id === id);
          return span?.kind === 'SourceSpan' ? span.path : undefined;
        }),
      )
      .sort();
  };
  expect(callers('both', Object.keys(files))).toEqual(['backup.ts', 'inbox.ts']);
  expect(callers('one', ['reader.ts', 'inbox.ts'])).toEqual(['inbox.ts']);
  expect(cache.statistics.reused).toBeGreaterThan(0);
});
