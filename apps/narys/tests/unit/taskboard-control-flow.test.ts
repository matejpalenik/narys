import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import pins from '@narys/projection/scoped-policy-pins.json';
import type { Record_ControlFlowTransition, SirRecord } from '@narys/semantic-model';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const fixture = new URL('../../../storybook/fixtures/taskboard/', import.meta.url);
const schema = new SirSnapshotSchema();
const snapshot = schema.decode(readFileSync(new URL('taskboard.draft4.sir.json', fixture), 'utf8'));
const previous = schema.decode(
  gunzipSync(readFileSync(new URL('taskboard.missing-flow.sir.json.gz', fixture))).toString(),
);
const source = { read: (_origin: unknown, path: string) => readFileSync(new URL(path, fixture)) };
const origin = {
  repository: 'fixture/taskboard',
  revision: 'sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82',
};
const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
const wire = new ScopedProjectionWire();
const records = new Map<string, SirRecord>(snapshot.records.map((r) => [r.id, r]));
type Transfer = Record_ControlFlowTransition;

class Body {
  public static request(operation: string) {
    const operations = snapshot.records.filter(
      (r) => r.kind === 'Operation' && r.descriptiveName === operation,
    );
    assert(operations.length === 1 && operations[0]);
    const id = operations[0].id;
    const exposed = snapshot.associations.find(
      (a) => a.kind === 'ExposesOperation' && a.targetId === id,
    );
    const implemented = snapshot.associations.find(
      (a) => a.kind === 'ImplementedBy' && a.sourceId === id,
    );
    assert(exposed && implemented);
    const member = snapshot.associations.find(
      (a) =>
        a.kind === 'StructuralPart' &&
        a.targetId === exposed.sourceId &&
        records.get(a.sourceId)?.descriptiveName === 'TaskBoard Next.js application',
    );
    assert(member);
    return wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: implemented.targetId },
        lens: 'body',
        perspective: 'behaviour',
        context: { kind: 'contextless' },
        route: [
          {
            kind: 'structure',
            fromId: member.sourceId,
            toId: member.targetId,
            supportIds: [member.id],
          },
          { kind: 'capabilities', fromId: exposed.sourceId, toId: id, supportIds: [exposed.id] },
          {
            kind: 'implementations',
            fromId: id,
            toId: implemented.targetId,
            supportIds: [implemented.id],
          },
        ],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      mode: 'control-flow',
      detail: 'detailed',
      expandedNodeIds: [],
      budget: { maxPrimary: 128, maxNodes: 256, maxEdges: 512 },
    });
  }

  public static text(id: string): string {
    const record = records.get(id);
    assert(record);
    const span = records.get(record.evidenceIds[0] ?? '');
    assert(span?.kind === 'SourceSpan');
    return source
      .read(origin, span.path)
      .subarray(span.startByte, span.endByteExclusive)
      .toString();
  }

  public static flow(operation: string) {
    const { scope } = Body.request(operation);
    assert(scope.anchor.kind === 'record');
    const owner = scope.anchor.recordId;
    return snapshot.records
      .filter((r) => r.kind === 'ControlFlowTransition')
      .filter((e) => e.ownerId === owner);
  }

  // Follow transfers from the unique root, without consulting lexical order or captions.
  public static run(edges: readonly Transfer[], choices: readonly boolean[]) {
    const entry = edges.find((e) => {
      const from = records.get(e.sourceId);
      if (from?.kind !== 'ControlPoint' || from.pointKind !== 'entry') return false;
      const region = records.get(from.regionId);
      return region?.kind === 'Sequence' && region.placement.kind === 'root';
    });
    assert(entry);
    let id = entry.sourceId;
    const guards: string[] = [];
    const steps: string[] = [];
    for (let i = 0; i <= edges.length; i++) {
      const node = records.get(id);
      assert(node);
      const exits = edges.filter((e) => e.sourceId === id);
      if (node.kind === 'ControlPoint' && node.pointKind === 'exit') {
        assert.equal(exits.length, 0);
        assert.equal(guards.length, choices.length);
        return { guards, steps };
      }
      if (node.kind === 'Return')
        assert.deepEqual(
          exits.map((e) => e.transitionKind),
          ['return'],
        );
      if (node.kind !== 'ControlPoint') steps.push(Body.text(node.id));
      for (const edge of exits) {
        assert(edge.evidenceIds.length && edge.ownerId === entry.ownerId);
        if (edge.transitionKind === 'exception') {
          const target = records.get(edge.targetId);
          assert(target?.kind === 'ControlPoint' && target.pointKind === 'exception-exit');
        }
      }
      const ordinary = exits.filter((e) => e.transitionKind !== 'exception');
      const decision = ordinary.find((e) => e.guardId !== undefined);
      if (decision) {
        const guard = records.get(decision.guardId ?? '');
        assert(guard?.kind === 'GuardCondition' && guard.guardExpression);
        assert.deepEqual(ordinary.map((e) => e.transitionKind).sort(), ['false', 'true']);
        assert(ordinary.every((e) => e.guardId === guard.id));
        const choice = choices[guards.length];
        assert.notEqual(choice, undefined);
        guards.push(guard.guardExpression);
        const selected = ordinary.find((e) => e.transitionKind === String(choice));
        assert(selected);
        id = selected.targetId;
      } else {
        assert(ordinary.length === 1 && ordinary[0]);
        id = ordinary[0].targetId;
      }
    }
    throw Error('Unexpected cycle');
  }
}

const checks = [
  '!user',
  '!access.mayEdit(user, projectId)',
  "typeof input !== 'object'",
  'input === null',
  "!('title' in input)",
  "typeof input.title !== 'string'",
  '!input.title.trim()',
];
const post = Body.flow('Create task');
const allowed = checks.map(() => false);
const created = 'tasks.create(projectId, input.title.trim())';

it('preserves established transfers and partial iteration limits across the two pins', () => {
  const established = previous.records.filter((r) => r.kind === 'ControlFlowTransition');
  const owners = new Set(established.map((t) => t.ownerId));
  const retained = snapshot.records.filter(
    (r) => r.kind === 'ControlFlowTransition' && owners.has(r.ownerId),
  );
  expect(retained).toEqual(established);
  for (const id of owners) {
    const assessments = (input: typeof snapshot) =>
      input.coverage.filter((c) => c.subjectId === id && c.analysis === 'behavior');
    expect(assessments(snapshot)).toEqual(assessments(previous));
  }
});

it('terminates every rejected POST at its own response before later calls and unsafe operands', () => {
  const validation = [
    "'title' in input",
    'input.title',
    'input.title',
    'input.title.trim',
    'input.title.trim()',
  ];
  for (const [index, status] of [401, 403, 400, 400, 400, 400, 400].entries()) {
    const trace = Body.run(post, [...allowed.slice(0, index), true]);
    expect(trace.guards).toEqual(checks.slice(0, index + 1));
    expect(trace.steps.at(-1)).toBe(
      'return new Response(null, { status: ' + String(status) + ' });',
    );
    expect(trace.steps.includes('access.mayEdit(user, projectId)')).toBe(index > 0);
    expect(trace.steps.includes('request.json()')).toBe(index > 1);
    expect(trace.steps.filter((step) => validation.includes(step))).toEqual(
      validation.slice(0, [0, 0, 0, 0, 1, 2, 5][index]),
    );
    expect(trace.steps).not.toContain(created);
  }
  const success = Body.run(post, allowed);
  expect(success.guards).toEqual(checks);
  expect(success.steps.slice(-9)).toEqual([
    'Response.json',
    'tasks.create',
    'input.title',
    'input.title.trim',
    'input.title.trim()',
    created,
    'await ' + created,
    'Response.json(await ' + created + ', { status: 201 })',
    'return Response.json(await ' + created + ', { status: 201 });',
  ]);
  expect(success.steps.filter((step) => step === created)).toHaveLength(1);
  expect(
    success.steps.filter(
      (step) => step.startsWith('request.json') || step.startsWith('await request.json'),
    ),
  ).toEqual([
    'request.json',
    'request.json()',
    'request.json().catch',
    'request.json().catch(() => undefined)',
    'await request.json().catch(() => undefined)',
  ]);
  for (const step of [
    'request.json()',
    'await request.json().catch(() => undefined)',
    created,
    'await ' + created,
  ]) {
    const exception = post.find(
      (e) => e.transitionKind === 'exception' && Body.text(e.sourceId) === step,
    );
    expect(exception).toBeDefined();
  }
});

it('keeps the cookie match, optional index, lookup, type guard and permission result within their owners', () => {
  const session = Body.flow('Resolve session');
  const absent = Body.run(session, [false, true]);
  expect(absent.steps.filter((s) => s.includes('match') && !s.startsWith('token ='))).toEqual([]);
  expect(absent.steps.at(-1)).toBe('return undefined;');
  const noMatch = Body.run(session, [true, false, true]);
  expect(noMatch.steps.filter((s) => s.endsWith('?.[1]') && !s.startsWith('token ='))).toEqual([]);
  for (const trace of [absent, noMatch])
    expect(trace.steps.some((s) => s.includes('.prepare'))).toBe(false);
  const none = Body.run(session, [true, true, false, false]);
  expect(none.steps.filter((s) => s.endsWith('?.[1]') && !s.startsWith('token ='))).toHaveLength(1);
  expect(none.steps.some((s) => s.endsWith('.get(token, Date.now())'))).toBe(true);
  expect(none.steps.slice(-2)).toEqual([
    'undefined',
    "return typeof session?.user_id === 'string' ? session.user_id : undefined;",
  ]);
  expect(none.steps).not.toContain('session?.user_id');
  const found = Body.run(session, [true, true, false, true, true]);
  expect(found.guards.at(-1)).toBe("typeof session?.user_id === 'string'");
  expect(found.steps.slice(-3, -1)).toEqual(['session?.user_id', 'session.user_id']);
  expect(Body.run(session, [true, true, false, true, false]).steps.slice(-3, -1)).toEqual([
    'session?.user_id',
    'undefined',
  ]);
  const access = Body.flow('Check project access');
  expect(Body.run(access, [false]).steps).not.toContain('membership?.can_edit');
  expect(Body.run(access, [true]).steps.slice(-2)).toEqual([
    'membership?.can_edit',
    'return membership?.can_edit === 1;',
  ]);
});

it('detects an inverted branch, missing evidence and a fabricated fallthrough in the path oracle', () => {
  const swapped = post.map((e) =>
    Body.text(e.id) === '!user' && e.guardId
      ? {
          ...e,
          transitionKind: e.transitionKind === 'true' ? ('false' as const) : ('true' as const),
        }
      : e,
  );
  expect(() => Body.run(swapped, [true])).toThrow();
  expect(() =>
    Body.run(
      post.map((e) => ({ ...e, evidenceIds: [] })),
      [true],
    ),
  ).toThrow();
  const exit = post.find(
    (e) => e.transitionKind === 'return' && Body.text(e.sourceId).includes('401'),
  );
  const create = post.find((e) => Body.text(e.sourceId) === created);
  assert(exit && create);
  expect(() =>
    Body.run([...post, { ...exit, targetId: create.sourceId, transitionKind: 'normal' }], [true]),
  ).toThrow();
});

it('retains the original source revision and rejects a different generation or lookalike implementation', () => {
  expect(SirDraft.reconstruct(previous).verifyEvidence(source, origin, [])).toBe(621);
  expect(previous.sourceRevisionId).toBe(snapshot.sourceRevisionId);
  expect(previous.snapshotId).not.toBe(snapshot.snapshotId);
  const request = Body.request('Create task');
  const stale = wire.request({
    ...request,
    scope: { ...request.scope, snapshotId: previous.snapshotId },
  });
  expect(() => SirProjection.forScopedRequest(snapshot, stale, 'fixture').scene(stale)).toThrow();
  const implementations = snapshot.records.filter(
    (r) => r.kind === 'Callable' && r.callableName === 'create',
  );
  expect(implementations.length).toBeGreaterThan(1);
  const fake = implementations.find((r) => Body.text(r.id).includes('INSERT INTO tasks'));
  assert(fake);
  const site = snapshot.records.find((r) => r.kind === 'CallSite' && Body.text(r.id) === created);
  assert(site?.kind === 'CallSite');
  const binding = records.get(site.applicableBindingIds[0] ?? '');
  assert(binding?.kind === 'TargetBinding' && binding.bindingLevel === 'declared');
  expect(Body.text(binding.callableId)).toContain('await this.repository.create(projectId, title)');
  const follow = (toId: string) => {
    const target = wire.request({
      ...request,
      scope: {
        ...request.scope,
        anchor: { kind: 'record', recordId: toId },
        route: [{ kind: 'referenced-target', fromId: site.id, toId, supportIds: [binding.id] }],
      },
    });
    return SirProjection.forScopedRequest(snapshot, target, 'fixture').scene(target);
  };
  expect(follow(binding.callableId).kind).toBe('graph');
  expect(() => follow(fake.id)).toThrow(/witness/u);
  const invalid = wire.request({
    ...request,
    scope: {
      ...request.scope,
      anchor: { kind: 'record', recordId: fake.id },
      route: request.scope.route.map((r) =>
        r.kind === 'implementations' ? { ...r, toId: fake.id } : r,
      ),
    },
  });
  expect(() =>
    SirProjection.forScopedRequest(snapshot, invalid, 'fixture').scene(invalid),
  ).toThrow();
});

it.each([
  ['Create task', "!('title' in input)", 53],
  ['Resolve session', '(session) ∉ {null, undefined}', 12],
  ['Check project access', '(membership) ∉ {null, undefined}', 19],
] as const)(
  'preserves every %s transfer and binds source on both readers',
  async (operation, expression, line) => {
    const request = Body.request(operation);
    const transfers = Body.flow(operation);
    assert(request.scope.anchor.kind === 'record');
    const ownerId = request.scope.anchor.recordId;
    const previousRequest = wire.request({
      ...request,
      scope: { ...request.scope, snapshotId: previous.snapshotId },
    });
    const old = SirProjection.forScopedRequest(previous, previousRequest, 'fixture').scene(
      previousRequest,
    );
    assert(old.kind === 'graph');
    expect(old.nodes.length).toBeGreaterThan(0);
    expect(old.edges.filter((e) => e.kind === 'control-flow')).toHaveLength(0);
    const gap = old.coverage.find((c) => c.subjectId === ownerId && c.analysis === 'behavior');
    expect(gap?.status).toBe('partial');
    expect(gap?.gapIds).toHaveLength(1);
    const project = async (input: typeof request) => {
      const budget = new StructureReadBudget({
        statements: 120,
        rows: 10000,
        items: 16000,
        bytes: 9_000_000,
        timeoutMs: 5000,
      });
      const reader = new InMemoryStructureFacts(snapshot, budget);
      const facts = await VerifiedStructureFacts.collect(reader, input, budget);
      assert(facts.kind === 'ready', JSON.stringify(facts.kind === 'ready' ? null : facts));
      const whole = wire.scene(
        SirProjection.forScopedRequest(snapshot, input, 'fixture').scene(input),
      );
      const scene = wire.scene(
        SirProjection.forScopedRequest(facts.value, input, 'fixture').scene(input),
      );
      expect(scene).toEqual(whole);
      assert(scene.kind === 'graph');
      expect(scene.coverage).toContainEqual({
        subjectId: ownerId,
        analysis: 'behavior',
        status: 'complete',
        gapIds: [],
      });
      const inventory = scene.flowInventory;
      assert(inventory?.incident.kind === 'inline' && inventory.hiddenInternal.kind === 'inline');
      expect(inventory.omitted).toEqual({ kind: 'inline', ids: [] });
      expect([...inventory.incident.ids].sort()).toEqual(transfers.map((e) => e.id).sort());
      const edges = scene.edges.filter((e) => e.kind === 'control-flow');
      expect([...edges.map((e) => e.transitionId), ...inventory.hiddenInternal.ids].sort()).toEqual(
        [...inventory.incident.ids].sort(),
      );
      for (const edge of edges) {
        const record = records.get(edge.transitionId);
        assert(record?.kind === 'ControlFlowTransition');
        expect(edge.ownerId).toBe(ownerId);
        expect(record.ownerId).toBe(ownerId);
        expect(record.evidenceIds.length).toBeGreaterThan(0);
        expect(edge.qualifier.transitionKind).toBe(record.transitionKind);
        expect(edge.qualifier.guardId).toBe(record.guardId);
        expect(scene.ports.find((p) => p.id === edge.sourcePortId)).toMatchObject({
          direction: 'out',
          endpointId: record.sourceId,
          transitionId: record.id,
        });
        expect(scene.ports.find((p) => p.id === edge.targetPortId)).toMatchObject({
          direction: 'in',
          endpointId: record.targetId,
          transitionId: record.id,
        });
      }
      return { scene, edges, reader, budget, facts: facts.value };
    };
    const collapsed = await project(request);
    const expand = collapsed.scene.nodes.find(
      (n) =>
        n.identity === 'primary' &&
        n.mode === 'collapsed' &&
        (operation === 'Create task'
          ? n.recordKind === 'Decision' && Body.text(n.primaryId).includes('input.title')
          : n.recordKind === 'Return'),
    );
    assert(expand);
    const expanded = await project(wire.request({ ...request, expandedNodeIds: [expand.id] }));
    expect(expanded.scene.scopeId).toBe(collapsed.scene.scopeId);
    expect(expanded.scene.sceneId).not.toBe(collapsed.scene.sceneId);
    expect(
      (await project(wire.request({ ...expanded.scene.request, expandedNodeIds: [] }))).scene,
    ).toEqual(collapsed.scene);
    const { scene, edges, reader, facts, budget } = await project(
      wire.request({ ...request, detail: 'implementation' }),
    );
    expect(edges.length).toBe(transfers.length);
    const edge = edges.find((e) => {
      const guard = records.get(e.qualifier.guardId ?? '');
      return (
        guard?.kind === 'GuardCondition' &&
        guard.guardExpression === expression &&
        e.qualifier.transitionKind === 'true'
      );
    });
    assert(edge);
    const transition = records.get(edge.transitionId);
    assert(transition?.kind === 'ControlFlowTransition' && transition.evidenceIds[0]);
    const binding = {
      schemaVersion: scene.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'edge', id: edge.id },
    } as const;
    const overview = { ...binding, section: 'overview' } as const;
    const inspector = new SirInspector(snapshot, scene, evidence);
    expect(inspector.inspect(overview)).toMatchObject({
      data: {
        detail: {
          kind: 'control-flow',
          transitionId: transition.id,
          ownerId,
          guardExpression: expression,
        },
      },
    });
    const read = {
      ...binding,
      section: 'source',
      citation: { kind: 'record', recordId: transition.id },
      evidenceId: transition.evidenceIds[0],
    } as const;
    const selected = await VerifiedStructureSelection.collect(reader, facts, scene, read, budget);
    assert(selected.kind === 'ready');
    const result = SirInspector.forStructure(selected.value, evidence).inspect(read);
    expect(result).toEqual(inspector.inspect(read));
    expect(result).toMatchObject({
      data: {
        status: 'verified',
        excerpt: Body.text(transition.id),
        location: { startLine: line },
      },
    });
    expect(() => inspector.inspect({ ...read, sceneId: collapsed.scene.sceneId })).toThrow();
    expect(() => inspector.inspect({ ...read, snapshotId: previous.snapshotId })).toThrow();
    const other = post.find(
      (t) => t.transitionKind === 'return' && Body.text(t.id).includes('401'),
    );
    assert(other?.evidenceIds[0]);
    expect(() => inspector.inspect({ ...read, evidenceId: other.evidenceIds[0] ?? '' })).toThrow();
    const missing = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
      read: () => undefined,
    });
    expect(new SirInspector(snapshot, scene, missing).inspect(read)).toMatchObject({
      data: { status: 'unavailable' },
    });
    const swapped = {
      ...scene,
      edges: scene.edges.map((e) =>
        e.id === edge.id
          ? { ...edge, qualifier: { ...edge.qualifier, transitionKind: 'false' as const } }
          : e,
      ),
    };
    expect(() => new SirInspector(snapshot, swapped, evidence).inspect(overview)).toThrow();
  },
);
