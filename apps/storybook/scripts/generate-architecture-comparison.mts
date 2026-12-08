import { strict as assert } from 'node:assert';
import { writeFileSync } from 'node:fs';
import {
  ArchitectureComparison,
  type ArchitectureRevision,
} from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirRevisionDeclarations } from '../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { TypeScriptSirAnalysis } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

function revision(commit: string, file: string, code: string): ArchitectureRevision {
  const origin = { repository: 'fixture/checked-architecture-comparison', revision: commit };
  const files = new Map([
    ['index.ts', Buffer.from('export function main() { return 7; }')],
    [file, Buffer.from(code)],
  ]);
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00.000Z',
      files: [...files].map(([path, bytes]) => ({ path, bytes })),
    })
    .candidate();
  const { snapshotId: _, ...body } = snapshot;
  // The authored fixture assesses the full two-file inventory on this side.
  const assessed = {
    ...body,
    coverage: [
      ...body.coverage.filter(
        ({ subjectId, analysis }) =>
          subjectId !== body.sourceRevisionId || analysis !== 'structure',
      ),
      { subjectId: body.sourceRevisionId, analysis: 'structure', status: 'complete', gapIds: [] },
    ],
  };
  const draft = SirDraft.reconstruct(
    new SirSnapshotSchema().payload({
      ...assessed,
      snapshotId: CanonicalIdentity.snapshotId(assessed),
    }),
  );
  draft.verifyEvidence({ read: (_origin, path) => files.get(path) }, origin, []);
  const architecture = SirRevisionDeclarations.collect(draft.candidate(), files).architecture;
  assert(architecture !== undefined);
  return architecture;
}

const baseline = revision(
  '8'.repeat(40),
  'queue.ts',
  'export function readLegacyQueue() { return 2; }',
);
const target = revision('9'.repeat(40), 'cache.ts', 'export function readNewCache() { return 3; }');
const compared = ArchitectureComparison.compare(baseline, target, {
  kind: 'branch-landing',
  integrationId: 'checked-module-inventory',
});
const { subjectChanges, relationshipChanges, ...pair } = compared;
const changes = subjectChanges.filter(({ kind }) => kind !== 'unchanged');
const relationships = relationshipChanges.filter(({ kind }) => kind !== 'unchanged');
assert.deepEqual(
  relationships.map(({ kind }) => kind),
  ['removed', 'added'],
);
const labels = ({ subjects }: ArchitectureRevision) =>
  subjects.map(({ id, label }) => ({ id, label }));

writeFileSync(
  new URL('../src/golden/architecture-comparison.json', import.meta.url),
  JSON.stringify({
    ...pair,
    subjectCount: subjectChanges.length,
    relationshipCount: relationshipChanges.length,
    changedSubjectCount: changes.length,
    changedRelationshipCount: relationships.length,
    subjectChanges: changes,
    relationshipChanges: relationships,
    relationshipLabels: { baseline: labels(baseline), target: labels(target) },
  }) + '\n',
);
