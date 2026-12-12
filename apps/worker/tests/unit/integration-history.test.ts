import type { TrackedIntegration } from '@narys/shared/architecture';
import { describe, expect, it } from 'vitest';
import {
  IntegrationHistoryPlanner,
  type BranchCommit,
  type MergedPullRequest,
} from '../../src/feature/architecture/application/integration-history-planner';
import { GitHubSignalKind, type GitHubSignal } from '@narys/shared/architecture/domain/integration';

const before = 'a'.repeat(40);
const first = 'b'.repeat(40);
const second = 'c'.repeat(40);
const late = 'd'.repeat(40);

class IntegrationHistoryFixture {
  private constructor() {}

  public static commit(
    this: void,
    sha: string,
    parents: string[],
    pullNumbers: number[],
  ): BranchCommit {
    return {
      sha,
      parents,
      pullNumbers,
      message: 'A branch change',
      committedAt: '2026-01-01T00:00:00Z',
    };
  }

  public static pull(this: void, number: number, sha: string, count: number): MergedPullRequest {
    return {
      number,
      mergeCommit: sha,
      commitCount: count,
      title: `Change ${number}`,
      body: null,
      branch: 'main',
    };
  }

  public static push(this: void, b: string, a: string): GitHubSignal {
    return {
      kind: GitHubSignalKind.branchPush,
      revisions: { before: b, after: a },
      branch: 'main',
      workspaceId: 'w',
      installationId: '1',
      repositoryId: 'owner/repo',
      deliveryId: 'id',
      forced: false,
    };
  }

  public static plan(
    this: void,
    commits: BranchCommit[],
    pulls: MergedPullRequest[],
    signals: GitHubSignal[] = [],
  ): readonly TrackedIntegration[] {
    return IntegrationHistoryPlanner.plan({
      commits,
      pulls,
      signals,
      branch: 'main',
      repositoryId: 'owner/repo',
      previous: IntegrationHistoryFixture.commit(before, ['e'.repeat(40)], []),
    });
  }
}

describe('First-parent attribution', () => {
  it('establishes a squash and a merge commit at their own boundaries, regardless of a multi-PR push', () => {
    const result = IntegrationHistoryFixture.plan(
      [
        IntegrationHistoryFixture.commit(first, [before], [128]),
        IntegrationHistoryFixture.commit(second, [first, late], [129]),
      ],
      [
        IntegrationHistoryFixture.pull(128, first, 1),
        IntegrationHistoryFixture.pull(129, second, 3),
      ],
      [IntegrationHistoryFixture.push(before, second)],
    );
    expect(
      result.map(({ attribution, revisions }) => [
        attribution.kind,
        revisions.before,
        revisions.after,
      ]),
    ).toEqual([
      ['pull-request', before, first],
      ['pull-request', first, second],
    ]);
  });

  it('requires each rewritten commit to belong to one confirmed PR for a multi-commit rebase', () => {
    const commits = [
      IntegrationHistoryFixture.commit(first, [before], [128]),
      IntegrationHistoryFixture.commit(second, [first], [128]),
    ];
    expect(
      IntegrationHistoryFixture.plan(
        commits,
        [IntegrationHistoryFixture.pull(128, second, 2)],
        [IntegrationHistoryFixture.push(before, second)],
      )[0],
    ).toMatchObject({
      attribution: { kind: 'pull-request', number: 128 },
      revisions: { before, after: second },
    });
    expect(
      IntegrationHistoryFixture.plan(
        [
          IntegrationHistoryFixture.commit(first, [before], [127]),
          IntegrationHistoryFixture.commit(second, [first], [128]),
        ],
        [IntegrationHistoryFixture.pull(128, second, 2)],
        [IntegrationHistoryFixture.push(before, second)],
      )[0],
    ).toMatchObject({
      attribution: { kind: 'branch' },
      revisions: { before, after: second },
    });
  });

  it('does not infer a named PR from a recorded merge commit without matching branch correspondence', () => {
    const result = IntegrationHistoryFixture.plan(
      [
        IntegrationHistoryFixture.commit(first, [before], []),
        IntegrationHistoryFixture.commit(second, [first], [123, 128]),
      ],
      [IntegrationHistoryFixture.pull(128, second, 1)],
      [IntegrationHistoryFixture.push(before, second)],
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      revisions: { before, after: second },
      attribution: { kind: 'branch' },
    });
  });

  it('preserves a branch comparison when sparse associations cannot distinguish a squash from a rebase', () => {
    const commits = [
      IntegrationHistoryFixture.commit(first, [before], []),
      IntegrationHistoryFixture.commit(second, [first], [128]),
    ];
    const pulls = [IntegrationHistoryFixture.pull(128, second, 2)];

    const recovered = IntegrationHistoryFixture.plan(commits, pulls);
    expect(recovered).toHaveLength(1);
    expect(recovered[0]).toMatchObject({
      attribution: { kind: 'branch' },
      revisions: { before, after: second },
    });

    expect(
      IntegrationHistoryFixture.plan(commits, pulls, [
        IntegrationHistoryFixture.push(first, second),
      ]),
    ).toMatchObject([
      { attribution: { kind: 'branch' }, revisions: { before, after: first } },
      {
        attribution: { kind: 'pull-request', number: 128 },
        revisions: { before: first, after: second },
      },
    ]);
  });
});
