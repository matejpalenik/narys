import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RelationshipReference,
  type Registry,
  type Placement,
  type FlowResult,
} from './reference.ts';
import type {
  Snapshot,
  SirRecord,
  Record_TargetBinding,
  Record_CallSite,
  Record_ControlFlowTransition,
} from '@narys/semantic-model';
import { SirReferenceFiles } from '../reference-sir-files.ts';

class RelationshipVerification {
  public static read<T>(path: string): T {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  }
  public static run(root: string): void {
    const directory = resolve(root, 'packages/projection');
    const registry = this.read<Registry>(resolve(directory, 'mapping-registry.json'));
    const policy = this.read<{
      pins: Record<string, string>;
      associations: Record<string, { status: string }>;
      records: Record<string, { status: string }>;
    }>(resolve(directory, 'relationships/edge-policy.json'));
    const snapshot = this.read<Snapshot>(SirReferenceFiles.path('generated/bank-account.sir.json'));
    const digest = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
    const reference = new RelationshipReference(snapshot, registry);
    const keys = new Map(snapshot.records.map((r) => [r.identity.key.split(':').at(-1)!, r.id]));
    const id = (key: string): string => {
      const value = keys.get(key);
      assert(value, key);
      return value;
    };
    const record = (key: string): SirRecord => reference.record(id(key));
    const placement = (key: string, mode: Placement['mode'] = 'exact'): Placement => ({
      key,
      roots: [id(key)],
      mode,
    });
    const budget = { maxNodes: 500, maxEdges: 500 }; // Large enough to inspect this entire reference graph; not UX defaults.
    const graph = (rootKey: string, placements: readonly Placement[]): FlowResult =>
      reference.projectFlow([id(rootKey)], placements, budget);
    const flows = snapshot.records.filter(
      (r): r is Record_ControlFlowTransition => r.kind === 'ControlFlowTransition',
    );
    const edge = (g: FlowResult, key: string) => {
      const e = g.edges.find((e) => e.transition.id === id(key));
      assert(e, key);
      return e;
    };
    let passed = 0;
    const test = (label: string, fn: () => void): void => {
      fn();
      passed++;
      console.log(`PASS ${label}`);
    };
    test('exact source pins and mapping policy coverage', () => {
      for (const [path, hash] of Object.entries(registry.sourcePins)) {
        assert.equal(digest(SirReferenceFiles.path(path)), hash, path);
      }
      for (const [path, hash] of Object.entries(policy.pins))
        assert.equal(digest(resolve(directory, path)), hash, path);
      assert.deepEqual(
        Object.keys(policy.associations).sort(),
        Object.keys(registry.associations).sort(),
      );
      assert.deepEqual(
        Object.keys(policy.records).sort(),
        Object.keys(registry.recordKinds)
          .filter((k) => registry.recordKinds[k]!.disposition === 'relationship')
          .sort(),
      );
      assert.equal(
        Object.values(policy.associations).filter((p) => p.status === 'enabled-reference').length,
        3,
      );
      assert.equal(
        Object.values(policy.records).filter((p) => p.status === 'enabled-reference').length,
        2,
      );
    });
    test('whole body retains every one of the 89 canonical transitions', () => {
      const g = graph('body', []);
      assert.equal(g.kind, 'graph');
      assert.equal(g.incidentIds.length, 89);
      assert.equal(g.edges.length, 89);
      assert.deepEqual(g.edges.map((e) => e.transition.id).sort(), flows.map((t) => t.id).sort());
      for (const e of g.edges) {
        assert.deepEqual(e.transition, reference.record(e.transition.id));
        assert.equal(e.source.endpointId, e.transition.sourceId);
        assert.equal(e.target.endpointId, e.transition.targetId);
        assert.equal(e.derivation, 'direct');
      }
    });
    test('collapsed region partitions transitions without loss', () => {
      const g = graph('body', [
        placement('retry', 'collapsed'),
        placement('maxAttempts'),
        placement('initAttempt'),
        placement('limit', 'collapsed'),
      ]);
      assert(g.hiddenInternalIds.length > 0);
      assert(g.edges.length < 89);
      assert.deepEqual(
        [...g.edges.map((e) => e.transition.id), ...g.hiddenInternalIds].sort(),
        g.incidentIds.slice().sort(),
      );
      assert.equal(
        new Set([...g.edges.map((e) => e.transition.id), ...g.hiddenInternalIds]).size,
        g.incidentIds.length,
      );
      assert.equal(g.internalReachability, 'not-projected');
    });
    test('skip branch continue preserves its canonical loop destination', () => {
      const g = graph('skipBranch', [placement('skipIncrement'), placement('skipContinue')]);
      const e = edge(g, 'flow-20');
      assert.equal(e.scopeRelation, 'outgoing');
      assert.equal(e.transition.transitionKind, 'continue');
      assert.equal(e.target.endpointId, id('iterationTest'));
      assert.equal(e.target.reason, 'outside-scope');
      assert.equal(e.source.endpointId, id('skipContinue'));
    });
    test('collapsed skip branch keeps external transfer but hides internal flow', () => {
      const g = graph('skipBranch', [placement('skipBranch', 'collapsed')]);
      assert(g.hiddenInternalIds.includes(id('flow-19')));
      const e = edge(g, 'flow-20');
      assert.equal(e.source.reason, 'collapsed');
      assert.equal(e.source.endpointId, id('skipContinue'));
      assert.equal(e.target.endpointId, id('iterationTest'));
    });
    test('short circuit, false alternative and unmatched case remain distinct', () => {
      const g = graph('operations', []);
      for (const key of ['flow-62', 'flow-63', 'flow-33']) {
        const e = edge(g, key);
        assert.deepEqual(e.transition, record(key));
      }
      assert.equal(edge(g, 'flow-62').target.endpointId, id('frozenCheck'));
      assert.equal(edge(g, 'flow-63').target.endpointId, id('switchDispatch'));
      assert.equal(edge(g, 'flow-33').transition.transitionKind, 'case-unmatched');
      for (const key of ['flow-21', 'flow-24', 'flow-27', 'flow-30'])
        assert.equal(edge(g, key).transition.transitionKind, 'case');
    });
    test('all cleanup entries and resumes preserve exact tokens and boundary IDs', () => {
      const g = graph('finally', [placement('finally', 'collapsed')]);
      for (const [entry, resume, token] of [
        ['flow-49', 'flow-50', 'return-result'],
        ['flow-51', 'flow-52', 'next-attempt'],
        ['flow-53', 'flow-54', 'propagate-error'],
        ['flow-84', 'flow-87', 'handler-exception'],
      ] as const) {
        const a = edge(g, entry),
          b = edge(g, resume);
        assert.equal(a.scopeRelation, 'incoming');
        assert.equal(b.scopeRelation, 'outgoing');
        assert.equal(a.transition.cleanup?.token, token);
        assert.equal(b.transition.cleanup?.token, token);
        assert.deepEqual(a.transition.cleanup, b.transition.cleanup);
        assert.equal(a.transition.cleanup?.boundaryId, id('exception'));
        assert.notEqual(a.target.id, b.source.id);
      }
      assert.equal(
        new Set(
          g.edges
            .filter((e) => e.transition.cleanup)
            .map((e) => (e.scopeRelation === 'incoming' ? e.target.id : e.source.id)),
        ).size,
        10,
      );
      assert.equal(g.internalReachability, 'not-projected');
    });
    test('cleanup exception is not a token-qualified normal resume', () => {
      const g = graph('finally', [placement('finally', 'collapsed')]);
      const e = edge(g, 'flow-88');
      assert.equal(e.scopeRelation, 'outgoing');
      assert.equal(e.transition.transitionKind, 'exception');
      assert.equal(e.transition.cleanup, undefined);
      assert.equal(e.target.endpointId, id('errorExit'));
      assert(g.hiddenInternalIds.includes(id('flow-55')));
      assert(g.hiddenInternalIds.includes(id('flow-56')));
    });
    test('save and await have separate exceptional paths', () => {
      const g = graph('body', []);
      assert.equal(edge(g, 'flow-60').source.endpointId, id('save'));
      assert.equal(edge(g, 'flow-61').source.endpointId, id('awaitSave'));
      assert.equal(edge(g, 'flow-60').target.endpointId, id('catchEntry'));
      assert.equal(edge(g, 'flow-61').target.endpointId, id('catchEntry'));
      assert.notEqual(edge(g, 'flow-60').source.id, edge(g, 'flow-61').source.id);
    });
    test('known but omitted endpoint is not an external boundary', () => {
      const g = graph('skipBranch', [placement('skipContinue')]);
      assert.equal(edge(g, 'flow-19').source.reason, 'unrepresented-in-scope');
      assert.equal(edge(g, 'flow-20').target.reason, 'outside-scope');
    });
    test('budget overflow falls back rather than truncating graph', () => {
      const placements = [placement('finally', 'collapsed')];
      const full = graph('finally', placements);
      const g = reference.projectFlow([id('finally')], placements, { maxNodes: 48, maxEdges: 1 });
      assert.equal(g.kind, 'list-fallback');
      assert.equal(g.edges.length, 0);
      assert.deepEqual(
        g.omittedEdgeIds,
        full.edges.map((e) => e.transition.id),
      );
      assert.deepEqual(g.incidentIds, full.incidentIds);
      assert.deepEqual(g.hiddenInternalIds, full.hiddenInternalIds);
      const nodeLimit = reference.projectFlow([id('finally')], placements, {
        maxNodes: 1,
        maxEdges: 100,
      });
      assert.equal(nodeLimit.kind, 'list-fallback');
    });
    test('input order and placement order do not affect flow projection', () => {
      const placements = [placement('skipIncrement'), placement('skipContinue')];
      const reversed = new RelationshipReference(
        {
          ...snapshot,
          records: [...snapshot.records].reverse(),
          associations: [...snapshot.associations].reverse(),
        },
        registry,
      );
      assert.deepEqual(
        graph('skipBranch', placements),
        reversed.projectFlow([id('skipBranch')], [...placements].reverse(), budget),
      );
    });
    test('overlap, invalid focus, duplicate key and unsupported summary fail closed', () => {
      assert.throws(() =>
        graph('body', [placement('retry', 'collapsed'), placement('incAttempt')]),
      );
      assert.throws(() => graph('skipBranch', [placement('save')]));
      assert.throws(() => graph('body', [placement('save'), placement('save')]));
      assert.throws(() =>
        reference.projectFlow(
          [id('body')],
          [{ key: 'summary', roots: [id('load'), id('notFound')], mode: 'collapsed' }],
          budget,
        ),
      );
      assert.throws(() => reference.projectFlow([id('execute')], [], budget));
      assert.throws(() => reference.projectFlow([id('body')], [], { maxNodes: 0, maxEdges: 0 }));
    });
    test('core associations remain capability and implementation, not flow or containment edges', () => {
      const candidates = reference.coreAssociations();
      assert.equal(candidates.length, 2);
      assert(
        candidates.some(
          (c) =>
            c.family === 'capability' &&
            c.sourceId === id('service') &&
            c.targetId === id('process'),
        ),
      );
      assert(
        candidates.some(
          (c) =>
            c.family === 'implementation' &&
            c.sourceId === id('process') &&
            c.targetId === id('execute'),
        ),
      );
      assert(candidates.every((c) => c.supportIds.length === 1));
    });
    test('all real fixture invocations are unresolved, no invented target or effect', () => {
      const calls = snapshot.records.filter((r) => r.kind === 'CallSite');
      assert.equal(calls.length, 15);
      for (const call of calls) {
        const result = reference.invocation(call.id);
        assert.equal(result.status, 'unresolved');
        assert.equal(result.candidates.length, 0);
        assert.equal(result.writtenReferenceId, call.targetReferenceId);
      }
    });
    // Synthetic bindings exercise presentation logic only. They are NOT claims about the source or admitted snapshots.
    const save = record('save');
    assert(save.kind === 'CallSite');
    const execute = record('execute');
    assert(execute.kind === 'Callable');
    const constructor = record('constructor');
    assert(constructor.kind === 'Callable');
    const makeBinding = (
      name: string,
      level: Record_TargetBinding['bindingLevel'],
      callableId: Record_TargetBinding['callableId'],
      referenceId: Record_TargetBinding['referenceId'] = save.targetReferenceId,
    ): Record_TargetBinding => ({
      id: `synthetic-test-${name}` as Record_TargetBinding['id'],
      kind: 'TargetBinding',
      identity: { policy: 'fixture', key: `synthetic-test-${name}` },
      evidenceIds: [],
      referenceId,
      callableId,
      bindingLevel: level,
    });
    const withBindings = (bindings: readonly Record_TargetBinding[]): RelationshipReference => {
      const call: Record_CallSite = { ...save, applicableBindingIds: bindings.map((b) => b.id) };
      return new RelationshipReference(
        {
          ...snapshot,
          records: [...snapshot.records.filter((r) => r.id !== save.id), call, ...bindings],
        },
        registry,
      );
    };
    test('declared target does not become an implementation claim (synthetic)', () => {
      const b = makeBinding('declared', 'declared', execute.id);
      const r = withBindings([b]).invocation(save.id);
      assert.equal(r.status, 'declared-only');
      assert.equal(r.candidates.length, 1);
      assert.equal(r.candidates[0]!.qualification, 'declared-target');
      assert(r.candidates[0]!.supportIds.includes(b.id));
    });
    test('same binding outcome retains all support; different targets and binding levels remain separate (synthetic)', () => {
      const bs = [
        makeBinding('a', 'implementation', execute.id),
        makeBinding('b', 'implementation', execute.id),
        makeBinding('c', 'implementation', constructor.id),
        makeBinding('d', 'declared', execute.id),
      ];
      const r = withBindings(bs).invocation(save.id);
      assert.equal(r.status, 'implementation-candidates');
      assert.equal(r.candidates.length, 3);
      const x = r.candidates.find(
        (c) => c.targetId === execute.id && c.qualification === 'possible-implementation',
      );
      assert(x);
      assert(x.supportIds.includes(bs[0]!.id) && x.supportIds.includes(bs[1]!.id));
      assert.deepEqual(r, withBindings([...bs].reverse()).invocation(save.id));
    });
    test('binding attached to another written reference fails closed (synthetic)', () => {
      const find = record('find');
      assert(find.kind === 'CallSite');
      const bad = makeBinding('wrong', 'implementation', execute.id, find.targetReferenceId);
      assert.throws(() => withBindings([bad]).invocation(save.id));
    });
    test('context-qualified graph is rejected rather than silently unioned', () => {
      assert.throws(
        () =>
          new RelationshipReference(
            { ...snapshot, contexts: [{} as Snapshot['contexts'][number]] },
            registry,
          ),
      );
      assert.throws(
        () =>
          new RelationshipReference(
            {
              ...snapshot,
              records: [
                ...snapshot.records.filter((r) => r.id !== save.id),
                { ...save, contextId: 'synthetic-context' },
              ],
            },
            registry,
          ),
      );
    });
    test('wrong control-flow owner is rejected', () => {
      const t = record('flow-20');
      assert(t.kind === 'ControlFlowTransition');
      assert.throws(
        () =>
          new RelationshipReference(
            {
              ...snapshot,
              records: [
                ...snapshot.records.filter((r) => r.id !== t.id),
                { ...t, ownerId: constructor.id },
              ],
            },
            registry,
          ),
      );
    });
    console.log(`\n${passed}/${passed} checks passed. Fixture: ${snapshot.snapshotId}`);
    console.log(
      'Contextless reference only; synthetic bindings are test inputs, not source evidence. No production admission, transitive reachability or specialist derivation tests.',
    );
  }
}
await SirReferenceFiles.prepare();
RelationshipVerification.run(
  process.argv[2] === undefined
    ? fileURLToPath(new URL('../../../', import.meta.url))
    : resolve(process.argv[2]),
);
