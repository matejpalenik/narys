// Exercise the running catalog with the same operator-selected, admitted exports.
// The oracle reads records and associations directly. No project names or expected counts.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { delimiter } from 'node:path';
import type { OverviewPage, OverviewScope } from '@narys/projection/overview-model';
import type { Snapshot } from '@narys/semantic-model';

const files = process.env.NARYS_STORYBOOK_SIR?.split(delimiter).filter(Boolean);
assert(files?.length, 'Supply the same NARYS_STORYBOOK_SIR list used to start the catalog.');
const endpoint = 'http://127.0.0.1:6006/__narys/overview';
const headers = { 'Sec-Fetch-Site': 'same-origin', 'x-narys-preview': '1' };
assert.equal((await fetch(endpoint)).status, 403);
const catalog = await fetch(endpoint, { headers });
assert.equal(catalog.status, 200);
assert.equal((await catalog.json()).length, files.length);

for (const [index, file] of files.entries()) {
  const source: Snapshot = JSON.parse(await readFile(file, 'utf8'));
  const records = new Map<string, Snapshot['records'][number]>(
    source.records.map((r) => [r.id, r]),
  );
  const links = new Map<string, Snapshot['associations'][number]>(
    source.associations.map((a) => [a.id, a]),
  );
  const outgoing = new Map<string, Snapshot['associations'][number][]>();
  const associationEvidence = new Map<string, Set<string>>();
  for (const a of source.associations) {
    const bucket = outgoing.get(a.sourceId) ?? [];
    bucket.push(a);
    outgoing.set(a.sourceId, bucket);
  }
  for (const assertion of source.provenance.associations) {
    associationEvidence.set(
      assertion.associationId,
      new Set(assertion.supports.flatMap((s) => s.evidenceIds)),
    );
  }
  const revision = records.get(source.sourceRevisionId);
  assert(revision?.kind === 'SourceRevision');
  const pages = new Set<string>();
  const projected = new Set<string>();
  let maxBytes = 0;
  let checkedCursor = false;
  async function traverse(scope: OverviewScope) {
    const params = new URLSearchParams({ index: String(index), scope: scope.kind });
    if (scope.kind !== 'overview') params.set('snapshot', source.snapshotId);
    if ('anchorId' in scope) params.set('anchor', scope.anchorId);
    const members: string[] = [];
    do {
      const url = endpoint + '?' + params;
      const response = await fetch(url, { headers });
      assert.equal(
        response.status,
        200,
        revision?.kind === 'SourceRevision'
          ? revision.repositoryIdentifier + ' / ' + scope.kind
          : scope.kind,
      );
      const body = await response.text();
      maxBytes = Math.max(maxBytes, Buffer.byteLength(body));
      const page: OverviewPage = JSON.parse(body);
      assert.equal(page.snapshotId, source.snapshotId);
      assert.equal(page.anchor?.recordId, 'anchorId' in scope ? scope.anchorId : undefined);
      assert(!pages.has(page.pageId), 'Repeated page or cyclic cursor');
      pages.add(page.pageId);
      const nodes = new Map<string, string>();
      for (const entry of page.anchor ? [page.anchor, ...page.entries] : page.entries) {
        nodes.set(entry.node.id, entry.recordId);
        const record = records.get(entry.recordId);
        assert(record && record.kind === entry.node.recordKind);
        for (const support of entry.node.membershipSupportIds) {
          const membership = links.get(support);
          assert(
            membership &&
              membership.sourceId === page.anchor?.recordId &&
              membership.targetId === entry.recordId,
          );
          assert(associationEvidence.get(support)?.size);
        }
        assert(entry.locations.length);
        for (const loc of entry.locations) {
          const span = records.get(loc.id);
          assert(span?.kind === 'SourceSpan' && span.revisionId === source.sourceRevisionId);
          assert.deepEqual(
            [loc.path, loc.startLine, loc.endLine],
            [span.path, span.startLine, span.endLine],
          );
          assert(record.evidenceIds.includes(span.id));
        }
      }
      for (const edge of page.edges) {
        assert(edge.contributions.length);
        for (const { witness, sourceId, targetId } of edge.contributions) {
          const key =
            witness.kind === 'association'
              ? witness.associationId
              : witness.kind === 'qualified'
                ? witness.recordId
                : null;
          assert(key);
          const citations = page.relationshipSources[key];
          assert(citations?.length);
          for (const loc of citations) {
            const span = records.get(loc.id);
            assert(span?.kind === 'SourceSpan' && span.revisionId === source.sourceRevisionId);
            assert.deepEqual(
              [loc.path, loc.startLine, loc.endLine],
              [span.path, span.startLine, span.endLine],
            );
          }
          assert.equal(nodes.get(edge.sourceNodeId), sourceId);
          assert.equal(nodes.get(edge.targetNodeId), targetId);
          if (witness.kind === 'association') {
            const a = links.get(witness.associationId);
            assert(
              citations.every((loc) => associationEvidence.get(witness.associationId)?.has(loc.id)),
            );
            assert(
              a &&
                a.kind === witness.associationKind &&
                a.sourceId === sourceId &&
                a.targetId === targetId,
            );
          } else {
            assert(witness.kind === 'qualified' && edge.family === 'module-reference');
            const resolution = records.get(witness.recordId);
            assert(
              resolution?.kind === 'ModuleReferenceResolution' && resolution.outcome === 'resolved',
            );
            const written = records.get(resolution.referenceId);
            assert(written?.kind === 'WrittenModuleReference' && written.moduleId === sourceId);
            assert(citations.every((loc) => written.evidenceIds.some((id) => id === loc.id)));
            assert.equal(witness.orderedWitness.at(-1), targetId);
            if (!resolution.nextResolutionId) assert.equal(resolution.locatedModuleId, targetId);
            assert(!projected.has(resolution.id));
            projected.add(resolution.id);
          }
        }
      }
      members.push(...page.entries.map((e) => e.recordId));
      if (!page.nextCursor) break;
      params.set('snapshot', source.snapshotId);
      params.set('cursor', page.nextCursor);
      if (!checkedCursor) {
        const tampered = new URLSearchParams(params);
        tampered.set('cursor', page.nextCursor + 'a');
        assert.equal((await fetch(endpoint + '?' + tampered, { headers })).status, 422);
        checkedCursor = true;
      }
    } while (true);
    return members;
  }
  const roots = await traverse({ kind: 'overview' });
  const modules = source.records.filter((r) => r.kind === 'SourceModule');
  const wanted = modules.map((m) => m.id).sort();
  const boundaries = source.records.filter((r) =>
    ['System', 'Application', 'Component', 'Resource', 'DataResource'].includes(r.kind),
  );
  if (!boundaries.length) assert.deepEqual(roots, wanted);
  else {
    assert.deepEqual(await traverse({ kind: 'modules' }), wanted);
    const nested = new Set<string>(
      source.associations.filter((a) => a.kind === 'StructuralPart').map((a) => a.targetId),
    );
    assert.deepEqual(
      roots,
      boundaries
        .filter((b) => !nested.has(b.id))
        .map((b) => b.id)
        .sort(),
    );
  }
  for (const record of source.records) {
    if (record.kind === 'SourceModule') {
      await traverse({ kind: 'references', anchorId: record.id });
      const children = await traverse({ kind: 'structure', anchorId: record.id });
      const targets = (outgoing.get(record.id) ?? [])
        .filter((a) => a.kind === 'Declares' || a.kind === 'StructuralPart')
        .map((a) => a.targetId);
      assert.deepEqual(children, [...new Set(targets)].sort());
    }
    if (
      record.kind === 'Application' ||
      record.kind === 'Component' ||
      record.kind === 'Operation'
    ) {
      const operation = record.kind === 'Operation';
      const rows = await traverse({
        kind: operation ? 'implementations' : 'capabilities',
        anchorId: record.id,
      });
      const targets = (outgoing.get(record.id) ?? [])
        .filter((a) => a.kind === (operation ? 'ImplementedBy' : 'ExposesOperation'))
        .map((a) => a.targetId);
      assert.deepEqual(rows, [...new Set(targets)].sort());
    }
  }
  const direct = source.records.filter(
    (r) =>
      r.kind === 'ModuleReferenceResolution' && r.outcome === 'resolved' && !r.nextResolutionId,
  );
  for (const r of direct) {
    if (r.kind !== 'ModuleReferenceResolution') continue;
    const ref = records.get(r.referenceId);
    if (ref?.kind === 'WrittenModuleReference' && ref.moduleId !== r.locatedModuleId)
      assert(projected.has(r.id), 'Missing resolved reference');
  }
  console.log(
    revision.repositoryIdentifier,
    revision.revisionIdentifier,
    JSON.stringify({
      records: source.records.length,
      modules: modules.length,
      declarations: source.associations.filter((a) => a.kind === 'Declares').length,
      boundaries: boundaries.length,
      operations: source.records.filter((r) => r.kind === 'Operation').length,
      references: projected.size,
      pages: pages.size,
      maxBytes,
    }),
  );
}
