import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import {
  SirViewHandles,
  type SirViewIdentity,
} from '../../src/feature/semantic-model/application/projection/sir-view-handles';

const binding = {
  workspaceId: 'private-workspace',
  snapshotId: CanonicalIdentity.decodeSnapshotId('urn:narys:sir:snapshot:' + '1'.repeat(64)),
  payloadVersion: '7',
  scopeId: 'scope:' + '2'.repeat(64),
  resultId: 'result:' + '3'.repeat(64),
  completeness: 'limited',
} as const satisfies SirViewIdentity;

describe('scoped result handles', () => {
  const handles = new SirViewHandles('test-workspace-signing-key');
  const now = 1_800_000_000_000;

  it('authenticates the exact seal, scope and completeness with an expiration', () => {
    const issued = handles.issue('inspect', binding, now);
    expect(issued.expiresAt).toBeGreaterThan(now);
    expect(handles.verify('inspect', binding.workspaceId, issued.handle, now)).toEqual({
      ...binding,
      expiresAt: issued.expiresAt,
    });
    expect(
      handles.verify('inspect', binding.workspaceId, issued.handle, issued.expiresAt),
    ).toBeUndefined();
    expect(handles.verify('inspect', 'different-workspace', issued.handle, now)).toBeUndefined();
  });

  it('rejects tampering and crossover between inspection and continuation', () => {
    const issued = handles.issue('continue', binding, now);
    expect(handles.verify('inspect', binding.workspaceId, issued.handle, now)).toBeUndefined();
    expect(
      handles.verify('continue', binding.workspaceId, issued.handle + 'a', now),
    ).toBeUndefined();
    const other = new SirViewHandles('different-signing-key');
    expect(other.verify('continue', binding.workspaceId, issued.handle, now)).toBeUndefined();
    expect(handles.verify('continue', binding.workspaceId, issued.handle, now)).toMatchObject(
      binding,
    );
  });

  it('keeps signed-in issuance and successive publication generations separate', () => {
    const publication = new SirViewHandles('test-workspace-signing-key', 2);
    const signedIn = handles.issue('inspect', binding, now);
    const signedOut = publication.issue('inspect', binding, now);
    expect(
      publication.verify('inspect', binding.workspaceId, signedIn.handle, now),
    ).toBeUndefined();
    expect(handles.verify('inspect', binding.workspaceId, signedOut.handle, now)).toBeUndefined();
    const republished = new SirViewHandles('test-workspace-signing-key', 4);
    expect(
      republished.verify('inspect', binding.workspaceId, signedOut.handle, now),
    ).toBeUndefined();
    expect(publication.verify('inspect', binding.workspaceId, signedOut.handle, now)).toMatchObject(
      binding,
    );
  });
});
