import type { RecordId } from '@narys/semantic-model';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  ArchitectureComparison,
  type ArchitectureRevision,
} from '@narys/semantic-model/domain/architecture-comparison';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirRevisionDeclarations } from '../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { TypeScriptSirAnalysis } from '../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

class ArchitectureComparisonFixture {
  private constructor() {}

  public static revision(
    this: void,
    commit: string,
    file: string,
    code: string,
  ): ArchitectureRevision {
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

  public static labels(
    this: void,
    { subjects }: ArchitectureRevision,
  ): readonly { readonly id: RecordId; readonly label: string }[] {
    return subjects.map(({ id, label }) => ({ id, label }));
  }
}

const baseline = ArchitectureComparisonFixture.revision(
  '8'.repeat(40),
  'queue.ts',
  'export function readLegacyQueue() { return 2; }',
);
const target = ArchitectureComparisonFixture.revision(
  '9'.repeat(40),
  'cache.ts',
  'export function readNewCache() { return 3; }',
);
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

const destination = new URL('../src/golden/architecture-comparison.json', import.meta.url);
const serialized =
  JSON.stringify({
    ...pair,
    subjectCount: subjectChanges.length,
    relationshipCount: relationshipChanges.length,
    changedSubjectCount: changes.length,
    changedRelationshipCount: relationships.length,
    subjectChanges: changes,
    relationshipChanges: relationships,
    relationshipLabels: {
      baseline: ArchitectureComparisonFixture.labels(baseline),
      target: ArchitectureComparisonFixture.labels(target),
    },
  }) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(destination, 'utf8'), serialized);
else writeFileSync(destination, serialized);
