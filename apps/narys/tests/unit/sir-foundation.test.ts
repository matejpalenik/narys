import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import {
  EvidenceRevisions,
  EvidenceVerificationError,
  PinnedEvidence,
} from '@narys/workspace/semantic-model/domain/source-evidence';

const golden = JSON.parse(
  readFileSync(
    new URL('../../../../packages/sir/executable/generated/bank-account.sir.json', import.meta.url),
    'utf8',
  ),
) as { readonly snapshotId: string; readonly records: readonly unknown[] };

describe('canonical identity', () => {
  it('reproduces the published reference digest regardless of record ordering', () => {
    const { snapshotId, records, ...body } = golden;
    expect(CanonicalIdentity.snapshotId({ ...body, records })).toBe(snapshotId);
    expect(CanonicalIdentity.snapshotId({ ...body, records: [...records].reverse() })).toBe(
      snapshotId,
    );
    expect(CanonicalIdentity.snapshotId({ ...body, records: [] })).not.toBe(snapshotId);
  });

  it('scopes instance IDs to the primary revision and span keys to the actual origin', () => {
    const primary = { repository: 'repository', revision: 'commit-a' };
    const dependency = { repository: 'dependency', revision: 'release-1' };
    const span = { path: 'src/main.ts', startByte: 0, endByteExclusive: 4, granularity: 'file' };
    const sourceKey = CanonicalIdentity.spanKey(primary, span);
    const dependencyKey = CanonicalIdentity.spanKey(dependency, span);
    expect(CanonicalIdentity.recordId(primary, sourceKey)).not.toBe(
      CanonicalIdentity.recordId(primary, dependencyKey),
    );
    expect(CanonicalIdentity.recordId(primary, sourceKey)).not.toBe(
      CanonicalIdentity.recordId({ ...primary, revision: 'commit-b' }, sourceKey),
    );
  });
});

describe('pinned source evidence', () => {
  const primary = { repository: 'repository', revision: 'commit-a' };
  const dependency = { repository: 'dependency', revision: 'release-1' };
  const path = 'src/main.ts';

  it('checks the actual dependency bytes and converts scalar columns to UTF-8 bytes', () => {
    const externalBytes = Buffer.from('A😀é\r\nnext\n');
    const read = vi.fn(() => externalBytes);
    const evidence = new PinnedEvidence(EvidenceRevisions.create(primary, [dependency]), { read });
    const verified = evidence.verify(dependency, {
      path,
      fileSha256: CanonicalIdentity.sha256(externalBytes),
      startLine: 1,
      endLine: 1,
      startColumn: 2,
      endColumn: 3,
      startByte: 1,
      endByteExclusive: 7,
    });
    expect(verified).toBe('😀é');
    expect(read).toHaveBeenCalledExactlyOnceWith(dependency, path);
  });

  it('does not open unapproved revisions or escaped paths', () => {
    const read = vi.fn(() => Buffer.from('x'));
    const evidence = new PinnedEvidence(EvidenceRevisions.create(primary, []), { read });
    const span = {
      path,
      fileSha256: CanonicalIdentity.sha256('x'),
      startLine: 1,
      endLine: 1,
      startByte: 0,
      endByteExclusive: 1,
    };
    expect(() => evidence.verify(dependency, span)).toThrow(EvidenceVerificationError);
    expect(() => evidence.verify(primary, { ...span, path: '../main.ts' })).toThrow(
      EvidenceVerificationError,
    );
    expect(read).not.toHaveBeenCalled();
  });

  it('rejects mismatched bytes and intervals that split a scalar', () => {
    const bytes = Buffer.from('😀\n');
    const evidence = new PinnedEvidence(EvidenceRevisions.create(primary, []), {
      read: () => bytes,
    });
    const span = {
      path,
      fileSha256: CanonicalIdentity.sha256(bytes),
      startLine: 1,
      endLine: 1,
      startColumn: 1,
      endColumn: 1,
      startByte: 0,
      endByteExclusive: 4,
    };
    expect(() => evidence.verify(primary, { ...span, endByteExclusive: 2 })).toThrow(
      EvidenceVerificationError,
    );
    expect(() =>
      evidence.verify(primary, { ...span, fileSha256: CanonicalIdentity.sha256('x') }),
    ).toThrow(EvidenceVerificationError);
  });

  it('verifies evidence beyond the former 400 KB source ceiling', () => {
    const prefix = ' '.repeat(410_000);
    const bytes = Buffer.from(`${prefix}😀`);
    const evidence = new PinnedEvidence(EvidenceRevisions.create(primary, []), {
      read: () => bytes,
    });
    expect(
      evidence.verify(primary, {
        path,
        fileSha256: CanonicalIdentity.sha256(bytes),
        startLine: 1,
        endLine: 1,
        startColumn: prefix.length + 1,
        endColumn: prefix.length + 1,
        startByte: prefix.length,
        endByteExclusive: bytes.length,
      }),
    ).toBe('😀');
  });
});
