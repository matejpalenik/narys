import { expect, it } from 'vitest';
import type { IntegrationScanLease } from '../../src/feature/architecture/application/merge-ports';
import { GitHubSignalKind } from '../../src/feature/architecture/domain/integration';
import { GitHubIntegrationHistory } from '../../src/feature/architecture/infrastructure/github/github-integration-history';

it('revisits an older branch comparison when a late push establishes an interior boundary', async () => {
  const before = 'a'.repeat(40);
  const middle = 'b'.repeat(40);
  const after = 'c'.repeat(40);
  const repositoryId = 'fixture/payments';
  const branch = 'main';
  const committedAt = '2026-01-01T00:00:00Z';
  const identity = { workspaceId: 'fixture', repositoryId, installationId: '8', branch };
  const push = {
    ...identity,
    deliveryId: 'late-push',
    kind: GitHubSignalKind.branchPush,
    revisions: { before: middle, after },
    forced: false,
  };
  const lease: IntegrationScanLease = {
    ...identity,
    frontier: after,
    token: 'test-lease',
    watermark: 2,
    newSignals: [push],
    signals: [
      push,
      {
        ...identity,
        deliveryId: 'earlier-pr',
        kind: GitHubSignalKind.mergedPr,
        number: 128,
        mergeCommit: after,
      },
    ],
    known: [
      {
        revisions: { before, after },
        attribution: { kind: 'branch', reason: 'Individual PR attribution is unconfirmed.' },
        branch,
        commits: [middle, after],
        committedAt,
        records: [],
      },
    ],
  };

  const commit = (sha: string, parent?: string) => ({
    sha,
    parents: parent === undefined ? [] : [{ sha: parent }],
    commit: { message: 'Fixture change', committer: { date: committedAt } },
  });
  const documents = new Map<string, unknown>([
    ['', { full_name: repositoryId, default_branch: branch }],
    ['/commits/main', commit(after, middle)],
    [`/commits?sha=${middle}&per_page=100`, [commit(middle, before), commit(before)]],
    [`/commits/${before}/pulls?per_page=100`, []],
    [`/commits/${middle}/pulls?per_page=100`, []],
    [`/commits/${after}/pulls?per_page=100`, [{ number: 128 }]],
    [
      '/pulls/128',
      {
        number: 128,
        merge_commit_sha: after,
        merged: true,
        title: 'Retry payment',
        body: null,
        commits: 2,
        base: { ref: branch, repo: { full_name: repositoryId } },
      },
    ],
  ]);
  const fetcher: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const target = url.pathname.slice(('/repos/' + repositoryId).length) + url.search;
    if (!documents.has(target)) throw new Error('Unexpected fixture request for ' + target);
    return Promise.resolve(Response.json(documents.get(target)));
  };
  const history = new GitHubIntegrationHistory({
    accessToken: () => Promise.resolve('fixture-token'),
    fetcher,
  });

  const result = await history.discover(lease, new AbortController().signal);
  expect(result.frontier).toBe(after);
  expect(result.integrations).toMatchObject([
    { attribution: { kind: 'branch' }, revisions: { before, after: middle } },
    { attribution: { kind: 'pull-request', number: 128 }, revisions: { before: middle, after } },
  ]);
});
