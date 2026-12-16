import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { SirRecord } from '@narys/semantic-model';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { ExpressionProbes } from './expression-probes';

const bytes = Buffer.concat([
  readFileSync(new URL('./expression-probes.ts', import.meta.url)),
  Buffer.from(`
    export function absent(key) { return null?.[key()]; }
    export function zero(key) { return (0)?.[key()]; }
    export function invokeAlone(f, arg) { return f?.(arg()); }
    export function both(left, right) { return left() in right(); }
    export function grouped(x, key) { return (x?.a)[key()]; }
    export function selected(x, run) { if (x?.ok) return run(); return 0; }
    export function defined(x) { if (x?.name === undefined) return 0; return x.name; }
    export function reversed(x) { if ('string' === typeof x?.name) return x.name; return 0; }
    export function invalid(key) { return key() in null; }
    export function invalidUndefined(key) { return key() in undefined; }
    export function shadow(undefined, key) { return key() in undefined; }
    export function unknownBase() { return typeof unknownName?.field; }
    export function unknownOptional() { return unknownName?.field; }
    export function optionalRhs(value) { return "item" in value?.fields; }
    export function missing() { return typeof unknownName; }
    export function early() { return typeof later; let later = 1; }
    export function unsupported(x) { before(); delete x?.value; after(); }
    export function change(x, delta) { x += delta; x -= 1; return x; }
    export function unknownUpdate() { let x = 1; x += missing; }
    export function earlyUpdate() { let x = 1; x -= later; let later = 1; }
    export function constantUpdate() { const n = 0; n += 1; }
    export function fieldUpdate(obj) { obj.x += 1; }
    export function nestedUpdate(x) { x += x++; }
    export function fallback(load) { return load().catch(() => undefined); }
  `),
]);
const origin = {
  repository: 'fixture/expression-flow',
  revision: 'sha256:' + CanonicalIdentity.sha256(bytes),
};
const draft = new TypeScriptSirAnalysis().extract({
  origin,
  files: [{ path: 'expressions.ts', bytes }],
  startedAt: '2026-12-05T00:00:00Z',
});
const snapshot = draft.candidate();
const records = new Map<string, SirRecord>(snapshot.records.map((r) => [r.id, r]));

// Enumerate each finite route of these acyclic probes. Expectations below are source traces.
class Probe {
  public static body(name: string) {
    const owner = snapshot.records.find((r) => r.kind === 'Callable' && r.callableName === name);
    if (!owner) throw Error(name);
    const edges = snapshot.records
      .filter((r) => r.kind === 'ControlFlowTransition')
      .filter((e) => e.ownerId === owner.id);
    const coverage = snapshot.coverage.find(
      (c) => c.subjectId === owner.id && c.analysis === 'behavior',
    );
    return { owner, edges, coverage };
  }

  public static paths(name: string, exceptions = false): string[][] {
    const { owner, edges, coverage } = this.body(name);
    expect(coverage).toMatchObject({ status: 'complete', gapIds: [] });
    const root = snapshot.records.find(
      (r) => r.kind === 'Sequence' && r.ownerId === owner.id && r.placement.kind === 'root',
    );
    const entry = snapshot.records.find(
      (r) => r.kind === 'ControlPoint' && r.pointKind === 'entry' && r.regionId === root?.id,
    );
    if (!entry) throw Error('Missing root');
    const walk = (id: string, trace: string[]): string[][] => {
      const record = records.get(id);
      if (!record || trace.length > edges.length) throw Error(name);
      const span = records.get(record.evidenceIds[0] ?? '');
      if (span?.kind !== 'SourceSpan') throw Error('Missing evidence');
      const code = bytes.subarray(span.startByte, span.endByteExclusive).toString();
      const outgoing = edges.filter(
        (e) => e.sourceId === id && (exceptions || e.transitionKind !== 'exception'),
      );
      if (!outgoing.length) {
        if (record.kind !== 'ControlPoint') throw Error('Lost exit after ' + code);
        return [[...trace, record.pointKind]];
      }
      return outgoing.flatMap((e) => {
        const guard = records.get(e.guardId ?? '');
        const step =
          guard?.kind === 'GuardCondition'
            ? [guard.guardExpression + ' ' + e.transitionKind]
            : record.kind === 'ControlPoint'
              ? []
              : [code];
        return walk(e.targetId, [
          ...trace,
          ...step,
          ...(e.transitionKind === 'exception' ? ['exception'] : []),
        ]);
      });
    };
    return walk(entry.id, []);
  }
}

it('guards the computed key, lookup and invocation separately and evaluates the base only once', () => {
  expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
  const end = ['return get()?.[key()]?.(argument());', 'exit'];
  const read = ['get()', '(get()) ∉ {null, undefined} true', 'key()', 'get()?.[key()]'];
  expect(Probe.paths('indexed')).toEqual([
    [
      ...read,
      '(get()?.[key()]) ∉ {null, undefined} true',
      'argument()',
      'get()?.[key()]?.(argument())',
      ...end,
    ],
    [...read, '(get()?.[key()]) ∉ {null, undefined} false', ...end],
    ['get()', '(get()) ∉ {null, undefined} false', ...end],
  ]);
  const failures = Probe.paths('indexed', true).filter((path) => path.at(-1) === 'exception-exit');
  expect(failures.map((p) => p.at(-3)).sort()).toEqual(
    ['get()', 'key()', 'get()?.[key()]', 'argument()', 'get()?.[key()]?.(argument())'].sort(),
  );
});

it('skips the rest of a continuous chain but never skips an ordinary receiver access', () => {
  expect(Probe.paths('access')[1]).toEqual([
    'get()',
    '(get()) ∉ {null, undefined} false',
    'return get()?.read(argument());',
    'exit',
  ]);
  expect(Probe.paths('invoke')[1]).toEqual([
    'get()',
    'get().read',
    '(get().read) ∉ {null, undefined} false',
    'return get().read?.(argument());',
    'exit',
  ]);
  expect(Probe.paths('selected').at(-1)).toEqual([
    '(x) ∉ {null, undefined} false',
    'return 0;',
    'exit',
  ]);
  expect(Probe.paths('guarded').at(-1)).toEqual([
    '(value) ∉ {null, undefined} false',
    'undefined',
    "return typeof value?.name === 'string' ? value.name : undefined;",
    'exit',
  ]);
});

it('distinguishes known nullish and falsy bases, optional invocation and ordered membership probes', () => {
  expect(Probe.paths('absent')).toEqual([
    ['(null) ∉ {null, undefined} false', 'return null?.[key()];', 'exit'],
  ]);
  expect(Probe.paths('zero')).toEqual([
    ['((0)) ∉ {null, undefined} true', 'key()', '(0)?.[key()]', 'return (0)?.[key()];', 'exit'],
  ]);
  expect(Probe.paths('invokeAlone')).toEqual([
    ['(f) ∉ {null, undefined} true', 'arg()', 'f?.(arg())', 'return f?.(arg());', 'exit'],
    ['(f) ∉ {null, undefined} false', 'return f?.(arg());', 'exit'],
  ]);
  expect(Probe.paths('both')).toEqual([
    ['left()', 'right()', 'left() in right()', 'return left() in right();', 'exit'],
  ]);
});

it.each(['defined', 'reversed'])(
  'routes the skipped result directly to the safe return in %s',
  (name) => {
    expect(Probe.paths(name).filter((path) => path[0] === '(x) ∉ {null, undefined} false')).toEqual(
      [['(x) ∉ {null, undefined} false', 'return 0;', 'exit']],
    );
  },
);

it('does not perform an unsafe membership test or getter after a failed check', () => {
  const events: string[] = [];
  const item = new Proxy(
    { name: 'one' },
    {
      has(target, prop) {
        events.push('has');
        return Reflect.has(target, prop);
      },
      get(target, prop) {
        events.push('get');
        return prop === 'name' ? target.name : undefined;
      },
    },
  );
  for (const v of [null, 1, undefined, 'text', {}]) expect(ExpressionProbes.check(v)).toBe(false);
  expect(ExpressionProbes.check(item)).toBe('one');
  expect(events).toEqual(['has', 'get']);
  expect(() =>
    ExpressionProbes.check(
      new Proxy(item, {
        has() {
          throw Error('membership');
        },
      }),
    ),
  ).toThrow('membership');
  expect(events).toEqual(['has', 'get']);
});

it('short circuits a disjunction before membership and getter checks and preserves abrupt completion', () => {
  const first = "typeof value !== 'object'";
  const last = "!('name' in value)";
  const stop = ['return false;', 'exit'];
  const member = [first + ' false', 'value === null false', "'name' in value"];
  expect(Probe.paths('check')).toEqual([
    [first + ' true', ...stop],
    [first + ' false', 'value === null true', ...stop],
    [...member, last + ' true', ...stop],
    [...member, last + ' false', 'value.name', 'return value.name;', 'exit'],
  ]);
  expect(Probe.paths('invalid', true)).toEqual([
    ['key()', 'key() in null', 'exception', 'exception-exit'],
    ['key()', 'exception', 'exception-exit'],
  ]);
  expect(Probe.paths('invalidUndefined', true)).toEqual([
    ['key()', 'key() in undefined', 'exception', 'exception-exit'],
    ['key()', 'exception', 'exception-exit'],
  ]);
  expect(Probe.paths('shadow')).toEqual([
    ['key()', 'key() in undefined', 'return key() in undefined;', 'exit'],
  ]);
});

it('keeps the normal and throwing continuations of local compound writes separate', () => {
  expect(Probe.paths('change', true)).toEqual([
    ['x += delta', 'x -= 1', 'return x;', 'exit'],
    ['x += delta', 'x -= 1', 'exception', 'exception-exit'],
    ['x += delta', 'exception', 'exception-exit'],
  ]);
});

it.each([
  'unknownUpdate',
  'earlyUpdate',
  'constantUpdate',
  'fieldUpdate',
  'nestedUpdate',
  'missing',
  'early',
  'unknownBase',
  'unknownOptional',
  'grouped',
  'optionalRhs',
  'unsupported',
])('discloses %s without connecting the surrounding occurrences', (name) => {
  const { coverage, edges, owner } = Probe.body(name);
  expect(coverage?.status).toBe('partial');
  expect(coverage?.gapIds).toHaveLength(1);
  expect(edges).toEqual([]);
  if (name === 'unsupported')
    expect(
      snapshot.records.filter((r) => r.kind === 'CallSite' && r.callerId === owner.id),
    ).toHaveLength(2);
});

it('keeps synchronous failure and rejected await in the local catch, and a chained callback in its own owner', async () => {
  expect(Probe.paths('settled', true)).toEqual([
    ['load()', 'await load()', 'return await load();', 'exit'],
    ['load()', 'await load()', 'exception', "return 'caught';", 'exit'],
    ['load()', 'exception', "return 'caught';", 'exit'],
  ]);
  expect(Probe.paths('fallback')).toEqual([
    [
      'load()',
      'load().catch',
      'load().catch(() => undefined)',
      'return load().catch(() => undefined);',
      'exit',
    ],
  ]);
  await expect(ExpressionProbes.settled(() => Promise.reject(new Error('offline')))).resolves.toBe(
    'caught',
  );
});

it('observes lookup and call effects in source order, including falsy receivers and throwing reads', () => {
  const events: string[] = [];
  const key = () => {
    events.push('key');
    return 'read' as const;
  };
  const argument = () => {
    events.push('argument');
    return 2;
  };
  const get = vi.fn(() => ({
    get read() {
      events.push('read');
      return (n: number) => {
        events.push('call');
        return String(n);
      };
    },
  }));
  expect(ExpressionProbes.indexed(() => null, key, argument)).toBeUndefined();
  expect(events).toEqual([]);
  expect(ExpressionProbes.indexed(() => ({}), key, argument)).toBeUndefined();
  expect(events.splice(0)).toEqual(['key']);
  expect(ExpressionProbes.indexed(get, key, argument)).toBe('2');
  expect(get).toHaveBeenCalledOnce();
  expect(events.splice(0)).toEqual(['key', 'read', 'argument', 'call']);
  expect(() =>
    ExpressionProbes.indexed(
      () => ({
        get read(): never {
          throw Error('getter');
        },
      }),
      key,
      argument,
    ),
  ).toThrow('getter');
  expect(events).toEqual(['key']);
  const marker = vi.fn(() => 'toString' as const);
  for (const value of [false, 0, '']) expect(value?.[marker()]()).toBe(String(value));
  expect(marker).toHaveBeenCalledTimes(3);
});
