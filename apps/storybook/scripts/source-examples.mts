import { strict as assert } from 'node:assert';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector } from '@narys/projection/inspector';
import type { SourceResult } from '@narys/projection/inspector-model';
import type { ScopedProjectionRequest } from '@narys/projection/scoped-model';
import type { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { highlightSource } from './source-highlights.mts';
import { TypeScriptSirAnalysis } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { source } from './taskboard-source.mts';

// No span in the pinned TaskBoard SIR is large enough to exercise the wire limit.
export function oversizedSource(wire: ScopedProjectionWire, template: ScopedProjectionRequest) {
  const path = 'src/labels.ts';
  const entries = Array.from({ length: 200 }, (_, i) => `  task${i}: 'Task number ${i}',`);
  const bytes = Buffer.from(['export const labels = {', ...entries, '};'].join('\n'));
  const origin = {
    repository: 'fixture/source-limit',
    revision: 'sha256:' + CanonicalIdentity.sha256(bytes),
  };
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00.000Z',
      files: [{ path, bytes }],
    })
    .candidate();
  const record = snapshot.records.find((row) => row.kind === 'SourceModule');
  assert(record?.kind === 'SourceModule' && record.evidenceIds.length === 1);
  const request = wire.request({
    ...template,
    scope: {
      ...template.scope,
      snapshotId: snapshot.snapshotId,
      anchor: { kind: 'record', recordId: record.id },
    },
  });
  const projection = SirProjection.forScopedRequest(snapshot, request, 'fixture');
  const scene = wire.scene(projection.scene(request));
  assert(scene.kind === 'graph');
  const node = scene.nodes.find(
    (item) => item.identity === 'primary' && item.primaryId === record.id,
  );
  assert(node);
  const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
    read: (_, file) => (file === path ? bytes : undefined),
  });
  const inspector = new SirInspector(snapshot, scene, evidence, (set) => projection.members(set));
  const response = inspector.inspect({
    schemaVersion: scene.schemaVersion,
    snapshotId: snapshot.snapshotId,
    sceneId: scene.sceneId,
    selection: { kind: 'node', id: node.id },
    section: 'source',
    citation: { kind: 'record', recordId: record.id },
    evidenceId: record.evidenceIds[0],
  });
  assert(response.section === 'source' && response.data.status === 'verified');
  assert.equal(response.data.excerpt, bytes.toString());
  const bounded = wire.inspection({
    ...response,
    resultId: 'result:' + CanonicalIdentity.sha256(CanonicalIdentity.serialize(scene)),
  });
  assert(bounded.section === 'source' && bounded.data.status === 'too-large');
  assert(!('excerpt' in bounded.data));
  return bounded.data;
}

export function sourceHighlights(data: Extract<SourceResult, { status: 'verified' }>) {
  return highlightSource(data, source);
}
