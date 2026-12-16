import { strict as assert } from 'node:assert';
import { SirProjection } from '@narys/projection/engine';
import type { ContextSelection } from '@narys/projection/model';
import { SirInspector } from '@narys/projection/inspector';
import type { ScopedExactScene } from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import type { Snapshot } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { highlightSource } from './source-highlights.mts';

type Files = ReadonlyMap<string, Buffer>;

// Bind each record to its own exact projected node, result, citation and verified excerpt.
export function captureSources(
  snapshot: Snapshot,
  files: Files,
  selected: ReadonlySet<string>,
  checkScene?: (recordId: string, scene: Extract<ScopedExactScene, { kind: 'graph' }>) => void,
  context: ContextSelection = { kind: 'contextless' },
) {
  const revision = snapshot.records.find((row) => row.id === snapshot.sourceRevisionId);
  assert(revision?.kind === 'SourceRevision');
  const origin = {
    repository: revision.repositoryIdentifier,
    revision: revision.revisionIdentifier,
  };
  const provider = { read: (_: unknown, path: string) => files.get(path) };
  SirDraft.reconstruct(snapshot).verifyEvidence(provider, origin, []);
  const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), provider);
  const { snapshotId } = snapshot;
  const wire = new ScopedProjectionWire();
  const sources = snapshot.records.flatMap((record) => {
    if (!selected.has(record.id)) return [];
    const sql = record.kind.startsWith('sql_database.');
    const site = 'placement' in record && !!record.placement;
    assert(sql || record.kind === 'Callable' || site);
    const request = wire.request({
      schemaVersion: pins.version,
      scope: {
        snapshotId,
        anchor: { kind: 'record', recordId: record.id },
        lens: site ? 'behaviour' : 'structure',
        perspective: sql ? 'data' : site ? 'behaviour' : 'implementation',
        context,
        route: [],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      mode: site ? 'control-flow' : 'architecture',
      detail: 'overview',
      budget: { maxPrimary: 128, maxNodes: 256, maxEdges: 512 },
      expandedNodeIds: [],
    });
    const projection = SirProjection.forScopedRequest(snapshot, request, 'fixture');
    const view = wire.scene(projection.scene(request));
    assert(view.kind === 'graph');
    const node = view.nodes.find((n) => n.identity === 'primary' && n.primaryId === record.id);
    assert(node?.identity === 'primary', 'Missing primary ' + record.kind);
    checkScene?.(record.id, view);
    const inspector = new SirInspector(snapshot, view, evidence, (set) => projection.members(set));
    const read = {
      schemaVersion: view.schemaVersion,
      snapshotId,
      sceneId: view.sceneId,
      selection: { kind: 'node', id: node.id },
      section: 'source',
      citation: { kind: 'record', recordId: record.id },
      evidenceId: record.evidenceIds[0],
    } as const;
    const resultId = 'result:' + CanonicalIdentity.sha256(CanonicalIdentity.serialize(view));
    const response = wire.inspectionResponse(
      wire.inspection({ ...inspector.inspect(read), resultId }),
    );
    assert(response.section === 'source' && response.data.status === 'verified');
    const { scopeId, context: resolved, sourceStatus, data } = response;
    const binding = {
      target: { node, request: read, resultId, scopeId, context: resolved, sourceStatus },
      path: data.location.path,
      startLine: data.location.startLine,
      highlights: highlightSource(data, files),
    };
    return [{ binding, response }];
  });
  assert.equal(sources.length, selected.size);
  return sources;
}
