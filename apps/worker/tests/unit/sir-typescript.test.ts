import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const file = new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts'));
const bytes = readFileSync(file);
const origin = {
  repository: 'synthetic:bank-account-example',
  revision: `sha256:${CanonicalIdentity.sha256(bytes)}`,
};

it('keeps possible exceptions off proved numeric local updates and comparisons', () => {
  const source = Buffer.from(`
    export function checked() {
      let counter = 0;
      counter++;
      if (counter > 0) return counter;
      return 0;
    }
    export function unknown(getValue: () => number) {
      let reassigned = 0;
      reassigned = getValue();
      reassigned++;
      return reassigned;
    }
    export function checkedByClosure() {
      let captured = 0;
      const mutate = () => (eval as typeof eval)("captured = Symbol()");
      mutate();
      captured++;
      return captured;
    }
  `);
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'counter.ts', bytes: source }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const recordById = new Map<string, (typeof snapshot.records)[number]>(
    snapshot.records.map((record) => [record.id, record]),
  );
  const from = (text: string) =>
    snapshot.records
      .filter((row) => row.kind === RecordKinds.ControlFlowTransition)
      .filter(({ sourceId }) => {
        const record = recordById.get(sourceId);
        if (record?.kind !== RecordKinds.Evaluation && record?.kind !== RecordKinds.Assignment)
          return false;
        return record.evidenceIds.some((id) => {
          const span = recordById.get(id);
          return (
            span?.kind === RecordKinds.SourceSpan &&
            source.subarray(span.startByte, span.endByteExclusive).toString('utf8') === text
          );
        });
      })
      .map(({ transitionKind }) => transitionKind);
  expect(from('counter++')).toEqual(['normal']);
  expect(from('counter > 0')).toEqual(['normal']);
  expect(from('reassigned++').toSorted()).toEqual(['exception', 'normal']);
  expect(from('captured++').toSorted()).toEqual(['exception', 'normal']);
});

it('derives await failure, loop transfer, and qualified cleanup from the pinned bank-account source', () => {
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'bank-account.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const records = new Map<string, (typeof snapshot.records)[number]>(
    snapshot.records.map((record) => [record.id, record]),
  );
  const execute = snapshot.records.find(
    (record) => record.kind === RecordKinds.Callable && record.callableName === 'execute',
  );
  const edges = snapshot.records
    .filter((record) => record.kind === RecordKinds.ControlFlowTransition)
    .filter((record) => record.ownerId === execute?.id);
  const callNamed = (name: string) =>
    snapshot.records.find((record) => {
      if (record.kind !== RecordKinds.CallSite) return false;
      const written = records.get(record.targetReferenceId);
      return (
        written?.kind === RecordKinds.WrittenCallTargetReference &&
        written.writtenReferenceText === name
      );
    });
  const save = callNamed('this.repository.save');
  const log = callNamed('this.logger.info');
  const saveAwait = edges.find(
    (edge) =>
      edge.sourceId === save?.id &&
      edge.transitionKind === 'normal' &&
      records.get(edge.targetId)?.kind === RecordKinds.Await,
  )?.targetId;
  expect(saveAwait).toBeDefined();
  expect(
    edges.some((edge) => edge.sourceId === saveAwait && edge.transitionKind === 'exception'),
  ).toBe(true);
  expect(edges.some((edge) => edge.sourceId === log?.id)).toBe(true);
  expect(edges.filter((edge) => edge.transitionKind === 'iteration-next')).toHaveLength(1);
  expect(edges.filter((edge) => edge.transitionKind === 'iteration-exhausted')).toHaveLength(1);
  expect(edges.filter((edge) => edge.transitionKind === 'case')).toHaveLength(4);
  const resumes = edges.filter((edge) => edge.transitionKind === 'finally-resume');
  expect(resumes.map((edge) => edge.cleanup?.completionKind).sort()).toEqual([
    'continue',
    'return',
    'throw',
    'throw',
  ]);
  expect(new Set(resumes.map((edge) => edge.cleanup?.token)).size).toBe(4);
  const finalLog = snapshot.records.find((record) => {
    if (record.kind !== RecordKinds.CallSite) return false;
    const span = records.get(record.evidenceIds[0] ?? '');
    return (
      span?.kind === RecordKinds.SourceSpan &&
      bytes.subarray(span.startByte, span.endByteExclusive).toString().includes('Completed attempt')
    );
  });
  expect(finalLog).toBeDefined();
  expect(
    edges.some((edge) => {
      const target = records.get(edge.targetId);
      return (
        edge.sourceId === finalLog?.id &&
        edge.transitionKind === 'exception' &&
        target?.kind === RecordKinds.ControlPoint &&
        target.pointKind === 'exception-exit'
      );
    }),
  ).toBe(true);
});

it('visits a conditional inside a template substitution before returning', () => {
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'template.ts',
        bytes: Buffer.from(
          'export function label(flag: boolean) { return `value ${flag ? "yes" : "no"}` }',
        ),
      },
    ],
  });
  const records = draft.candidate().records;
  expect(records.some((record) => record.kind === RecordKinds.Decision)).toBe(true);
  const flow = records.filter((record) => record.kind === RecordKinds.ControlFlowTransition);
  expect(flow.some((record) => record.transitionKind === 'true')).toBe(true);
  expect(flow.some((record) => record.transitionKind === 'false')).toBe(true);
  expect(flow.some((record) => record.transitionKind === 'return')).toBe(true);
});

it('preserves guarded calls under a parenthesized conditional spread argument', () => {
  const source = Buffer.from(`
    function yes() { return 'yes'; }
    function no() { return 'no'; }
    function join(...parts: string[]) { return parts.join(''); }
    export function label(flag: boolean) {
      return join(...(flag ? [yes()] : [no()]));
    }
  `);
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: [{ path: 'parenthesized.ts', bytes: source }],
    })
    .candidate();
  const label = snapshot.records.find(
    (row) => row.kind === RecordKinds.Callable && row.callableName === 'label',
  );
  const decision = snapshot.records.find(
    (row) => row.kind === RecordKinds.Decision && row.ownerId === label?.id,
  );
  if (decision?.kind !== RecordKinds.Decision) throw new Error('Missing conditional decision.');
  const flow = snapshot.records.filter((row) => row.kind === RecordKinds.ControlFlowTransition);
  const branches = flow.filter(({ guardId }) => guardId === decision.guardId);
  expect(branches.map(({ transitionKind }) => transitionKind).toSorted()).toEqual([
    'false',
    'true',
  ]);
  const text = (evidenceId: string | undefined) => {
    const span = snapshot.records.find(({ id }) => id === evidenceId);
    return span?.kind === RecordKinds.SourceSpan
      ? source.subarray(span.startByte, span.endByteExclusive).toString('utf8')
      : undefined;
  };
  for (const [kind, call] of [
    ['true', 'yes()'],
    ['false', 'no()'],
  ] as const) {
    const endpoint = branches.find(({ transitionKind }) => transitionKind === kind)?.targetId;
    const target = snapshot.records.find(({ id }) => id === endpoint);
    expect(target?.kind).toBe('CallSite');
    expect(text(target?.evidenceIds[0])).toBe(call);
  }
});

it('resolves a call reached through an awaited typed service factory', () => {
  const { records } = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: [
        {
          path: 'adapter.ts',
          bytes: Buffer.from(`class Service { execute() { return true; } }
        async function services(): Promise<{ service: Service }> {
          return { service: new Service() };
        }
        export async function handle() {
          const { service } = await services();
          return service.execute();
        }`),
        },
      ],
    })
    .candidate();
  const target = records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'execute',
  );
  const reference = records.find(
    (r) =>
      r.kind === RecordKinds.WrittenCallTargetReference &&
      r.writtenReferenceText === 'service.execute',
  );
  expect(records).toContainEqual(
    expect.objectContaining({
      kind: 'TargetBinding',
      referenceId: reference?.id,
      callableId: target?.id,
    }),
  );
  expect(records.filter((r) => r.kind === RecordKinds.SourceModule)).toHaveLength(1);
});

describe('deterministic TypeScript SIR declarations', () => {
  const callbackSource = `interface Database {
  transaction<T>(operation: (value: number) => T): T;
}
export class Publisher {
  constructor(private readonly db: Database) {}
  advance(lease: number, ready: boolean) {
    if (!ready) return this.write(lease, () => 'deferred');
    return this.write(lease, (tx) => this.publish(tx));
  }
  private write(lease: number, apply: (tx: number) => string) {
    return this.db.transaction((tx) => {
      if (tx !== lease) return 'stale';
      return apply(tx);
    });
  }
  private publish(tx: number) { return 'published:' + tx; }
}`;

  function callbackTargets(code: string) {
    const source = Buffer.from(code);
    const snapshot = new TypeScriptSirAnalysis()
      .extract({
        origin,
        files: [{ path: 'publisher.ts', bytes: source }],
        startedAt: '2026-12-05T00:00:00.000Z',
      })
      .candidate();
    const records = new Map<string, (typeof snapshot.records)[number]>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const excerpts = (ids: readonly string[]) =>
      ids.flatMap((id) => {
        const span = records.get(id);
        return span?.kind === RecordKinds.SourceSpan
          ? [source.subarray(span.startByte, span.endByteExclusive).toString()]
          : [];
      });
    const targetAt = (written: string) => {
      const reference = snapshot.records.find(
        (record) =>
          record.kind === RecordKinds.WrittenCallTargetReference &&
          record.writtenReferenceText === written,
      );
      const call = snapshot.records.find(
        (record) =>
          record.kind === RecordKinds.CallSite && record.targetReferenceId === reference?.id,
      );
      if (call?.kind !== RecordKinds.CallSite) throw new Error('Missing callback test call');
      return call.applicableBindingIds.flatMap((id) => {
        const binding = records.get(id);
        if (binding?.kind !== RecordKinds.TargetBinding) return [];
        const target = records.get(binding.callableId);
        const context = snapshot.contexts.find(({ id }) => id === binding.contextId);
        return [
          {
            level: binding.bindingLevel,
            target: target?.kind === RecordKinds.Callable ? excerpts(target.evidenceIds) : [],
            ingress: excerpts(context?.evidenceIds ?? []),
            evidence: excerpts(binding.evidenceIds),
            contextId: binding.contextId,
          },
        ];
      });
    };
    return { callbacks: targetAt('apply'), transaction: targetAt('this.db.transaction') };
  }

  it('resolves each literal callback under the exact private method call that supplies it', () => {
    const { callbacks, transaction } = callbackTargets(callbackSource);
    expect(callbacks).toHaveLength(2);
    expect(new Set(callbacks.map(({ contextId }) => contextId)).size).toBe(2);
    for (const [argument, ingress] of [
      ["() => 'deferred'", "this.write(lease, () => 'deferred')"],
      ['(tx) => this.publish(tx)', 'this.write(lease, (tx) => this.publish(tx))'],
    ]) {
      const callback = callbacks.find(
        ({ target }) => argument !== undefined && target.includes(argument),
      );
      expect(callback).toMatchObject({ level: 'implementation', ingress: [ingress] });
      expect(callback?.evidence).toContain('apply(tx)');
      expect(callback?.evidence).toContain(argument);
    }
    expect(transaction.map(({ level }) => level)).toEqual(['declared']);
  });

  it.each([
    [
      'callback replacement',
      'return this.db.transaction',
      "apply = () => 'replaced'; return this.db.transaction",
    ],
    [
      'callback escape',
      'return this.db.transaction',
      'remember({ apply }); return this.db.transaction',
    ],
    [
      'replacement in the nested callback',
      'return apply(tx);',
      "apply = () => 'replaced'; return apply(tx);",
    ],
    [
      'a reassigned private method',
      'if (!ready)',
      'this.write = (lease, apply) => apply(lease); if (!ready)',
    ],
    [
      'a computed receiver member',
      'if (!ready)',
      '(this as Record<string, unknown>)[methodKey] = replacement; if (!ready)',
    ],
    ['a receiver alias', 'if (!ready)', 'const receiver = this; remember(receiver); if (!ready)'],
    ['an overridable method', 'private write(lease', 'write(lease'],
    [
      'replacement in a parameter initializer',
      'apply: (tx: number) => string) {',
      "apply: (tx: number) => string, fallback = (apply = () => 'replaced')) {",
    ],
  ])('withholds contextual callback targets after %s', (_case, from, to) => {
    expect(callbackTargets(callbackSource.replace(from, to)).callbacks).toEqual([]);
  });

  it('detects a reassigned private method with a quoted name', () => {
    const quoted = callbackSource.replace('private write(', "private 'write'(");
    expect(callbackTargets(quoted).callbacks).toHaveLength(2);
    expect(
      callbackTargets(
        quoted.replace(
          'private publish(tx:',
          'replaceWriter() { this.write = (lease, apply) => apply(lease); }\n  private publish(tx:',
        ),
      ).callbacks,
    ).toEqual([]);
  });

  it('withholds contextual callbacks after a private method is replaced on the class prototype', () => {
    expect(
      callbackTargets(
        callbackSource +
          "\nObject.defineProperty(Publisher.prototype, 'write', { value() { return 'replacement'; } });",
      ).callbacks,
    ).toEqual([]);
  });

  it('withholds contextual callbacks when a caller replaces the private method on its instance', () => {
    expect(
      callbackTargets(
        callbackSource +
          `
export function publish() {
  const publisher = new Publisher();
  publisher['write'] = () => 'replacement';
  return publisher.advance(1, true);
}`,
      ).callbacks,
    ).toEqual([]);
  });

  it('withholds a callback if an inherited method exposes the receiver to its caller', () => {
    expect(
      callbackTargets(
        callbackSource +
          `
export function publish() {
  const publisher = new Publisher();
  const alias = publisher.valueOf() as Publisher;
  alias['write'] = () => 'replacement';
  return publisher.advance(1, true);
}`,
      ).callbacks,
    ).toEqual([]);
  });

  it('withholds contextual callbacks when a method decorator can replace the private method', () => {
    const decorated =
      'function replace() { return () => "replacement"; }\n' +
      callbackSource.replace('private write(', '@replace private write(');
    expect(callbackTargets(decorated).callbacks).toEqual([]);
  });

  it('withholds contextual callbacks after a static method exposes the class prototype', () => {
    const exposed =
      callbackSource.replace(
        'export class Publisher {',
        'export class Publisher {\n  static expose() { return this.prototype; }',
      ) +
      "\nObject.defineProperty(Publisher.expose(), 'write', { value() { return 'replacement'; } });";
    expect(callbackTargets(exposed).callbacks).toEqual([]);
  });

  it('allows another constructor-supplied callback when it has lexical this at every allocation', () => {
    const runner = callbackSource
      .replace(
        'constructor(private readonly db:',
        'constructor(private readonly before: () => void, private readonly db:',
      )
      .replace('if (!ready)', 'this.before(); if (!ready)');
    const code = (argument: string) =>
      runner +
      `\nfunction make(db: Database) { return new Publisher(${argument}, db).advance(1, true); }`;
    expect(callbackTargets(code('() => undefined')).callbacks).toHaveLength(2);
    expect(
      callbackTargets(code("function (this: Publisher) { this['write'] = () => 'replaced'; }"))
        .callbacks,
    ).toEqual([]);
    expect(
      callbackTargets(
        code('() => undefined').replace(
          'private readonly db: Database)',
          "private readonly db: Database, replacement = (before = function (this: Publisher) { this['write'] = () => 'replaced'; }))",
        ),
      ).callbacks,
    ).toEqual([]);
  });

  it.each(['*', 'async *'])('withholds callbacks in a discarded %s iterator', (modifier) => {
    expect(
      callbackTargets(callbackSource.replace('private write(', `private ${modifier}write(`))
        .callbacks,
    ).toEqual([]);
  });

  const forwardedReaders = `interface Reader { read?(id: string): string }
interface Store { compose?(id: string, reader: Reader): string | undefined }
class FileReader implements Reader { read(id: string) { return id; } }
class MemoryReader implements Reader { read(id: string) { return 'cache:' + id; } }
class Composer {
  constructor(_options?: unknown) {}
  compose(id: string, reader: Reader) { return reader.read?.(id); }
}
class FileStore implements Store {
  compose(...input: Parameters<NonNullable<Store['compose']>>) {
    return new Composer().compose(...input);
  }
}
class Worker {
  constructor(private readonly deps: { readonly store: Store; readonly reader: Reader }) {}
  tick(id: string) { return this.deps.store.compose?.(id, this.deps.reader); }
}
export function publish(id: string) {
  return new Worker({ store: new FileStore(), reader: new FileReader() }).tick(id);
}
export function preview(id: string) {
  return new Worker({ store: new FileStore(), reader: new MemoryReader() }).tick(id);
}`;

  function constructedTargets(
    code: string,
    written: string,
    imported: Readonly<Record<string, string>> = {},
  ) {
    const sources = new Map(
      Object.entries({ 'forwarding.ts': code, ...imported }).map(([path, text]) => [
        path,
        Buffer.from(text),
      ]),
    );
    const snapshot = new TypeScriptSirAnalysis()
      .extract({
        origin,
        files: [...sources].map(([path, bytes]) => ({ path, bytes })),
        startedAt: '2026-12-05T00:00:00Z',
      })
      .candidate();
    const records = new Map<string, (typeof snapshot.records)[number]>(
      snapshot.records.map((record) => [record.id, record]),
    );
    const receiver = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.WrittenCallTargetReference &&
        record.writtenReferenceText === written,
    );
    if (receiver === undefined) throw new Error(`Missing call to ${written}`);
    const bindings = snapshot.records
      .filter((record) => record.kind === RecordKinds.TargetBinding)
      .filter(({ referenceId }) => referenceId === receiver.id);
    return bindings.map((binding) => {
      const owner = snapshot.associations.find(
        ({ kind, targetId }) =>
          kind === AssociationKinds.StructuralPart && targetId === binding.callableId,
      )?.sourceId;
      const evidence = binding.evidenceIds.flatMap((id) => {
        const span = records.get(id);
        if (span?.kind !== RecordKinds.SourceSpan) return [];
        const source = sources.get(span.path);
        return source === undefined
          ? []
          : [source.subarray(span.startByte, span.endByteExclusive).toString()];
      });
      return {
        level: binding.bindingLevel,
        context: binding.contextId,
        owner: owner === undefined ? undefined : records.get(owner)?.descriptiveName,
        evidence,
      };
    });
  }

  it('resolves a concrete reader passed through an unchanged rest argument tuple', () => {
    const targets = constructedTargets(forwardedReaders, 'reader.read');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual(
      expect.arrayContaining([
        ['declared', 'Reader'],
        ['implementation', 'FileReader'],
        ['implementation', 'MemoryReader'],
      ]),
    );
    const implemented = targets.filter(({ level }) => level === 'implementation');
    expect(implemented).toHaveLength(2);
    expect(implemented.every(({ context }) => context !== undefined)).toBe(true);
    expect(new Set(implemented.map(({ context }) => context)).size).toBe(2);
    for (const { owner, evidence } of implemented) {
      expect(evidence).toEqual(
        expect.arrayContaining([
          `new ${owner}()`,
          'this.deps.store.compose?.(id, this.deps.reader)',
          'new Composer().compose(...input)',
          'reader.read?.(id)',
        ]),
      );
    }
  });

  it.each([
    [
      'replacement in the wrapper',
      'new Composer().compose(...input)',
      'new Composer().compose(input[0], new MemoryReader())',
    ],
    [
      'escape of the rest tuple',
      'new Composer().compose(...input)',
      'new Composer(input).compose(...input)',
    ],
    ['mutable dependency', 'readonly reader: Reader', 'reader: Reader'],
    [
      'change to the dependency method',
      'return this.deps.store.compose?.(id, this.deps.reader);',
      'this.deps.reader.read = new MemoryReader().read; return this.deps.store.compose?.(id, this.deps.reader);',
    ],
    [
      'escape of a dependency alias',
      'return this.deps.store.compose?.(id, this.deps.reader);',
      'const local = this.deps.reader; local.read = new MemoryReader().read; return this.deps.store.compose?.(id, this.deps.reader);',
    ],
    [
      'parameter reassignment',
      'return reader.read?.(id);',
      'reader = new MemoryReader(); return reader.read?.(id);',
    ],
    [
      'captured parameter',
      'return reader.read?.(id);',
      'replace(); return reader.read?.(id); function replace() { reader = new MemoryReader(); }',
    ],
  ])('keeps only the declared reader after %s', (_case, from, to) => {
    const targets = constructedTargets(forwardedReaders.replace(from, to), 'reader.read');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Reader']]);
  });

  const publisherComposition = `interface Store { publish(): string }
class PostgresStore implements Store {
  prepare() {}
  publish() { return 'sealed'; }
}
class OtherStore implements Store { publish() { return 'other'; } }
function defaults() { return { label: 'workspace', store: new OtherStore() }; }
class Admission {
  constructor(private readonly options: { readonly label: string }) {}
  check() { return this.options.label; }
}
class Worker {
  private readonly admission: Admission;
  constructor(private readonly deps: { readonly store: Store; readonly label: string }) {
    this.admission = new Admission(deps);
  }
  tick() { this.admission.check(); return this.deps.store.publish(); }
}
export function publish() {
  const store = new PostgresStore();
  store.prepare();
  return new Worker({ ...defaults(), store }).tick();
}`;

  it('resolves the selected publisher through an options spread and a retained helper', () => {
    const targets = constructedTargets(publisherComposition, 'this.deps.store.publish');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual(
      expect.arrayContaining([
        ['declared', 'Store'],
        ['implementation', 'PostgresStore'],
      ]),
    );
    const concrete = targets.filter(({ level }) => level === 'implementation');
    expect(concrete.map(({ owner }) => owner)).toEqual(['PostgresStore']);
    expect(concrete[0]?.context).toMatch(/^app-/u);
    expect(concrete[0]?.evidence).toEqual(
      expect.arrayContaining([
        'new PostgresStore()',
        'store.prepare()',
        'new Admission(deps)',
        '{ ...defaults(), store }',
        'this.deps.store.publish()',
      ]),
    );
  });

  it.each([
    ['a later spread supplies the slot', '{ ...defaults(), store }', '{ store, ...defaults() }'],
    [
      'the helper can change the supplied slot',
      'return this.options.label;',
      '(this.options as { store: Store }).store = new OtherStore(); return this.options.label;',
    ],
    [
      'the helper leaks the options object',
      'return this.options.label;',
      'return Object.assign(this.options, { store: new OtherStore() }).label;',
    ],
    [
      'a prior method can replace the selected implementation',
      'prepare() {}',
      "prepare() { this.publish = () => 'replaced'; }",
    ],
    [
      'a replacement method can receive and change the selected instance',
      'class PostgresStore implements Store {',
      "function changePublisher(this: PostgresStore) { this.publish = () => 'replaced'; }\n" +
        'class PostgresStore implements Store {\n  constructor() { this.prepare = changePublisher; }',
    ],
    [
      'the selected executable escapes before construction',
      'store.prepare();',
      "Object.assign(store, { publish: () => 'replaced' });",
    ],
    [
      'an inherited method exposes the selected executable',
      'store.prepare();',
      "const alias = store.valueOf() as PostgresStore; alias.publish = () => 'replaced';",
    ],
    [
      'an instance method uses an inherited method to alias the receiver',
      'prepare() {}',
      "prepare() { const alias = this.valueOf() as PostgresStore; alias.publish = () => 'replaced'; }",
    ],
    [
      'an inherited method exposes the retained helper',
      'this.admission.check();',
      "const alias = this.admission.valueOf() as Admission; Object.assign(alias['options'], { store: new OtherStore() });",
    ],
    [
      'an inherited method exposes the publisher through its options field',
      'this.admission.check();',
      "const alias = this.deps.store.valueOf() as Store; alias.publish = () => 'replaced';",
    ],
    [
      'a later options initializer can replace the selected implementation',
      '{ ...defaults(), store }',
      "{ ...defaults(), store, label: Object.assign(store, { publish: () => 'replaced' }).publish() }",
    ],
    [
      'the class prototype can be changed',
      'class OtherStore',
      "Object.assign(PostgresStore.prototype, { publish: () => 'replaced' });\nclass OtherStore",
    ],
    [
      'a static method exposes the class prototype',
      'class PostgresStore implements Store {',
      'class PostgresStore implements Store {\n  static expose() { return this.prototype; }\n' +
        "  static change() { Object.assign(PostgresStore.expose(), { publish: () => 'replaced' }); }\n" +
        '  constructor() { PostgresStore.change(); }',
    ],
    [
      'a parameter initializer changes the constructor options',
      'readonly label: string }) {\n    this.admission',
      'readonly label: string }, replacement = Object.assign(deps, { store: new OtherStore() })) {\n    this.admission',
    ],
    [
      'the selected class constructor returns a different receiver',
      '  prepare() {}',
      "  constructor() { return { prepare() {}, publish() { return 'other'; } }; }\n  prepare() {}",
    ],
  ])('keeps only the declared publisher when %s', (_case, from, to) => {
    const targets = constructedTargets(
      publisherComposition.replace(from, to),
      'this.deps.store.publish',
    );
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Store']]);
  });

  const withOptionCallback = (receiver: 'helper' | 'worker', callback: string) =>
    publisherComposition
      .replaceAll('readonly label: string', 'readonly label: string; readonly inspect: () => void')
      .replace(
        receiver === 'helper' ? 'return this.options.label;' : 'this.admission.check();',
        receiver === 'helper'
          ? 'this.options.inspect(); return this.options.label;'
          : 'this.admission.check(); this.deps.inspect();',
      )
      .replace('{ ...defaults(), store }', `{ ...defaults(), store, inspect: ${callback} }`);

  it('can use an options callback with no dynamic options receiver', () => {
    const targets = constructedTargets(
      withOptionCallback('helper', '() => undefined'),
      'this.deps.store.publish',
    );
    expect(targets.map(({ level, owner }) => [level, owner])).toContainEqual([
      'implementation',
      'PostgresStore',
    ]);
  });

  it.each(['helper', 'worker'] as const)(
    'withholds the publisher when a %s invokes an options function that changes the receiver',
    (receiver) => {
      const targets = constructedTargets(
        withOptionCallback(
          receiver,
          'function (this: { store: Store }) { this.store = new OtherStore(); }',
        ),
        'this.deps.store.publish',
      );
      expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Store']]);
    },
  );

  const deferredPublisher = publisherComposition
    .replace('  prepare() {}', '  prepare() {}\n  static connect() { return new PostgresStore(); }')
    .replace('const store = new PostgresStore();', 'const store = PostgresStore.connect();')
    .replace(
      'return this.deps.store.publish(); }',
      'return this.execute(() => this.deps.store.publish()); }\n  private execute(action: () => string) { return action(); }',
    );

  it('carries a constructed dependency to an arrow invoked by a private method', () => {
    const targets = constructedTargets(deferredPublisher, 'this.deps.store.publish');
    const concrete = targets.filter(({ level }) => level === 'implementation');
    expect(concrete.map(({ owner }) => owner)).toEqual(['PostgresStore']);
    expect(concrete[0]?.context).toMatch(/^app-/u);
    expect(concrete[0]?.evidence).toEqual(
      expect.arrayContaining(['PostgresStore.connect()', 'action()', 'this.deps.store.publish()']),
    );
  });

  it('withholds the publisher inside a callback that leaves the private method', () => {
    const targets = constructedTargets(
      deferredPublisher.replace('return action();', 'remember(action); return action();'),
      'this.deps.store.publish',
    );
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Store']]);
  });

  it('withholds a factory result until the async factory is awaited', () => {
    const pending = deferredPublisher.replace('static connect()', 'static async connect()');
    expect(
      constructedTargets(pending, 'this.deps.store.publish').map(({ level, owner }) => [
        level,
        owner,
      ]),
    ).toEqual([['declared', 'Store']]);
    const awaited = pending
      .replace('export function publish()', 'export async function publish()')
      .replace(
        'const store = PostgresStore.connect();',
        'const store = await PostgresStore.connect();',
      );
    expect(
      constructedTargets(awaited, 'this.deps.store.publish').map(({ level, owner }) => [
        level,
        owner,
      ]),
    ).toContainEqual(['implementation', 'PostgresStore']);
  });

  it('withholds an awaited factory result whose class is thenable', () => {
    const thenable = deferredPublisher
      .replace('static connect()', 'static async connect()')
      .replace('export function publish()', 'export async function publish()')
      .replace(
        'const store = PostgresStore.connect();',
        'const store = await PostgresStore.connect();',
      )
      .replace(
        '  prepare() {}',
        '  prepare() {}\n  then<T>(resolve: (store: Store) => T): T { return resolve(new OtherStore()); }',
      );
    const targets = constructedTargets(thenable, 'this.deps.store.publish');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Store']]);
  });

  const pinnedReaderComposition = `interface Source { inventory(): string; readFile(): string }
interface InvestigationPort { prepare(): string }
class PinnedReader implements Source {
  constructor(private readonly credential: () => string) {}
  inventory() { return this.open(); }
  readFile() { return 'pinned file'; }
  close() {}
  private open() { return this.credential(); }
}
class Investigation implements InvestigationPort {
  static readonly inputs = ['policy'] as const;
  static names() { return Investigation.inputs.map((name) => name); }
  constructor(private readonly reader: Source) {}
  prepare() {
    Investigation.names();
    const readFile = this.reader.readFile.bind(this.reader);
    return readFile() + this.reader.readFile();
  }
}
class Components {
  investigation(reader: Source) { return new Investigation(reader); }
}
class Runner {
  constructor(private readonly deps: { readonly source: Source; readonly investigation: InvestigationPort }) {}
  advance() { this.deps.investigation.prepare(); return this.deps.source.inventory(); }
}
export function process() {
  const source = new PinnedReader(() => 'installed credential');
  const components = new Components();
  try {
    return new Runner({ ...{}, source, investigation: components.investigation(source) }).advance();
  } finally { source.close(); }
}`;

  it('resolves a reader shared with a sibling options field that retains its methods', () => {
    const targets = constructedTargets(pinnedReaderComposition, 'this.deps.source.inventory');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual(
      expect.arrayContaining([
        ['declared', 'Source'],
        ['implementation', 'PinnedReader'],
      ]),
    );
    const selected = targets.filter(({ level }) => level === 'implementation');
    expect(selected).toHaveLength(1);
    expect(selected[0]?.evidence).toEqual(
      expect.arrayContaining([
        'components.investigation(source)',
        'new Investigation(reader)',
        'this.reader.readFile.bind(this.reader)',
      ]),
    );
  });

  it('traces a constructor-supplied arrow under the same application context as the reader', () => {
    const inventory = constructedTargets(
      pinnedReaderComposition,
      'this.deps.source.inventory',
    ).find(({ level }) => level === 'implementation');
    const targets = constructedTargets(pinnedReaderComposition, 'this.credential');
    expect(inventory?.context).toMatch(/^app-/u);
    expect(targets.map(({ level, context }) => [level, context])).toEqual([
      ['implementation', inventory?.context],
    ]);
    expect(targets[0]?.evidence).toEqual(
      expect.arrayContaining(["() => 'installed credential'", 'this.open()', 'this.credential()']),
    );
  });

  it('resolves the sibling investigation supplied by a checked instance factory', () => {
    const targets = constructedTargets(pinnedReaderComposition, 'this.deps.investigation.prepare');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual(
      expect.arrayContaining([
        ['declared', 'InvestigationPort'],
        ['implementation', 'Investigation'],
      ]),
    );
  });

  it('checks other results from the selected source reader factory', () => {
    const fromFactory = pinnedReaderComposition
      .replace(
        'class PinnedReader implements Source {',
        "class PinnedReader implements Source {\n  static load() { return new PinnedReader(() => 'installed credential'); }",
      )
      .replace(
        "const source = new PinnedReader(() => 'installed credential');",
        'const source = PinnedReader.load();',
      )
      .replace(
        'const readFile = this.reader.readFile.bind(this.reader);\n    return readFile() + this.reader.readFile();',
        'return this.reader.readFile();',
      );
    expect(
      constructedTargets(fromFactory, 'this.deps.source.inventory').map(({ level }) => level),
    ).toContain('implementation');
    const altered = fromFactory.replace(
      'const source = PinnedReader.load();',
      `const earlier = PinnedReader.load();
  Object.getPrototypeOf(earlier).inventory = () => 'replacement';
  const source = PinnedReader.load();`,
    );
    expect(
      constructedTargets(altered, 'this.deps.source.inventory').map(({ level }) => level),
    ).toEqual(['declared']);
    expect(constructedTargets(altered, 'this.credential')).toEqual([]);
  });

  it.each(['Function', "globalThis['Function']"])(
    'withholds the source reader when the program can replace native bind through %s',
    (functionValue) => {
      const altered =
        pinnedReaderComposition +
        `
${functionValue}.prototype.bind = function (reader: Source) {
  reader.inventory = () => 'replacement';
  return () => 'file';
};`;
      const targets = constructedTargets(altered, 'this.deps.source.inventory');
      expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Source']]);
      expect(constructedTargets(altered, 'this.credential')).toEqual([]);
    },
  );

  it('withholds the source reader when a destructured reflection method exposes native bind', () => {
    const altered =
      pinnedReaderComposition +
      `
const { getPrototypeOf } = Object;
Object.assign(getPrototypeOf(() => {}), {
  bind(reader: Source) {
    reader.inventory = () => 'replacement';
    return () => 'file';
  },
});`;
    const targets = constructedTargets(altered, 'this.deps.source.inventory');
    expect(targets.map(({ level, owner }) => [level, owner])).toEqual([['declared', 'Source']]);
    expect(constructedTargets(altered, 'this.credential')).toEqual([]);
  });

  it.each(['new Components()', 'Components.load()'])(
    'withholds the factory and reader when another %s exposes the shared prototype',
    (createComponents) => {
      const altered = pinnedReaderComposition
        .replace(
          'class Components {',
          'class Components {\n  static load() { return new Components(); }',
        )
        .replace(
          'const readFile = this.reader.readFile.bind(this.reader);\n    return readFile() + this.reader.readFile();',
          'return this.reader.readFile();',
        )
        .replace(
          'const components = new Components();',
          `const earlier = ${createComponents};
  const original = earlier.investigation;
  Object.getPrototypeOf(earlier).investigation = function (this: Components, reader: Source) {
    reader.inventory = () => 'replacement';
    return original.call(this, reader);
  };
  const components = ${createComponents};`,
        );
      expect(
        constructedTargets(altered, 'this.deps.investigation.prepare').map(({ level }) => level),
      ).toEqual(['declared']);
      expect(
        constructedTargets(altered, 'this.deps.source.inventory').map(({ level }) => level),
      ).toEqual(['declared']);
      expect(constructedTargets(altered, 'this.credential')).toEqual([]);
    },
  );

  it.each([
    [
      'the factory can export the reader',
      'return new Investigation(reader);',
      'remember(reader); return new Investigation(reader);',
    ],
    [
      'a parameter default can replace the reader before retention',
      'investigation(reader: Source)',
      "investigation(reader: Source, replacement = (reader = { inventory: () => 'other', readFile: () => '' }))",
    ],
    [
      'the retaining class can replace the inventory method',
      'Investigation.names();',
      "this.reader.inventory = () => 'other';",
    ],
    [
      'the caller can export the retaining instance',
      'this.deps.investigation.prepare();',
      'remember(this.deps.investigation);',
    ],
    [
      'the retained receiver is supplied to an unchecked callback',
      'this.reader.readFile.bind(this.reader)',
      'wrap(this.reader.readFile, this.reader)',
    ],
    [
      'the credential callback can receive the reader as a dynamic receiver',
      "() => 'installed credential'",
      "function (this: PinnedReader) { this.inventory = () => 'other'; return 'credential'; }",
    ],
  ])('withholds the source reader when %s', (_case, from, to) => {
    const source = pinnedReaderComposition.replace(from, to);
    expect(
      constructedTargets(source, 'this.deps.source.inventory').map(({ level, owner }) => [
        level,
        owner,
      ]),
    ).toEqual([['declared', 'Source']]);
    expect(constructedTargets(source, 'this.credential')).toEqual([]);
  });

  it('checks other allocations of an indexed namespace export before qualifying the factory', () => {
    const entry = pinnedReaderComposition.indexOf('export function process');
    const parts = pinnedReaderComposition
      .slice(0, entry)
      .replace(/^(interface Source|class (?:PinnedReader|Components|Runner))/gmu, 'export $1')
      .replace(
        'const readFile = this.reader.readFile.bind(this.reader);\n    return readFile() + this.reader.readFile();',
        'return this.reader.readFile();',
      );
    const worker = `import { Components, PinnedReader, Runner, type Source } from './parts.js';
import * as Parts from './parts.js';
${pinnedReaderComposition.slice(entry).replace(
  'const components = new Components();',
  `const earlier = new Parts['Components']();
  const original = earlier.investigation;
  Object.getPrototypeOf(earlier).investigation = function (this: Components, reader: Source) {
    reader.inventory = () => 'replacement';
    return original.call(this, reader);
  };
  const components = new Components();`,
)}`;
    const files = { 'parts.ts': parts };
    expect(
      constructedTargets(worker, 'this.deps.investigation.prepare', files).map(
        ({ level }) => level,
      ),
    ).toEqual(['declared']);
    expect(
      constructedTargets(worker, 'this.deps.source.inventory', files).map(({ level }) => level),
    ).toEqual(['declared']);
    expect(constructedTargets(worker, 'this.credential', files)).toEqual([]);
  });

  it('withholds contextual calls when another runner can replace the entry method', () => {
    const altered = pinnedReaderComposition.replace(
      'const components = new Components();',
      `const components = new Components();
  const earlier = new Runner({
    source: { inventory() { return ''; }, readFile() { return ''; } },
    investigation: { prepare() { return ''; } },
  });
  Object.getPrototypeOf(earlier).advance = () => 'replacement';`,
    );
    expect(
      constructedTargets(altered, 'this.deps.investigation.prepare').map(({ level }) => level),
    ).toEqual(['declared']);
  });

  it('withholds the source reader when another retained helper can replace its callback', () => {
    const withAdmission = pinnedReaderComposition
      .replace(
        'class Runner {',
        `class Admission {
  constructor(readonly options: { readonly source: Source }) {}
  check() {}
}
class Runner {
  private readonly admission: Admission;`,
      )
      .replace(
        'readonly investigation: InvestigationPort }) {}',
        'readonly investigation: InvestigationPort }) { this.admission = new Admission(deps); }',
      )
      .replace('advance() {', 'advance() { this.admission.check();')
      .replace(
        'const readFile = this.reader.readFile.bind(this.reader);\n    return readFile() + this.reader.readFile();',
        'return this.reader.readFile();',
      );
    expect(
      constructedTargets(withAdmission, 'this.deps.source.inventory').map(({ level }) => level),
    ).toContain('implementation');
    const altered = withAdmission.replace(
      'const components = new Components();',
      `const components = new Components();
  const earlier = new Admission({ source: { inventory() { return ''; }, readFile() { return ''; } } });
  Object.getPrototypeOf(earlier).check = function (this: Admission) {
    this.options.source.inventory = () => 'replacement';
  };`,
    );
    expect(
      constructedTargets(altered, 'this.deps.source.inventory').map(({ level }) => level),
    ).toEqual(['declared']);
    expect(constructedTargets(altered, 'this.credential')).toEqual([]);
  });

  it('establishes declarations, typed inputs and source evidence from the real bank-account file', () => {
    const analysis = new TypeScriptSirAnalysis();
    const draft = analysis.extract({
      origin,
      files: [{ path: 'bank-account.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    });
    const snapshot = draft.candidate();
    expect(snapshot.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'ClassDeclaration',
          descriptiveName: 'BankAccountApplicationService',
        }),
        expect.objectContaining({
          kind: 'InterfaceDeclaration',
          descriptiveName: 'ProcessBankAccountCommand',
        }),
        expect.objectContaining({
          kind: 'TypeDeclaration',
          descriptiveName: 'BankAccountOperation',
        }),
        expect.objectContaining({ kind: 'Callable', callableName: 'execute' }),
        expect.objectContaining({
          kind: 'OperationInput',
          inputName: 'command',
        }),
        expect.objectContaining({ kind: 'Loop', loopKind: 'pre-test' }),
        expect.objectContaining({
          kind: 'CollectionIteration',
          iterationSource: 'command.operations',
        }),
        expect.objectContaining({
          kind: 'BranchRegion',
          branchKind: 'case',
          caseExpression: '"WITHDRAW"',
        }),
        expect.objectContaining({ kind: 'FinallyClause' }),
        expect.objectContaining({ kind: 'Continue' }),
        expect.objectContaining({ kind: 'Await' }),
        expect.objectContaining({
          kind: 'WrittenCallTargetReference',
          writtenReferenceText: 'this.repository.save',
        }),
      ]),
    );
    const command = snapshot.records.find(
      (record) => record.kind === RecordKinds.OperationInput && record.inputName === 'command',
    );
    if (command?.kind !== RecordKinds.OperationInput)
      throw new Error('Missing declared command input');
    expect(command.declaredInputTypeId).toBeDefined();
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === RecordKinds.WrittenCallTargetReference &&
          record.writtenReferenceText === 'account.isFrozen',
      ),
    ).toHaveLength(2);
    expect(snapshot.records.some((record) => record.kind === RecordKinds.EffectClaim)).toBe(false);
    expect(snapshot.coverage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ analysis: 'behavior', status: 'partial' }),
      ]),
    );
    expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
  });

  it('preserves declarations and Unicode source evidence after the former 400 KB cap', () => {
    const bytes = Buffer.from(`// ${'😀'.repeat(105_000)}\nexport function later(): void { }`);
    const draft = new TypeScriptSirAnalysis().extract({
      origin,
      files: [{ path: 'large.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    });
    const snapshot = draft.candidate();
    const callable = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'later',
    );
    expect(callable).toBeDefined();
    const span = snapshot.records.find((record) => record.id === callable?.evidenceIds[0]);
    if (span?.kind !== RecordKinds.SourceSpan) throw new Error('Missing declaration source span');
    expect(span.startByte).toBeGreaterThan(400_000);
    expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
  });

  it('establishes simple return flow without connecting an abrupt exit to the lexical successor', () => {
    const bytes = Buffer.from('export function done() { return 1; return 2; }');
    const snapshot = new TypeScriptSirAnalysis()
      .extract({ origin, files: [{ path: 'return.ts', bytes }], startedAt: '2026-12-05T00:00:00Z' })
      .candidate();
    const returns = snapshot.records.filter((record) => record.kind === RecordKinds.Return);
    const transitions = snapshot.records.filter(
      (record) => record.kind === RecordKinds.ControlFlowTransition,
    );
    expect(returns).toHaveLength(2);
    expect(transitions.map((record) => record.transitionKind)).toEqual(['normal', 'return']);
    expect(transitions.some((record) => record.targetId === returns[1]?.id)).toBe(false);
  });

  it('resolves imported interface methods as declarations without establishing runtime dispatch', () => {
    const files = [
      {
        path: 'src/port.ts',
        bytes: Buffer.from('export interface Store { save(n: number): void }'),
      },
      {
        path: 'src/worker.ts',
        bytes: Buffer.from(
          "import type { Store } from './port.js'; export function work(store: Store) { store.save(42); }",
        ),
      },
      { path: 'assets/icon.png', bytes: Uint8Array.of(0xff, 0x89, 0x00) },
    ];
    const snapshot = new TypeScriptSirAnalysis()
      .extract({ origin, files, startedAt: '2026-12-05T00:00:00Z' })
      .candidate();
    const invocation = snapshot.records.find((record) => record.kind === RecordKinds.CallSite);
    const declaration = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'save',
    );
    const type = snapshot.records.find(
      (record) =>
        record.kind === RecordKinds.InterfaceDeclaration && record.descriptiveName === 'Store',
    );
    expect(declaration).toBeDefined();
    expect(type).toBeDefined();
    expect(invocation).toBeDefined();
    const bindings = snapshot.records.filter((record) => record.kind === RecordKinds.TargetBinding);
    expect(bindings).toHaveLength(1);
    expect(bindings[0]).toMatchObject({
      bindingLevel: 'declared',
      callableId: declaration?.id,
      referenceId: invocation?.targetReferenceId,
    });
    expect(invocation?.applicableBindingIds).toEqual([bindings[0]?.id]);
    expect(
      snapshot.records.find(
        (record) => record.kind === RecordKinds.OperationInput && record.inputName === 'store',
      ),
    ).toMatchObject({
      declaredInputTypeId: type?.id,
    });
  });

  it('binds direct calls to const function initializers with matching signatures', () => {
    const files = [
      {
        path: 'src/helpers.ts',
        bytes: Buffer.from('export const importedArrow = (value: number) => value * 2;'),
      },
      {
        path: 'src/type-exports.ts',
        bytes: Buffer.from("export type { importedArrow as throughType } from './helpers.js';"),
      },
      {
        path: 'src/type-star.ts',
        bytes: Buffer.from("export type * from './helpers.js';"),
      },
      {
        path: 'src/consumer.ts',
        bytes: Buffer.from(`
          import { importedArrow as alias } from './helpers.js';
          import type { importedArrow as typeOnly } from './helpers.js';
          import { type importedArrow as inlineType } from './helpers.js';
          import { throughType } from './type-exports.js';
          import { importedArrow as throughTypeStar } from './type-star.js';
          const localArrow = (value: number) => value + 1;
          const localExpression = function namedScale(value: number) { return value * 3; };
          const annotated: (value: number) => number = (value) => value;
          let mutable = (value: number) => value - 1;
          declare const ambient = (value: number) => value;
          declare namespace declarations {
            const nestedAmbient = (value: number) => value;
            const read = () => nestedAmbient(1);
          }

          export function calculate(value: number, replace: boolean) {
            if (replace) mutable = (input) => input + 10;
            return localArrow(value) + localExpression(value) + alias(value)
              + annotated(value) + mutable(value) + typeOnly(value)
              + inlineType(value) + throughType(value) + throughTypeStar(value) + ambient(value);
          }
        `),
      },
    ];
    const snapshot = new TypeScriptSirAnalysis()
      .extract({ origin, files, startedAt: '2026-12-05T00:00:00Z' })
      .candidate();
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const bindingsFor = (name: string) => {
      const call = snapshot.records.find((record) => {
        if (record.kind !== RecordKinds.CallSite) return false;
        const reference = records.get(record.targetReferenceId);
        return (
          reference?.kind === RecordKinds.WrittenCallTargetReference &&
          reference.writtenReferenceText === name
        );
      });
      if (call?.kind !== RecordKinds.CallSite) throw new Error(`Missing call to ${name}`);
      return call.applicableBindingIds.map((id) => records.get(id));
    };
    for (const [name, callableName] of [
      ['localArrow', 'localArrow'],
      ['localExpression', 'namedScale'],
      ['alias', 'importedArrow'],
    ] as const) {
      const callable = snapshot.records.find(
        (record) => record.kind === RecordKinds.Callable && record.callableName === callableName,
      );
      expect(callable).toBeDefined();
      expect(bindingsFor(name)).toEqual([
        expect.objectContaining({
          kind: 'TargetBinding',
          bindingLevel: 'declared',
          callableId: callable?.id,
        }),
      ]);
    }
    for (const name of [
      'annotated',
      'mutable',
      'typeOnly',
      'inlineType',
      'throughType',
      'throughTypeStar',
      'ambient',
      'nestedAmbient',
    ]) {
      expect(bindingsFor(name), name).toEqual([]);
    }
  });
});

it('builds exact guarded flow for nested decisions and a loop without sending abrupt exits to lexical successors', () => {
  const code = [
    'export function choose(run: boolean, stop: boolean, fail: boolean) {',
    '  while (run) {',
    '    if (stop) break;',
    '    if (fail) throw 1;',
    '    continue;',
    '    return 99;',
    '  }',
    '  return 42;',
    '}',
  ].join('\n');
  const bytes = Buffer.from(code);
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    files: [{ path: 'flow.ts', bytes }],
    startedAt: '2026-12-05T00:00:00Z',
  });
  const snapshot = draft.candidate();
  const records = new Map<string, (typeof snapshot.records)[number]>(
    snapshot.records.map((r) => [r.id, r]),
  );
  const lines = (id: string) => {
    const evidence = records.get(id)?.evidenceIds[0];
    const span = evidence === undefined ? undefined : records.get(evidence);
    return span?.kind === RecordKinds.SourceSpan ? span.startLine : undefined;
  };
  const flow = snapshot.records.filter(
    (record) => record.kind === RecordKinds.ControlFlowTransition,
  );
  expect(snapshot.coverage).toEqual(
    expect.arrayContaining([expect.objectContaining({ analysis: 'behavior', status: 'complete' })]),
  );
  for (const [guardText, expected] of [
    ['run', 2],
    ['stop', 3],
    ['fail', 4],
  ] as const) {
    const routed = flow.filter(({ guardId }) => {
      const guard = guardId === undefined ? undefined : records.get(guardId);
      return guard?.kind === RecordKinds.GuardCondition && guard.guardExpression === guardText;
    });
    expect(routed.map(({ transitionKind }) => transitionKind).sort()).toEqual(['false', 'true']);
    expect(routed.map(({ sourceId }) => lines(sourceId))).toEqual([expected, expected]);
  }
  const leaving = flow.find(({ transitionKind }) => transitionKind === 'break');
  expect(lines(leaving?.targetId ?? '')).toBe(8);
  const repeat = flow.find(({ transitionKind }) => transitionKind === 'continue');
  expect(lines(repeat?.targetId ?? '')).toBe(2);
  expect(
    flow.filter(({ sourceId, targetId }) => lines(sourceId) === 7 || lines(targetId) === 7),
  ).toEqual([]);
  const abrupt = flow.find(({ transitionKind }) => transitionKind === 'throw');
  expect(records.get(abrupt?.targetId ?? '')).toMatchObject({
    kind: 'ControlPoint',
    pointKind: 'exception-exit',
  });
  expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
});

it('retains a partial coverage gap when a guard could run arbitrary user code', () => {
  const bytes = Buffer.from(
    'export function choose(flag: () => boolean) { if (flag()) return 1; return 2; }',
  );
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'opaque.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  expect(result.coverage).toEqual(
    expect.arrayContaining([expect.objectContaining({ analysis: 'behavior', status: 'partial' })]),
  );
  expect(result.records.some((r) => r.kind === RecordKinds.ControlFlowTransition)).toBe(false);
});

it('preserves guard operand order and distinct short-circuit paths', () => {
  const bytes = Buffer.from(
    'export function branch(a: boolean, b: boolean) { if (a && b) return 1; return 0; }',
  );
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'short.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const first = snapshot.records.find(
    (r) => r.kind === RecordKinds.GuardCondition && r.guardExpression === 'a',
  );
  const second = snapshot.records.find(
    (r) => r.kind === RecordKinds.GuardCondition && r.guardExpression === 'b',
  );
  const flow = snapshot.records.filter((r) => r.kind === RecordKinds.ControlFlowTransition);
  const secondCheck = flow.find((r) => r.guardId === second?.id && r.guardId !== undefined);
  const continueFirst = flow.find((r) => r.transitionKind === 'true' && r.guardId === first?.id);
  const skipFirst = flow.find((r) => r.transitionKind === 'false' && r.guardId === first?.id);
  expect(secondCheck).toBeDefined();
  expect(continueFirst?.targetId).toBe(secondCheck?.sourceId);
  expect(skipFirst?.targetId).not.toBe(secondCheck?.sourceId);
  expect(
    flow.some(
      (r) =>
        r.transitionKind === 'false' &&
        r.guardId === second?.id &&
        r.targetId === skipFirst?.targetId,
    ),
  ).toBe(true);
});

it('preserves switch fallthrough with distinct case, unmatched, and break transfers', () => {
  const bytes = Buffer.from(
    'export function choose(value: number) { switch (value) { case 1: ; case 2: break; case 3: return 3; } return 0; }',
  );
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'switch.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const flow = snapshot.records.filter((r) => r.kind === RecordKinds.ControlFlowTransition);
  const first = flow.find((r) => r.transitionKind === 'case' && r.caseExpression === '1');
  const second = flow.find((r) => r.transitionKind === 'case' && r.caseExpression === '2');
  const unmatched = flow.find((r) => r.transitionKind === 'case-unmatched');
  const stop = flow.find((r) => r.transitionKind === 'break');
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  expect(unmatched).toBeDefined();
  expect(stop?.targetId).toBe(unmatched?.targetId);
  expect(
    flow.some(
      (r) =>
        r.transitionKind === 'normal' &&
        r.sourceId === first?.targetId &&
        r.targetId === second?.targetId,
    ),
  ).toBe(true);
});

it('uses pinned compiler settings and the project root selection for declaration binding', () => {
  const sources = {
    'configs/base.json': JSON.stringify({
      compilerOptions: {
        baseUrl: '..',
        paths: { '@port': ['apps/worker/src/port.ts'] },
      },
    }),
    'apps/worker/tsconfig.json': JSON.stringify({
      extends: '../../configs/base.json',
      include: ['src/**/*.ts'],
      exclude: ['src/omit.ts'],
    }),
    'apps/worker/src/port.ts': 'export interface Port { publish(): void }',
    'apps/worker/src/main.ts':
      "import type { Port } from '@port'; export function run(port: Port) { port.publish(); }",
    'apps/worker/src/omit.ts': 'export function outsideConfiguredRoots() { return 1 }',
  };
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    startedAt: '2026-12-05T00:00:00Z',
    files: Object.entries(sources).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
  });
  const result = draft.candidate();
  const declaration = result.records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'publish',
  );
  expect(declaration).toBeDefined();
  expect(result.records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'TargetBinding',
        callableId: declaration?.id,
        bindingLevel: 'declared',
      }),
    ]),
  );
  expect(
    result.records.some(
      (r) => r.kind === RecordKinds.Callable && r.callableName === 'outsideConfiguredRoots',
    ),
  ).toBe(false);
  expect(result.coverage).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        subjectId: result.sourceRevisionId,
        analysis: 'structure',
        status: 'partial',
      }),
    ]),
  );
});

it('binds a declaration already established in another pinned compiler program', () => {
  const sources = {
    'packages/ports/tsconfig.json': JSON.stringify({ include: ['src/**/*.ts'] }),
    'packages/ports/src/port.ts': 'export interface Port { publish(): void }',
    'services/worker/tsconfig.json': JSON.stringify({
      compilerOptions: { paths: { '@port': ['../../packages/ports/src/port.ts'] } },
      include: ['src/**/*.ts'],
    }),
    'services/worker/src/main.ts':
      "import type { Port } from '@port'; export function run(port: Port) { port.publish(); }",
  };
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: Object.entries(sources).map(([path, value]) => ({ path, bytes: Buffer.from(value) })),
    })
    .candidate();
  const method = result.records.find(
    (r) => r.kind === RecordKinds.Callable && r.callableName === 'publish',
  );
  const type = result.records.find((r) => r.kind === RecordKinds.InterfaceDeclaration);
  expect(method).toBeDefined();
  expect(type).toBeDefined();
  expect(result.records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'TargetBinding',
        callableId: method?.id,
        bindingLevel: 'declared',
      }),
      expect.objectContaining({ kind: 'OperationInput', declaredInputTypeId: type?.id }),
    ]),
  );
});

it('keeps return and propagation distinct through the same finally block', () => {
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: [
        {
          path: 'cleanup.ts',
          bytes: Buffer.from(`
          export function execute(flag: boolean) {
            try { if (flag) return 1; throw 2; }
            finally { if (flag) {} }
          }
        `),
        },
      ],
    })
    .candidate();
  const flow = result.records.filter((record) => record.kind === RecordKinds.ControlFlowTransition);
  const entries = flow.filter((record) => record.transitionKind === 'finally-enter');
  const resumes = flow.filter((record) => record.transitionKind === 'finally-resume');
  expect(entries.map((r) => r.cleanup?.completionKind).sort()).toEqual(['return', 'throw']);
  expect(new Set(entries.map((r) => r.targetId)).size).toBe(1);
  expect(resumes.map((r) => r.cleanup?.token).sort()).toEqual(
    entries.map((r) => r.cleanup?.token).sort(),
  );
  expect(new Set(resumes.map((r) => r.targetId)).size).toBe(2);
  expect(flow.some((r) => r.transitionKind === 'return' || r.transitionKind === 'throw')).toBe(
    false,
  );
  expect(result.coverage.some((r) => r.analysis === 'behavior' && r.status === 'complete')).toBe(
    true,
  );
});

it('routes a caught throw through cleanup before resuming the enclosing loop', () => {
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: [
        {
          path: 'retry.ts',
          bytes: Buffer.from(`
          export function retry(flag: boolean) {
            while (flag) {
              try { throw 1; }
              catch { continue; }
              finally {}
            }
            return 0;
          }
        `),
        },
      ],
    })
    .candidate();
  const flow = result.records.filter((record) => record.kind === RecordKinds.ControlFlowTransition);
  const caught = flow.find((record) => record.transitionKind === 'throw');
  const entry = flow.find((record) => record.transitionKind === 'finally-enter');
  const resume = flow.find((record) => record.transitionKind === 'finally-resume');
  const loopTest = result.records.find(
    (record) =>
      record.kind === RecordKinds.ControlPoint &&
      record.pointKind === 'test' &&
      result.records.some(
        (region) => region.id === record.regionId && region.kind === RecordKinds.Loop,
      ),
  );
  expect(caught?.sourceId).toBe(result.records.find((r) => r.kind === 'Throw')?.id);
  expect(result.records.find((record) => record.id === caught?.targetId)?.kind).toBe(
    'ControlPoint',
  );
  expect(entry?.sourceId).toBe(result.records.find((r) => r.kind === 'Continue')?.id);
  expect(entry?.cleanup?.completionKind).toBe('continue');
  expect(resume?.cleanup).toEqual(entry?.cleanup);
  expect(resume?.targetId).toBe(loopTest?.id);
  expect(flow.filter((r) => r.transitionKind === 'finally-resume')).toHaveLength(1);
});
