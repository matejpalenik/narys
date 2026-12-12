/** Read-only reference for scope membership, paging and flow-cut inventories.
 * Not a production projection engine. No edge contraction or contextual reasoning.
 */
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Snapshot, SirRecord, Record_ControlFlowTransition } from '@narys/semantic-model';
import { SirReferenceFiles } from '../reference-sir-files.ts';

type Lens = 'structure' | 'capabilities' | 'implementations' | 'body' | 'behavior' | 'summary';
type Scope = Readonly<{ anchorId: string; lens: Lens; route: readonly string[] }>;
type Entry = Readonly<{ id: string; support: readonly string[]; order: number | null }>;
type Registry = Readonly<{
  version: string;
  sirSchemaVersion: string;
  sourcePins: Record<string, string>;
  recordKinds: Record<
    string,
    { disposition: string; projectionKind: string | null; perspectives: readonly string[] }
  >;
  associations: Record<string, { disposition: string }>;
}>;
type Cursor = Readonly<{ queryId: string; offset: number }>;
type Page = Readonly<{
  scopeId: string;
  total: number;
  omitted: number;
  entries: readonly (Entry & { placementId: string })[];
  next: Cursor | null;
}>;
type Cut = Readonly<{
  inside: readonly string[];
  incoming: readonly Record_ControlFlowTransition[];
  outgoing: readonly Record_ControlFlowTransition[];
  internal: readonly Record_ControlFlowTransition[];
}>;

class NavigationReference {
  public static readonly policy: 'navigation/0.1.0-draft.1' = 'navigation/0.1.0-draft.1';
  readonly #snapshot: Snapshot;
  readonly #registry: Registry;
  readonly #byId: ReadonlyMap<string, SirRecord>;
  readonly #children: ReadonlyMap<string, readonly Entry[]>;
  readonly #roots: ReadonlyMap<string, readonly Entry[]>;
  readonly #transitions: readonly Record_ControlFlowTransition[];
  readonly #points: ReadonlyMap<string, readonly string[]>;
  public constructor(snapshot: Snapshot, registry: Registry) {
    assert.equal(snapshot.schemaVersion, registry.sirSchemaVersion);
    // Deliberately refuse nontrivial contexts rather than silently union them.
    assert.equal(
      snapshot.contexts.length,
      0,
      'contextual scope selection requires production context policy',
    );
    this.#snapshot = snapshot;
    this.#registry = registry;
    this.#byId = new Map(snapshot.records.map((record) => [record.id, record]));
    assert.equal(this.#byId.size, snapshot.records.length);
    const children = new Map<string, Entry[]>();
    const roots = new Map<string, Entry[]>();
    const points = new Map<string, string[]>();
    for (const record of snapshot.records) {
      assert(registry.recordKinds[record.kind], `unknown kind ${record.kind}`);
      if ('placement' in record && record.placement) {
        const p = record.placement;
        if (p.kind === 'child') {
          const list = children.get(p.parentId) ?? [];
          list.push({ id: record.id, order: p.sourceOrder, support: [record.id] });
          children.set(p.parentId, list);
        } else if (p.kind === 'root' && 'ownerId' in record && record.ownerId) {
          const list = roots.get(record.ownerId) ?? [];
          list.push({ id: record.id, order: null, support: [record.id] });
          roots.set(record.ownerId, list);
        }
      }
      if (record.kind === 'ControlPoint') {
        const list = points.get(record.regionId) ?? [];
        list.push(record.id);
        points.set(record.regionId, list);
      }
    }
    this.#children = children;
    this.#roots = roots;
    this.#points = points;
    this.#transitions = snapshot.records.filter(
      (record): record is Record_ControlFlowTransition => record.kind === 'ControlFlowTransition',
    );
  }
  public static compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  public static digest(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }
  public record(id: string): SirRecord {
    const record = this.#byId.get(id);
    assert(record, `unknown record ${id}`);
    return record;
  }
  public scopeId(scope: Scope): string {
    this.record(scope.anchorId);
    return NavigationReference.digest([
      this.#snapshot.snapshotId,
      this.#registry.version,
      NavigationReference.policy,
      scope.anchorId,
      scope.lens,
      scope.route,
    ]);
  }
  #sorted(entries: readonly Entry[]): readonly Entry[] {
    return [...entries].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0) || NavigationReference.compare(a.id, b.id),
    );
  }
  #structuralEntries(scope: Scope): readonly Entry[] {
    const candidates = new Map<string, string[]>();
    for (const association of this.#snapshot.associations) {
      if (association.sourceId !== scope.anchorId) continue;
      const rule = this.#registry.associations[association.kind];
      assert(rule, `unknown association ${association.kind}`);
      const included =
        scope.lens === 'structure'
          ? rule.disposition === 'containment'
          : scope.lens === 'capabilities'
            ? association.kind === 'ExposesOperation'
            : association.kind === 'ImplementedBy';
      if (!included) continue;
      const target = this.record(association.targetId);
      // Conditional specialist candidates require a separate evidence/selection policy.
      if (this.#registry.recordKinds[target.kind]?.disposition !== 'component') continue;
      const list = candidates.get(target.id) ?? [];
      list.push(association.id);
      candidates.set(target.id, list);
    }
    return this.#sorted(
      [...candidates].map(([id, support]) => ({
        id,
        order: null,
        support: support.sort(NavigationReference.compare),
      })),
    );
  }
  public members(scope: Scope): readonly Entry[] {
    const anchor = this.record(scope.anchorId);
    switch (scope.lens) {
      case 'structure':
        return this.#structuralEntries(scope);
      case 'capabilities':
        return this.#structuralEntries(scope);
      case 'implementations':
        assert.equal(anchor.kind, 'Operation');
        return this.#structuralEntries(scope);
      case 'body':
        assert.equal(anchor.kind, 'Callable');
        return this.#sorted(this.#roots.get(anchor.id) ?? []);
      case 'behavior': {
        assert('placement' in anchor && anchor.placement, 'focus must be placed behavior');
        return this.#sorted(this.#children.get(anchor.id) ?? []);
      }
      case 'summary': {
        assert.equal(anchor.kind, 'BehaviorGroup');
        if (anchor.kind !== 'BehaviorGroup') throw new Error('not a group');
        const siblings = this.#children.get(anchor.regionId) ?? [];
        const sorted = this.#sorted(siblings);
        const selected = sorted.filter((entry) => anchor.memberIds.some((id) => id === entry.id));
        assert.equal(
          selected.length,
          anchor.memberIds.length,
          'reference summary requires unique direct members',
        );
        const first = sorted.findIndex((entry) => entry.id === selected[0]?.id);
        assert(
          first >= 0 && selected.every((entry, index) => sorted[first + index]?.id === entry.id),
          'noncontiguous summary: inspect members without folding',
        );
        return selected.map((entry) => ({ ...entry, support: [...entry.support, anchor.id] }));
      }
    }
  }
  public page(scope: Scope, max: number, cursor: Cursor | null = null): Page {
    assert(Number.isSafeInteger(max) && max > 0 && max <= 100, 'invalid page budget');
    const scopeId = this.scopeId(scope);
    const queryId = NavigationReference.digest([scopeId, max, 'membership-order/v1']);
    assert(!cursor || cursor.queryId === queryId, 'cursor belongs to another request');
    const all = this.members(scope);
    const offset = cursor?.offset ?? 0;
    assert(
      Number.isSafeInteger(offset) && offset >= 0 && (offset === 0 || offset < all.length),
      'invalid offset',
    );
    const entries = all
      .slice(offset, offset + max)
      .map((entry) => ({ ...entry, placementId: NavigationReference.digest([scopeId, entry.id]) }));
    const end = offset + entries.length;
    return {
      scopeId,
      total: all.length,
      omitted: all.length - entries.length,
      entries,
      next: end < all.length ? { queryId, offset: end } : null,
    };
  }
  /** Full region membership, including synthetic points; no calls followed. */
  public cut(ids: readonly string[]): Cut {
    const inside = new Set<string>();
    const queue = [...ids];
    while (queue.length) {
      const id = queue.pop()!;
      if (inside.has(id)) continue;
      const record = this.record(id);
      assert('placement' in record && record.placement, 'cut must start at placed behavior');
      inside.add(id);
      for (const point of this.#points.get(id) ?? []) inside.add(point);
      for (const child of this.#children.get(id) ?? []) queue.push(child.id);
    }
    const incoming = this.#transitions.filter(
      (t) => !inside.has(t.sourceId) && inside.has(t.targetId),
    );
    const outgoing = this.#transitions.filter(
      (t) => inside.has(t.sourceId) && !inside.has(t.targetId),
    );
    const internal = this.#transitions.filter(
      (t) => inside.has(t.sourceId) && inside.has(t.targetId),
    );
    const sortFlows = (a: Record_ControlFlowTransition, b: Record_ControlFlowTransition) =>
      NavigationReference.compare(a.id, b.id);
    return {
      inside: [...inside].sort(NavigationReference.compare),
      incoming: incoming.sort(sortFlows),
      outgoing: outgoing.sort(sortFlows),
      internal: internal.sort(sortFlows),
    };
  }
}

class NavigationVerification {
  public static read<T>(path: string): T {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  }
  public static run(root: string): void {
    const directory = resolve(root, 'packages/projection');
    const registry = this.read<Registry>(resolve(directory, 'mapping-registry.json'));
    for (const [path, digest] of Object.entries(registry.sourcePins)) {
      assert.equal(
        createHash('sha256')
          .update(readFileSync(SirReferenceFiles.path(path)))
          .digest('hex'),
        digest,
        path,
      );
    }
    const snapshot = this.read<Snapshot>(SirReferenceFiles.path('generated/bank-account.sir.json'));
    const keys = new Map(snapshot.records.map((r) => [r.identity.key.split(':').at(-1)!, r.id]));
    const id = (key: string): string => {
      const value = keys.get(key);
      assert(value, key);
      return value;
    };
    const name = (value: string): string =>
      snapshot.records
        .find((r) => r.id === value)!
        .identity.key.split(':')
        .at(-1)!;
    const scope = (key: string, lens: Lens, route: readonly string[] = []): Scope => ({
      anchorId: id(key),
      lens,
      route,
    });
    const engine = new NavigationReference(snapshot, registry);
    const members = (key: string, lens: Lens) =>
      engine.members(scope(key, lens)).map((x) => name(x.id));
    let passed = 0;
    const test = (label: string, fn: () => void): void => {
      fn();
      passed++;
      console.log(`PASS ${label}`);
    };
    test('registry pins and exact snapshot schema', () =>
      assert.equal(registry.sirSchemaVersion, snapshot.schemaVersion));
    test('module declaration membership', () =>
      assert.deepEqual(members('module', 'structure').sort(), [
        'commandType',
        'operationType',
        'service',
      ]));
    test('class membership excludes exposed operation', () =>
      assert.deepEqual(members('service', 'structure').sort(), ['constructor', 'execute']));
    test('capability and implementation are reference lenses', () => {
      assert.deepEqual(members('service', 'capabilities'), ['process']);
      assert.deepEqual(members('process', 'implementations'), ['execute']);
      assert.deepEqual(members('process', 'structure'), []);
    });
    test('callable body is root placement, not all owned occurrences', () => {
      assert.deepEqual(members('execute', 'body'), ['body']);
      assert.deepEqual(members('constructor', 'body'), []);
    });
    test('lexical child ordering', () =>
      assert.deepEqual(members('body', 'behavior'), [
        'maxAttempts',
        'initAttempt',
        'retry',
        'limit',
      ]));
    test('retry and nested exception placement', () => {
      assert.deepEqual(members('retry', 'behavior'), ['retryBody']);
      assert.deepEqual(members('retryBody', 'behavior'), ['incAttempt', 'exception']);
      assert.deepEqual(members('exception', 'behavior'), ['try', 'catch', 'finally']);
    });
    test('iteration and selection nesting', () => {
      assert.deepEqual(members('operations', 'behavior'), ['iterationBody']);
      assert.deepEqual(members('iterationBody', 'behavior'), [
        'skip',
        'switch',
        'incrementProcessed',
      ]);
      assert.deepEqual(members('switch', 'behavior'), [
        'case-DEPOSIT',
        'case-WITHDRAW',
        'case-FREEZE',
        'case-UNFREEZE',
      ]);
    });
    test('nested expressions not call targets', () => {
      assert.deepEqual(members('load', 'behavior'), ['awaitLoad']);
      assert.deepEqual(members('awaitLoad', 'behavior'), ['find']);
      assert.deepEqual(members('awaitSave', 'behavior'), ['save']);
      assert.deepEqual(members('save', 'behavior'), []);
    });
    test('summary reuses and orders direct members', () =>
      assert.deepEqual(members('loadSummary', 'summary'), ['load', 'notFound']));
    test('page completeness and stable identity across page size', () => {
      const s = scope('try', 'behavior');
      const p1 = engine.page(s, 3);
      const p2 = engine.page(s, 3, p1.next);
      const p3 = engine.page(s, 3, p2.next);
      const full = engine.page(s, 100);
      assert.equal(p1.total, 7);
      assert.equal(p1.omitted, 4);
      assert.deepEqual([...p1.entries, ...p2.entries, ...p3.entries], full.entries);
      assert.equal(p3.next, null);
    });
    test('cursor cannot be reused for another scope or budget', () => {
      const p = engine.page(scope('try', 'behavior'), 2);
      assert.throws(() => engine.page(scope('body', 'behavior'), 2, p.next));
      assert.throws(() => engine.page(scope('try', 'behavior'), 3, p.next));
    });
    test('placement scoped by route, not a new record identity', () => {
      const a = engine.page(scope('try', 'behavior', ['a']), 10);
      const b = engine.page(scope('try', 'behavior', ['b']), 10);
      assert.equal(a.entries[0]!.id, b.entries[0]!.id);
      assert.notEqual(a.entries[0]!.placementId, b.entries[0]!.placementId);
    });
    test('input order does not change paging', () => {
      const permuted = new NavigationReference(
        {
          ...snapshot,
          records: [...snapshot.records].reverse(),
          associations: [...snapshot.associations].reverse(),
        },
        registry,
      );
      assert.deepEqual(
        permuted.page(scope('try', 'behavior'), 3),
        engine.page(scope('try', 'behavior'), 3),
      );
    });
    test('skip continue exits skip branch to enclosing iteration test', () => {
      const c = engine.cut([id('skipBranch')]);
      assert(
        c.outgoing.some(
          (t) =>
            name(t.id) === 'flow-20' &&
            name(t.targetId) === 'iterationTest' &&
            t.transitionKind === 'continue',
        ),
      );
    });
    test('iteration contains synthetic test and switch join; never includes external callables', () => {
      const c = engine.cut([id('operations')]);
      assert(c.inside.includes(id('iterationTest')));
      assert(c.inside.includes(id('switchJoin')));
      assert(!c.inside.includes(id('execute')));
    });
    test('finally cut preserves original cleanup token and completion records', () => {
      const c = engine.cut([id('finally')]);
      for (const token of [
        'next-attempt',
        'return-result',
        'propagate-error',
        'handler-exception',
      ]) {
        assert(c.incoming.some((t) => t.cleanup?.token === token));
        assert(c.outgoing.some((t) => t.cleanup?.token === token));
      }
      assert(c.outgoing.some((t) => name(t.id) === 'flow-52' && name(t.targetId) === 'retryTest'));
    });
    test('raw cut partitions all incident transitions without loss', () => {
      for (const key of ['body', 'retry', 'exception', 'operations', 'skipBranch', 'finally']) {
        const c = engine.cut([id(key)]);
        const inside = new Set(c.inside);
        const actual = [...c.internal, ...c.incoming, ...c.outgoing].map((t) => t.id).sort();
        const expected = snapshot.records
          .filter(
            (r): r is Record_ControlFlowTransition =>
              r.kind === 'ControlFlowTransition' &&
              (inside.has(r.sourceId) || inside.has(r.targetId)),
          )
          .map((t) => t.id)
          .sort();
        assert.deepEqual(actual, expected);
        assert.equal(new Set(actual).size, actual.length);
      }
    });
    test('unknown focus and invalid budget fail closed', () => {
      assert.throws(() => engine.page({ anchorId: 'unknown', lens: 'structure', route: [] }, 10));
      assert.throws(() => engine.page(scope('try', 'behavior'), 0));
    });
    test('nonempty context selection is not silently merged', () => {
      assert.throws(
        () =>
          new NavigationReference(
            { ...snapshot, contexts: [{} as Snapshot['contexts'][number]] },
            registry,
          ),
      );
    });
    console.log(`\n${passed}/${passed} checks passed. Fixture: ${snapshot.snapshotId}`);
    console.log(
      'Scope membership and raw cut inventory only; no derived edge, layout, production context or scalability tests.',
    );
  }
}
await SirReferenceFiles.prepare();
NavigationVerification.run(
  process.argv[2] === undefined
    ? fileURLToPath(new URL('../../../', import.meta.url))
    : resolve(process.argv[2]),
);
