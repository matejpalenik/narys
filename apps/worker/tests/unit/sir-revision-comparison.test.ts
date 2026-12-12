import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { RecordKinds } from '@narys/semantic-model/vocabulary';
import { RevisionComparison } from '../../src/feature/semantic-model/domain/revision-comparison';

const repository = 'sample/repo';
const previous = { repository, revision: 'git:aaaa' };
const current = { repository, revision: 'git:bbbb' };
const first = CanonicalIdentity.recordId<typeof RecordKinds.Callable>(previous, {
  policy: 'source-declaration',
  key: 'first',
});
const second = CanonicalIdentity.recordId<typeof RecordKinds.Callable>(current, {
  policy: 'source-declaration',
  key: 'second',
});
const evidence = CanonicalIdentity.sha256('return 1');
const baseline = {
  snapshotId: CanonicalIdentity.snapshotId(previous),
  repository,
  completeness: 'complete' as const,
  records: [
    {
      id: first,
      path: 'src/old.ts',
      startByte: 13,
      symbol: 'Account.balance',
      signature: '(): number',
      digest: evidence,
    },
  ],
};
const target = {
  snapshotId: CanonicalIdentity.snapshotId(current),
  repository,
  completeness: 'partial' as const,
  records: [
    {
      id: second,
      path: 'src/new.ts',
      startByte: 73,
      symbol: 'Account.balance',
      signature: '(): number',
      digest: evidence,
    },
  ],
};

describe('conservative revision comparison', () => {
  it('uses an exact rename witness and distinguishes relocation from changed software', () => {
    expect(
      RevisionComparison.between(baseline, target, [{ from: 'src/old.ts', to: 'src/new.ts' }])
        .changes,
    ).toEqual([{ kind: 'relocated', baseline: first, target: second }]);
    const shifted = {
      ...target,
      records: target.records.map((record) => ({ ...record, path: 'src/old.ts' })),
    };
    expect(RevisionComparison.between(baseline, shifted).changes).toEqual([
      { kind: 'unchanged', baseline: first, target: second },
    ]);
  });

  it('does not interpret missing knowledge in a partial target as a deleted declaration', () => {
    const missing = { ...target, records: [] };
    expect(RevisionComparison.between(baseline, missing).changes).toEqual([
      { kind: 'undetermined', baseline: first, reason: 'insufficient-coverage' },
    ]);
  });

  it('makes an ambiguous declaration correspondence explicit', () => {
    const additionallyObserved = CanonicalIdentity.recordId<typeof RecordKinds.Callable>(current, {
      policy: 'source-declaration',
      key: 'different',
    });
    const ambiguous = {
      ...target,
      records: target.records.flatMap((record) => [
        record,
        { ...record, id: additionallyObserved },
      ]),
    };
    expect(
      RevisionComparison.between(baseline, ambiguous, [{ from: 'src/old.ts', to: 'src/new.ts' }])
        .changes,
    ).toEqual([{ kind: 'undetermined', baseline: first, reason: 'ambiguous-correspondence' }]);
  });
});
