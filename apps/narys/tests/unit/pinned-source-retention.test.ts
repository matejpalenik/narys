import { expect, it, vi } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  EvidenceIssue,
  EvidenceRevisions,
  PinnedEvidence,
  type RetainedSourceExcerpt,
} from '@narys/semantic-model/domain/source-evidence';

const origin = { repository: 'sample/revision-source', revision: '2'.repeat(40) };
const path = 'example.ts';
const file = Buffer.from('export const city = "Praha";\nexport const title = "Řeka";\n');

it('verifies a preserved byte interval when the original file is unavailable', () => {
  const revisions = EvidenceRevisions.create(origin, []);
  const pinned = new PinnedEvidence(revisions, { read: () => file });
  const span = pinned.locate(origin, path, { startLine: 2, endLine: 2 });
  const bytes = file.subarray(span.startByte, span.endByteExclusive);
  const retained = {
    origin,
    span,
    bytes,
    excerptSha256: CanonicalIdentity.sha256(bytes),
  } satisfies RetainedSourceExcerpt;
  const fetch = vi.fn(() => undefined);
  const proof = new PinnedEvidence(revisions, { read: fetch }, () => retained);
  expect(proof.verify(origin, span)).toBe(pinned.verify(origin, span));
  expect(fetch).not.toHaveBeenCalled();
});

it('reports corruption or a different pinned location before using retained bytes', () => {
  const revisions = EvidenceRevisions.create(origin, []);
  const pinned = new PinnedEvidence(revisions, { read: () => file });
  const span = pinned.locate(origin, path, { startLine: 2, endLine: 2 });
  const bytes = file.subarray(span.startByte, span.endByteExclusive);
  const fetch = vi.fn(() => file);
  for (const excerpt of [
    {
      origin,
      span,
      bytes: Buffer.alloc(bytes.length),
      excerptSha256: CanonicalIdentity.sha256(bytes),
    },
    {
      origin,
      span: { ...span, startByte: span.startByte - 1 },
      bytes,
      excerptSha256: CanonicalIdentity.sha256(bytes),
    },
  ]) {
    const proof = new PinnedEvidence(revisions, { read: fetch }, () => excerpt);
    expect(() => proof.verify(origin, span)).toThrow(
      expect.objectContaining({ issue: EvidenceIssue.DigestMismatch }),
    );
  }
  expect(fetch).not.toHaveBeenCalled();
});
