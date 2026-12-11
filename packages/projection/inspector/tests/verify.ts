import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import type { Snapshot, Record_SourceRevision } from '@narys/semantic-model';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import type { ProjectionScene, GraphScene } from '../../contract/generated/model.ts';
import type { Binding, InspectorRequest, InspectorResponse, Selection } from '../src/model.ts';
import { InspectorReference } from '../src/reference.ts';
import { IdentityAllocator } from '@narys/semantic-model/reference/identity';
import { ReferenceInputs } from '../../reference-inputs.ts';
import { Draft202012SchemaGate } from '../../contract/src/schema-gate.ts';
import { SirReferenceFiles } from '../../reference-sir-files.ts';

class Verification {
  public static run(): void {
    const dir = fileURLToPath(new URL('../', import.meta.url));
    const file = (path: string): string | URL =>
      path.startsWith('@narys/semantic-model')
        ? new URL(import.meta.resolve(path))
        : resolve(dir, path);
    const read = (path: string): unknown => ReferenceInputs.json(file(path));
    const snapshot = new SirSnapshotSchema().decode(
      readFileSync(file('@narys/semantic-model/fixtures/bank-account.sir.json'), 'utf8'),
    );
    const sceneSchema = new Draft202012SchemaGate();
    const revision = snapshot.records.find((r) => r.id === snapshot.sourceRevisionId);
    assert(revision?.kind === 'SourceRevision');
    const bytes = readFileSync(
      new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.ts')),
    );
    const scenes = new Map<string, ProjectionScene>();
    for (const f of readdirSync(resolve(dir, '../contract/fixtures')).filter((f) =>
      f.endsWith('.scene.json'),
    ))
      scenes.set(
        f.replace('.scene.json', ''),
        sceneSchema.readScene(read(`../contract/fixtures/${f}`)),
      );
    const scene = (name: string): ProjectionScene => {
      const s = scenes.get(name);
      assert(s);
      return s;
    };
    const graph = (name: string): GraphScene => {
      const s = scene(name);
      assert(s.kind === 'graph');
      return s;
    };
    const node = (s: GraphScene, label: string): Selection => {
      const n = s.nodes.find((n) => n.label === label);
      assert(n, `missing ${label}`);
      return { kind: 'node', id: n.id };
    };
    const bind = (s: ProjectionScene, selection: Selection): Binding => ({
      schemaVersion: s.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: s.sceneId,
      selection,
    });
    let sourceReads = 0;
    const reader = {
      read: (repo: string, rev: string, path: string) => {
        sourceReads++;
        assert.equal(repo, revision.repositoryIdentifier);
        assert.equal(rev, revision.revisionIdentifier);
        assert.equal(path, 'fixtures/bank-account.ts');
        return bytes;
      },
    };
    const auth = { canRead: (r: Record_SourceRevision) => r.id === revision.id };
    const refs = new Map<string, InspectorReference>();
    const reference = (s: ProjectionScene): InspectorReference => {
      let ref = refs.get(s.sceneId);
      if (!ref) {
        ref = new InspectorReference(snapshot, s, reader, auth);
        refs.set(s.sceneId, ref);
      }
      return ref;
    };
    const fixtures: Record<string, { request: InspectorRequest; response: InspectorResponse }> = {};
    const example = (
      name: string,
      s: ProjectionScene,
      req: InspectorRequest,
    ): InspectorResponse => {
      const response = reference(s).inspect(req);
      fixtures[name] = { request: req, response };
      return response;
    };
    const getOverview = (name: string, s: ProjectionScene, selection: Selection) => {
      const response = example(name, s, { ...bind(s, selection), section: 'overview' });
      assert(response.section === 'overview');
      return response.data;
    };
    const save = graph('save-await'),
      saveSel = node(save, 'Persist bank account'),
      saveBind = bind(save, saveSel);
    const skip = graph('skip-collapsed'),
      cleanup = graph('cleanup-collapsed'),
      service = graph('service-capabilities');
    let passed = 0;
    const test = (name: string, fn: () => void): void => {
      fn();
      passed++;
      console.log(`PASS ${name}`);
    };
    test('pinned source schemas and types', () => {
      const pins = ReferenceInputs.digests(read('schemas/pins.json'));
      const paths: Record<string, string> = {
        projectionSchema: '../contract/generated/projection-scene.schema.json',
        sirSchema: '@narys/semantic-model/snapshot.schema.json',
        projectionTypes: '../contract/generated/model.ts',
        sirTypes: '@narys/semantic-model',
      };
      for (const [k, path] of Object.entries(paths))
        assert.equal(
          createHash('sha256')
            .update(readFileSync(file(path)))
            .digest('hex'),
          pins[k],
        );
    });
    const overview = getOverview('save-overview', save, saveSel);
    assert(overview.primary);
    const saveId = overview.primary.id;
    test('invocation keeps written target and unresolved binding separate', () => {
      assert(overview.detail.kind === 'invocation');
      assert.equal(overview.detail.writtenReferenceText, 'this.repository.save');
      assert.equal(overview.detail.resolution, 'unresolved');
      assert.deepEqual(overview.detail.bindings, []);
      assert.equal(overview.detail.effectAssessment, 'not-assessed-in-this-view');
      assert(overview.roles.some((r) => r.basis === 'inferred'));
      assert(
        overview.gapRecords.some((g) =>
          g.reason.includes('no concrete target binding, write effect'),
        ),
      );
    });
    test('fixture status and partial coverage remain independent', () => {
      assert.equal(fixtures['save-overview']!.response.sourceStatus, 'fixture');
      assert(overview.coverage.some((c) => c.status === 'partial' && c.subjectId === saveId));
      assert(overview.disclosures.some((d) => d.reason === 'unresolved-target'));
    });
    const assertions = example('save-assertions', save, {
      ...saveBind,
      section: 'assertions',
      page: { offset: 0, limit: 64 },
    });
    assert(assertions.section === 'assertions');
    const claimId = overview.roles[0]!.claimId;
    const claim = assertions.page.entries.find(
      (a) => a.kind === 'fact' && a.subjectId === claimId && a.object.value === 'inferred',
    );
    assert(claim);
    test('semantic claim retains its exact assertion and support count', () => {
      assert.equal(claim.supportCount, 1);
      assert.equal(assertions.page.totalKnown, overview.assertionCount);
    });
    const supports = example('claim-support', save, {
      ...saveBind,
      section: 'supports',
      assertionId: claim.id,
      page: { offset: 0, limit: 10 },
    });
    assert(supports.section === 'supports');
    const support = supports.page.entries[0]!;
    const citation = { kind: 'support' as const, assertionId: claim.id, supportId: support.id };
    test('claim basis and fixture provenance are not conflated', () => {
      assert.equal(support.basis, 'fixture');
      assert.equal(support.run.id, 'fixtureImport');
      assert.equal(support.evidenceCount, 1);
    });
    const evidence = example('claim-evidence', save, {
      ...saveBind,
      section: 'evidence',
      citation,
      page: { offset: 0, limit: 10 },
    });
    assert(evidence.section === 'evidence');
    const span = evidence.page.entries[0]!;
    test('evidence uses exact source revision and span', () => {
      assert.equal(span.origin, 'primary');
      assert.equal(span.startLine, 73);
      assert.equal(span.endLine, 73);
      assert.equal(span.revisionIdentifier, revision.revisionIdentifier);
      assert.equal(span.fileSha256, createHash('sha256').update(bytes).digest('hex'));
    });
    const sourceReq: InspectorRequest = {
      ...saveBind,
      section: 'source',
      citation,
      evidenceId: span.id,
    };
    const source = example('claim-source', save, sourceReq);
    assert(source.section === 'source');
    test('source excerpt matches the immutable byte interval', () => {
      assert(source.data.status === 'verified');
      assert.equal(
        source.data.excerpt,
        Buffer.from(bytes.subarray(span.startByte, span.endByteExclusive)).toString('utf8'),
      );
      assert.match(source.data.excerpt, /await this\.repository\.save\(account\)/);
    });
    const recordCitation = { kind: 'record' as const, recordId: saveId };
    const recordEvidence = example('record-evidence', save, {
      ...saveBind,
      section: 'evidence',
      citation: recordCitation,
      page: { offset: 0, limit: 10 },
    });
    assert(recordEvidence.section === 'evidence');
    test('record citation remains a separate route', () => {
      assert.equal(recordEvidence.citation.kind, 'record');
      assert.equal(recordEvidence.page.entries[0]!.id, span.id);
    });
    const subjects = example('save-subjects', save, {
      ...saveBind,
      section: 'subjects',
      page: { offset: 0, limit: 64 },
    });
    assert(subjects.section === 'subjects');
    test('contributing records retain independent identities', () => {
      assert(subjects.page.entries.some((s) => s.kind === 'record' && s.record.id === claimId));
      assert(
        subjects.page.entries.some((s) => s.kind === 'record' && s.record.recordKind === 'Await'),
      );
      assert(
        subjects.page.entries.some(
          (s) => s.kind === 'record' && s.record.recordKind === 'WrittenCallTargetReference',
        ),
      );
    });
    const continueEdge = skip.edges.find(
      (e) => e.kind === 'control-flow' && e.qualifier.transitionKind === 'continue',
    );
    assert(continueEdge?.kind === 'control-flow');
    const edgeView = getOverview('continue-edge', skip, { kind: 'edge', id: continueEdge.id });
    test('collapsed branch edge preserves canonical source and destination', () => {
      assert(edgeView.detail.kind === 'control-flow');
      assert.equal(edgeView.detail.qualifier.transitionKind, 'continue');
      assert.equal(
        edgeView.detail.target.id,
        skip.ports.find((p) => p.id === continueEdge.targetPortId)?.endpointId,
      );
      assert.equal(
        edgeView.detail.source.id,
        skip.ports.find((p) => p.id === continueEdge.sourcePortId)?.endpointId,
      );
      assert.equal(edgeView.detail.transitionId, continueEdge.transitionId);
    });
    const portView = getOverview('continue-port', skip, {
      kind: 'port',
      id: continueEdge.sourcePortId,
    });
    test('port inspection retains the exact selected transition endpoint', () => {
      assert(portView.detail.kind === 'control-flow');
      assert.equal(portView.detail.selectedPort?.id, continueEdge.sourcePortId);
      assert.equal(portView.detail.selectedPort?.reason, 'collapsed');
    });
    const cleanupEdges = cleanup.edges.filter(
      (e) => e.kind === 'control-flow' && e.qualifier.transitionKind === 'finally-resume',
    );
    test('all four pending cleanup tokens survive inspector projection', () => {
      const tokens = new Set<string>();
      for (const e of cleanupEdges) {
        assert(e.kind === 'control-flow');
        const d = getOverview(`cleanup-${e.qualifier.cleanup?.token}`, cleanup, {
          kind: 'edge',
          id: e.id,
        }).detail;
        assert(d.kind === 'control-flow' && d.qualifier.cleanup);
        assert.deepEqual(d.qualifier, e.qualifier);
        tokens.add(d.qualifier.cleanup.token);
      }
      assert.deepEqual([...tokens].sort(), [
        'handler-exception',
        'next-attempt',
        'propagate-error',
        'return-result',
      ]);
    });
    const operation = getOverview(
      'operation-contract',
      service,
      node(service, 'Process bank account'),
    );
    test('operation exposes actual input, outcome and implementation associations', () => {
      assert(operation.detail.kind === 'contract');
      assert(operation.detail.inputs.length > 0);
      assert(operation.detail.outcomes.length > 0);
      assert(operation.detail.implementations.some((r) => r.recordKind === 'Callable'));
    });
    const implementation = service.edges.find(
      (e) => e.kind === 'relation' && e.family === 'implementation',
    );
    assert(implementation?.kind === 'relation');
    const relation = getOverview('implementation-edge', service, {
      kind: 'edge',
      id: implementation.id,
    });
    test('association edge exposes the exact canonical witness', () => {
      assert(relation.detail.kind === 'relation');
      assert.deepEqual(relation.detail.contributions, implementation.contributions);
      const a = reference(service).inspect({
        ...bind(service, { kind: 'edge', id: implementation.id }),
        section: 'assertions',
        page: { offset: 0, limit: 64 },
      });
      assert(a.section === 'assertions');
      assert(
        a.page.entries.some(
          (x) => x.kind === 'association' && x.association.kind === 'ImplementedBy',
        ),
      );
    });
    const memberSel = node(skip, 'Skip this operation');
    const memberBind = bind(skip, memberSel);
    const members = example('collapsed-members', skip, {
      ...memberBind,
      section: 'members',
      page: { offset: 0, limit: 1 },
    });
    assert(members.section === 'members');
    test('represented members paginate without duplicating canonical records', () => {
      assert(members.page.totalKnown > 1);
      assert.equal(members.page.nextOffset, 1);
      const next = reference(skip).inspect({
        ...memberBind,
        section: 'members',
        page: { offset: 1, limit: 64 },
      });
      assert(next.section === 'members');
      assert.equal(next.page.entries.length + members.page.entries.length, members.page.totalKnown);
      assert(!next.page.entries.some((e) => e.id === members.page.entries[0]!.id));
    });
    const fallback = scene('budget-fallback');
    assert(fallback.kind === 'member-list');
    const fallbackSel = { kind: 'member' as const, id: fallback.page.entries[0]!.recordId };
    test('fallback member inspection retains scene disclosure separately', () => {
      const d = getOverview('fallback-member', fallback, fallbackSel);
      assert(d.sceneDisclosures.some((x) => x.reason === 'budget-omission'));
      assert.equal(d.primary?.id, fallbackSel.id);
    });
    test('boundary alias identifies the same canonical callable', () => {
      const d = getOverview('boundary-callable', service, node(service, 'execute'));
      assert.equal(d.placement?.identity, 'alias');
      assert.equal(d.primary?.recordKind, 'Callable');
      assert(d.detail.kind === 'contract' && d.detail.bodyId);
    });
    test('pagination is deterministic and bounded', () => {
      const req = { ...saveBind, section: 'assertions' as const, page: { offset: 0, limit: 2 } };
      const a = reference(save).inspect(req),
        b = reference(save).inspect(req);
      assert.deepEqual(a, b);
      assert(a.section === 'assertions' && a.page.entries.length === 2 && a.page.nextOffset === 2);
    });
    test('request cannot select another scene or arbitrary canonical record', () => {
      assert.throws(
        () => reference(save).inspect({ ...saveBind, sceneId: skip.sceneId, section: 'overview' }),
        /scene mismatch/,
      );
      assert.throws(
        () =>
          reference(save).inspect({
            ...saveBind,
            selection: { kind: 'node', id: saveId },
            section: 'overview',
          }),
        /unknown selected node/,
      );
      assert.throws(
        () => reference(save).inspect({ ...saveBind, snapshotId: 'latest', section: 'overview' }),
        /snapshot mismatch/,
      );
    });
    test('out-of-selection assertion, support and citation are rejected', () => {
      assert.throws(
        () =>
          reference(save).inspect({
            ...saveBind,
            section: 'supports',
            assertionId: 'assertion:bad',
            page: { offset: 0, limit: 10 },
          }),
        /assertion not in selection/,
      );
      assert.throws(
        () =>
          reference(save).inspect({
            ...saveBind,
            section: 'evidence',
            citation: { ...citation, supportId: 'support:bad' },
            page: { offset: 0, limit: 10 },
          }),
        /support not in assertion/,
      );
      assert.throws(
        () =>
          reference(save).inspect({
            ...saveBind,
            section: 'evidence',
            citation: { kind: 'record', recordId: revision.id },
            page: { offset: 0, limit: 10 },
          }),
        /record not in selection/,
      );
    });
    test('unrelated evidence cannot be read even when the record exists', () => {
      const other = snapshot.records.find((r) => r.kind === 'SourceSpan' && r.id !== span.id);
      assert(other);
      const before = sourceReads;
      assert.throws(
        () => reference(save).inspect({ ...sourceReq, evidenceId: other.id }),
        /evidence not in citation/,
      );
      assert.equal(sourceReads, before);
    });
    test('authorization precedes location disclosure and source read', () => {
      const denied = new InspectorReference(snapshot, save, reader, { canRead: () => false });
      const before = sourceReads;
      assert.throws(() => denied.inspect(sourceReq), /origin unauthorized/);
      assert.throws(
        () =>
          denied.inspect({
            ...saveBind,
            section: 'evidence',
            citation,
            page: { offset: 0, limit: 1 },
          }),
        /origin unauthorized/,
      );
      assert.equal(sourceReads, before);
    });
    test('missing or changed source never yields an excerpt', () => {
      const absent = new InspectorReference(
        snapshot,
        save,
        { read: () => undefined },
        auth,
      ).inspect(sourceReq);
      assert(
        absent.section === 'source' &&
          absent.data.status === 'unavailable' &&
          !('excerpt' in absent.data),
      );
      const changed = new InspectorReference(
        snapshot,
        save,
        { read: () => Buffer.concat([bytes, Buffer.from('x')]) },
        auth,
      ).inspect(sourceReq);
      assert(
        changed.section === 'source' &&
          changed.data.status === 'integrity-failure' &&
          !('excerpt' in changed.data),
      );
    });
    test('reject invalid page bounds', () => {
      for (const page of [
        { offset: -1, limit: 1 },
        { offset: 0, limit: 65 },
        { offset: 0, limit: 0 },
        { offset: 999999, limit: 1 },
      ])
        assert.throws(() => reference(save).inspect({ ...saveBind, section: 'assertions', page }));
    });
    test('caller cannot mutate trusted snapshot through a response', () => {
      const first = reference(save).inspect({ ...saveBind, section: 'overview' });
      assert(first.section === 'overview');
      const mutable = first.data.roles as unknown as unknown[];
      mutable.splice(0);
      assert.deepEqual(
        reference(save).inspect({ ...saveBind, section: 'overview' }),
        fixtures['save-overview']!.response,
      );
    });
    test('reject altered snapshot digest and unsupported context', () => {
      const clone = structuredClone(snapshot);
      (clone.records as unknown[]).pop();
      assert.throws(() => new InspectorReference(clone, save, reader, auth), /digest mismatch/);
      const changed = { ...snapshot, contexts: [{ id: 'unsupported' }] } as unknown as Snapshot;
      const { snapshotId: _, ...body } = changed;
      const pinned = { ...changed, snapshotId: IdentityAllocator.snapshot(body) };
      assert.throws(() => new InspectorReference(pinned, save, reader, auth));
    });
    // These are request/response golden pairs, not manually fabricated scenes.
    const fixturePath = resolve(dir, 'fixtures/inspector-cases.json');
    const serialized = JSON.stringify(fixtures, null, 2) + '\n';
    if (process.argv.includes('--write-fixtures')) writeFileSync(fixturePath, serialized);
    else assert.equal(readFileSync(fixturePath, 'utf8'), serialized);
    console.log(
      `PASS ${passed} checks; ${Object.keys(fixtures).length} serialized inspector request/response pairs`,
    );
  }
}
await SirReferenceFiles.prepare();
Verification.run();
