import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import {
  StaleSnapshotPublication,
  WorkspaceModelHead,
} from '@narys/workspace/semantic-model/domain/workspace-model-head';

const first = { repository: 'example/repo', revision: 'git:aaaa' };
const second = { repository: 'example/repo', revision: 'git:bbbb' };

describe('workspace model head', () => {
  it('requires one checked branch path to the target revision', () => {
    const earlier = { before: 'start', after: 'middle', checked: true };
    const later = { before: 'middle', after: 'tip', checked: true };
    const coarse = { before: 'start', after: 'tip', checked: true };
    const cycle = { before: 'middle', after: 'start', checked: true };
    expect(WorkspaceModelHead.hasContinuousCoverage('start', 'tip', [later, earlier])).toBe(true);
    expect(WorkspaceModelHead.hasContinuousCoverage('start', 'tip', [later])).toBe(false);
    expect(WorkspaceModelHead.hasContinuousCoverage('start', 'tip', [earlier, coarse, later])).toBe(
      false,
    );
    expect(WorkspaceModelHead.hasContinuousCoverage('start', 'tip', [earlier, cycle])).toBe(false);
    expect(WorkspaceModelHead.hasContinuousCoverage('tip', 'start', [earlier, later])).toBe(false);
  });

  it('retains the active snapshot during analysis and rejects an out-of-order publication', () => {
    const head = WorkspaceModelHead.open('workspace');
    const firstTarget = head.request(first);
    const firstSnapshot = CanonicalIdentity.snapshotId(first);
    head.advance(firstTarget, firstSnapshot, first);
    const nextTarget = head.request(second);
    expect(head.snapshot()).toBe(firstSnapshot);
    expect(() => head.advance(firstTarget, firstSnapshot, first)).toThrow(StaleSnapshotPublication);
    expect(() => head.advance(nextTarget, firstSnapshot, first)).toThrow(StaleSnapshotPublication);
    const nextSnapshot = CanonicalIdentity.snapshotId(second);
    head.advance(nextTarget, nextSnapshot, second);
    expect(head.snapshot()).toBe(nextSnapshot);
  });

  it('does not accept an unrelated workspace target or a repeated generation with different content', () => {
    const head = WorkspaceModelHead.open('workspace');
    const separate = WorkspaceModelHead.open('another-workspace');
    const target = head.request(first);
    const otherTarget = separate.request(first);
    const snapshot = CanonicalIdentity.snapshotId(first);
    expect(() => head.advance(otherTarget, snapshot, first)).toThrow(StaleSnapshotPublication);
    head.advance(target, snapshot, first);
    expect(() => head.advance(target, snapshot, first)).not.toThrow();
    expect(() => head.advance(target, CanonicalIdentity.snapshotId('replacement'), first)).toThrow(
      StaleSnapshotPublication,
    );
  });
});
