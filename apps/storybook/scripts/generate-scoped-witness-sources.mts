import { strict as assert } from 'node:assert';
import { writeFileSync } from 'node:fs';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import type { ProjectionInspectionRequest } from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { BackendSqlFixture } from '../../narys/tests/support/backend-sql-fixture';
import { NextComponentFixture } from '../../narys/tests/support/next-component-fixture';
import { AuthHandoffFixture } from '../../narys/tests/support/auth-handoff-fixture';
import { EventBindingFixture } from '../../narys/tests/support/event-binding-fixture';

async function build(
  {
    draft,
    primary,
    source,
  }: Pick<ReturnType<typeof BackendSqlFixture.open>, 'draft' | 'primary' | 'source'>,
  example: {
    readonly anchor: string;
    readonly family: 'effect' | 'framework-reference' | 'authorization' | 'event-binding';
    readonly claim: string;
    readonly evidence: string;
    readonly sourcePattern: RegExp;
    readonly target?: string;
    readonly gate?: string;
  },
) {
  const snapshot = draft.candidate();
  const wire = new ScopedProjectionWire();
  const initial = wire.request({
    schemaVersion: pins.version,
    scope: {
      snapshotId: snapshot.snapshotId,
      anchor: { kind: 'record', recordId: example.anchor },
      lens: 'structure',
      perspective: 'architecture',
      context: { kind: 'contextless' },
      route: [],
      policyDigest: pins.policyDigest,
      policyVersion: pins.version,
    },
    detail: 'overview',
    mode: 'architecture',
    expandedNodeIds: [],
    budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
  });
  const control = new StructureReadBudget({
    statements: 400,
    rows: 5000,
    items: 20000,
    bytes: 5_000_000,
    timeoutMs: 3000,
  });
  const reader = new InMemoryStructureFacts(snapshot, control);
  const facts = await VerifiedStructureFacts.collect(reader, initial, control);
  assert(facts.kind === 'ready');
  const view = wire.scene(
    SirProjection.forScopedRequest(facts.value, initial, 'fixture').scene(initial),
  );
  assert(view.kind === 'graph');
  const edge = view.edges.find(
    (candidate) =>
      candidate.kind === 'relation' &&
      candidate.family === example.family &&
      (example.gate === undefined ||
        candidate.contributions.some(({ qualifierIds }) =>
          qualifierIds.includes(example.gate ?? ''),
        )),
  );
  const operation = view.nodes.find(
    (node) => node.identity === 'primary' && node.primaryId === example.anchor,
  );
  assert(operation !== undefined);
  if (example.target !== undefined) {
    assert(edge?.kind === 'relation');
    assert.equal(edge.contributions[0]?.targetId, example.target);
  } else assert.equal(edge, undefined);
  const digest = CanonicalIdentity.sha256(CanonicalIdentity.serialize(view));
  const projection = wire.result({
    kind: 'exact',
    schemaVersion: pins.version,
    view,
    scopeId: view.scopeId,
    resultId: `result:${digest}`,
    resultHandle: `${digest}.fixture`,
    expiresAt: Number.MAX_SAFE_INTEGER,
  });
  const evidence = new PinnedEvidence(EvidenceRevisions.create(primary, []), source);
  const selection =
    edge === undefined
      ? { kind: 'node' as const, id: operation.id }
      : { kind: 'edge' as const, id: edge.id };
  const citation = { kind: 'record', recordId: example.claim } as const;
  const common = {
    selection,
    schemaVersion: view.schemaVersion,
    snapshotId: snapshot.snapshotId,
    sceneId: view.sceneId,
  };
  const requests = [
    { ...common, section: 'overview' },
    { ...common, section: 'evidence', citation, page: { offset: 0, limit: 20 } },
    { ...common, section: 'source', citation, evidenceId: example.evidence },
    ...(edge === undefined
      ? [
          {
            ...common,
            section: 'evidence' as const,
            citation: { kind: 'record' as const, recordId: example.anchor },
            page: { offset: 0, limit: 20 },
          },
        ]
      : []),
  ] as const satisfies readonly ProjectionInspectionRequest[];
  const inspections = [];
  for (const request of requests) {
    const selected = await VerifiedStructureSelection.collect(
      reader,
      facts.value,
      view,
      request,
      control,
    );
    assert(selected.kind === 'ready');
    const response = SirInspector.forStructure(selected.value, evidence).inspect(request);
    if (
      example.family === 'effect' &&
      example.target === undefined &&
      response.section === 'overview'
    ) {
      assert.deepEqual(response.data.unresolvedWrites, [
        { claimId: example.claim, writtenTarget: 'files' },
      ]);
    }
    if (response.section === 'source') {
      assert(response.data.status === 'verified');
      assert.match(response.data.excerpt, example.sourcePattern);
    }
    inspections.push({
      request: wire.inspectorRequest({ ...request, resultHandle: projection.resultHandle }),
      response: wire.inspection({ ...response, resultId: projection.resultId }),
    });
  }
  return { projection, selectionId: selection.id, inspections };
}

const sql = (fixture: ReturnType<typeof BackendSqlFixture.open>) =>
  ({
    anchor: fixture.id('apiPost'),
    family: 'effect',
    claim: fixture.id('apiClaim'),
    evidence: fixture.id('source-insertSql'),
    sourcePattern: /INSERT INTO files/,
  }) as const;
const fastify = BackendSqlFixture.open('fastify');
const flask = BackendSqlFixture.open('flask-unresolved');
writeFileSync(
  new URL('../src/golden/scoped-backend-sql.json', import.meta.url),
  JSON.stringify({
    resolved: await build(fastify, { ...sql(fastify), target: fastify.id('filesTable') }),
    unresolved: await build(flask, sql(flask)),
  }) + '\n',
);

const nextComponent = NextComponentFixture.open(true);
const component = await build(nextComponent, {
  anchor: nextComponent.id('page-module'),
  family: 'framework-reference',
  claim: nextComponent.id('panel-use'),
  evidence: nextComponent.id('panel-use-span'),
  sourcePattern: /<StatusPanel initialLabel="ready"/,
  target: nextComponent.id('panel-module'),
});
writeFileSync(
  new URL('../src/golden/scoped-next-component.json', import.meta.url),
  JSON.stringify(component) + '\n',
);

const auth = AuthHandoffFixture.open(true);
const gate = auth.gates[1];
assert(gate !== undefined);
const authorization = await build(auth, {
  anchor: auth.operation,
  family: 'authorization',
  claim: auth.claim,
  evidence: auth.sourceSpan,
  sourcePattern: /authorize\(role\)/,
  target: auth.target,
  gate,
});
writeFileSync(
  new URL('../src/golden/scoped-authorization.json', import.meta.url),
  JSON.stringify(authorization) + '\n',
);

const event = EventBindingFixture.open(true);
const eventBinding = await build(event, {
  anchor: event.id('submit'),
  family: 'event-binding',
  claim: event.id('binding'),
  evidence: event.id('binding-span'),
  sourcePattern: /addEventListener\("submit", handleSetupSubmit\)/,
  target: event.id('handler'),
});
writeFileSync(
  new URL('../src/golden/scoped-event-binding.json', import.meta.url),
  JSON.stringify(eventBinding) + '\n',
);
