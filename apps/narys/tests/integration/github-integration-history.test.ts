import { expect, it } from 'vitest';
import type { IntegrationScanLease } from '@narys/shared/architecture/application/merge-ports';
import { GitHubSignalKind } from '@narys/shared/architecture/domain/integration';
import { GitHubIntegrationHistory } from '../../../worker/src/feature/architecture/infrastructure/github/github-integration-history';

it('revisits an older branch comparison when a late push establishes an interior boundary', async () => {
  const before = 'a'.repeat(40);
  const middle = 'b'.repeat(40);
  const after = 'c'.repeat(40);
  const mergeBase = 'd'.repeat(40);
  const head = 'e'.repeat(40);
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
    attributionCursor: null,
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
        base: { ref: branch, sha: before, repo: { full_name: repositoryId } },
        head: { sha: head, repo: { full_name: repositoryId } },
      },
    ],
    [
      `/compare/${before}...${head}?per_page=1`,
      {
        base_commit: { sha: before },
        merge_base_commit: { sha: mergeBase },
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
    {
      attribution: { kind: 'pull-request', number: 128 },
      revisions: { before: middle, after },
      comparisonRevisions: { before: mergeBase, after: head },
    },
  ]);
});

it.each([404, 403])(
  'classifies HTTP %s at the pinned predecessor when resolving later history',
  async (olderStatus) => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    const c = 'c'.repeat(40);
    const d = 'd'.repeat(40);
    const repositoryId = 'fixture/payments';
    const branch = 'main';
    const push = {
      workspaceId: 'fixture',
      repositoryId,
      branch,
      installationId: '8',
      deliveryId: 'independent-push',
      kind: GitHubSignalKind.branchPush,
      revisions: { before: c, after: d },
      forced: false,
    };
    const lease: IntegrationScanLease = {
      workspaceId: push.workspaceId,
      repositoryId,
      frontier: a,
      token: 'test-lease',
      attributionCursor: null,
      watermark: 1,
      newSignals: [push],
      signals: [push],
      known: [],
    };
    const commit = (sha: string, parent: string) => ({
      sha,
      parents: [{ sha: parent }],
      commit: { message: 'Fixture change', committer: { date: '2026-01-01T00:00:00Z' } },
    });
    const documents = new Map<string, unknown>([
      ['', { full_name: repositoryId, default_branch: branch }],
      ['/commits/main', commit(d, c)],
      [`/commits?sha=${c}&per_page=100`, [commit(c, b)]],
      [`/commits/${c}/pulls?per_page=100`, []],
      [`/commits/${d}/pulls?per_page=100`, []],
    ]);
    const fetcher: typeof fetch = (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const target = url.pathname.slice(('/repos/' + repositoryId).length) + url.search;
      if (target === `/commits?sha=${b}&per_page=100`)
        return Promise.resolve(new Response(null, { status: olderStatus }));
      if (!documents.has(target)) throw new Error('Unexpected fixture request for ' + target);
      return Promise.resolve(Response.json(documents.get(target)));
    };
    const history = new GitHubIntegrationHistory({
      accessToken: () => Promise.resolve('fixture-token'),
      fetcher,
    });

    const scan = history.discover(lease, new AbortController().signal);
    if (olderStatus === 403) {
      await expect(scan).rejects.toThrow('GitHub history request returned 403.');
      return;
    }
    const result = await scan;
    expect(result.frontier).toBe(a);
    expect(result.gap).toContain('earlier branch history is unresolved');
    expect(result.integrations).toMatchObject([
      { revisions: { before: c, after: d }, attribution: { kind: 'branch' } },
    ]);
  },
);

class IntegrationReplay {
  private constructor() {}

  /** Simulates a settled branch with saved PR receipts and individually indexed intervals. */
  public static settledHistory(
    this: void,
    count: number,
    linkedNumber: number,
    missingNumber?: number,
    status = 404,
  ): {
    readonly history: GitHubIntegrationHistory;
    readonly lease: IntegrationScanLease;
    readonly probes: Set<string>;
  } {
    const repositoryId = 'fixture/narys';
    const branch = 'main';
    const workspaceId = 'fixture';
    const startedAt = Date.UTC(2026, 0, 1);
    const revision = (index: number) => index.toString(16).padStart(40, '0');
    const known = Array.from({ length: count }, (_, index) => ({
      branch,
      committedAt: new Date(startedAt + index * 1_000).toISOString(),
      revisions: { before: revision(index + 1), after: revision(index + 2) },
      attribution: { kind: 'branch' as const, reason: 'Association pending.' },
      records: [],
      commits: [revision(index + 2)],
    }));
    const commit = (index: number) => ({
      sha: revision(index),
      parents: index > 1 ? [{ sha: revision(index - 1) }] : [],
      commit: { message: 'Fixture change', committer: { date: new Date(startedAt).toISOString() } },
    });
    const linkedRevision = revision(linkedNumber + 1);
    const documents = new Map<string, unknown>([
      ['', { full_name: repositoryId, default_branch: branch }],
      ['/commits/main', commit(count + 1)],
      [`/commits/${linkedRevision}`, commit(linkedNumber + 1)],
      [`/commits?sha=${revision(linkedNumber)}&per_page=100`, [commit(linkedNumber)]],
      [
        `/pulls/${linkedNumber}`,
        {
          number: linkedNumber,
          merge_commit_sha: linkedRevision,
          merged: true,
          title: 'Change responsibility',
          body: null,
          commits: 1,
          base: { ref: branch, repo: { full_name: repositoryId } },
        },
      ],
    ]);
    const probes = new Set<string>();
    const history = new GitHubIntegrationHistory({
      accessToken: () => Promise.resolve('fixture-token'),
      fetcher: (input) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const target = url.pathname.slice(`/repos/${repositoryId}`.length) + url.search;
        const association = /^\/commits\/([a-f0-9]+)\/pulls\?per_page=100$/.exec(target)?.[1];
        if (association !== undefined) {
          probes.add(association);
          if (missingNumber !== undefined && association === revision(missingNumber + 1))
            return Promise.resolve(new Response(null, { status }));
          return Promise.resolve(
            Response.json(association === linkedRevision ? [{ number: linkedNumber }] : []),
          );
        }
        if (!documents.has(target)) throw new Error('Unexpected fixture request for ' + target);
        return Promise.resolve(Response.json(documents.get(target)));
      },
    });
    const lease = {
      workspaceId,
      repositoryId,
      frontier: revision(count + 1),
      token: 'test-lease',
      attributionCursor: null,
      watermark: count,
      known,
      signals: known.map(({ revisions }, index) => ({
        workspaceId,
        repositoryId,
        branch,
        installationId: '8',
        deliveryId: String(index + 1),
        kind: GitHubSignalKind.mergedPr,
        number: index + 1,
        mergeCommit: revisions.after,
      })),
      newSignals: [],
    };
    return { history, lease, probes };
  }
}

it('resumes bounded attribution retries from the saved position after a restart', async () => {
  const { history, lease, probes } = IntegrationReplay.settledHistory(13, 1);
  const signal = new AbortController().signal;
  const first = await history.discover(lease, signal);
  expect(first).toMatchObject({ frontier: lease.frontier, integrations: [] });
  const cursor = first.attributionCursor;
  expect(cursor).toBeDefined();
  expect(probes.size).toBe(12);

  probes.clear();
  const second = await history.discover(
    { ...lease, token: 'restarted-worker', attributionCursor: cursor ?? null },
    signal,
  );
  expect(second.frontier).toBe(lease.frontier);
  expect(second.integrations).toMatchObject([
    { revisions: lease.known[0]?.revisions, attribution: { kind: 'pull-request', number: 1 } },
  ]);
});

it.each([404, 403])(
  'handles HTTP %s while retrying one optional association independently of the branch scan',
  async (status) => {
    const { history, lease } = IntegrationReplay.settledHistory(2, 1, 2, status);
    const scan = history.discover(lease, new AbortController().signal);
    if (status === 403) {
      await expect(scan).rejects.toThrow('GitHub history request returned 403.');
      return;
    }
    const result = await scan;
    expect(result.gap).toBeUndefined();
    expect(result.frontier).toBe(lease.frontier);
    expect(result.integrations).toMatchObject([
      { revisions: lease.known[0]?.revisions, attribution: { kind: 'pull-request', number: 1 } },
    ]);
  },
);
