import { z } from 'zod';
import {
  IntegrationHistoryPlanner,
  type BranchCommit,
} from '../../application/integration-history-planner';
import {
  GitHubSignalKind,
  type IntegrationDiscovery,
  type IntegrationScanLease,
  type TrackedIntegration,
} from '@narys/shared/architecture';

import type { GitHubRepositoryReaderOptions } from '@narys/shared/architecture/infrastructure/github/github-api';

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const metadataSchema = z.object({ full_name: z.string(), default_branch: z.string().min(1) });
const commitSchema = z.object({
  sha,
  parents: z.array(z.object({ sha })),
  commit: z.object({
    message: z.string(),
    committer: z.object({ date: z.iso.datetime({ offset: true }) }),
  }),
});
const pullNumbersSchema = z.array(z.object({ number: z.number().int().positive() }));
const pullSchema = z.object({
  number: z.number().int().positive(),
  merge_commit_sha: sha.nullable(),
  merged: z.boolean(),
  base: z.object({
    ref: z.string(),
    sha: sha.optional(),
    repo: z.object({ full_name: z.string() }).nullable(),
  }),
  head: z.object({ sha, repo: z.object({ full_name: z.string() }).nullable() }).optional(),
  title: z.string().min(1).max(500),
  body: z.string().nullable(),
  commits: z.number().int().positive(),
});
const comparisonSchema = z.object({
  base_commit: z.object({ sha }),
  merge_base_commit: z.object({ sha }),
});
const githubApi = 'https://api.github.com';
const reconciliationBatch = 100;
const maxRevisitedIntervals = 12;

interface GitHubReadContext {
  readonly base: string;
  readonly token: string;
  readonly signal: AbortSignal;
}

type GitHubCommit = z.infer<typeof commitSchema>;

/** Pinned first-parent commits and the predecessor of the first commit in that range. */
interface GitHubBranchHistory {
  readonly previous: GitHubCommit;
  readonly commits: readonly GitHubCommit[];
}

class UnverifiedBranchHistory extends Error {}

class GitHubHistoryRequestError extends Error {
  public constructor(readonly status: number) {
    super(`GitHub history request returned ${status}.`);
  }
}

/** Reconciles the tracked branch with GitHub using first-parent history and authoritative PR records. */
export class GitHubIntegrationHistory {
  readonly #options: GitHubRepositoryReaderOptions;

  public constructor(options: GitHubRepositoryReaderOptions) {
    this.#options = options;
  }

  /** Pins the branch tip and establishes comparison intervals independent of delivery order. */
  public async discover(
    lease: IntegrationScanLease,
    signal: AbortSignal,
  ): Promise<IntegrationDiscovery> {
    const context = await this.#context(lease.repositoryId, signal);
    const metadata = await this.#read(context, '', metadataSchema);
    if (metadata.full_name.toLowerCase() !== lease.repositoryId)
      throw new Error('Tracked repository identity changed.');
    const branch = lease.trackedBranch ?? metadata.default_branch;
    const tip = await this.#read(context, `/commits/${encodeURIComponent(branch)}`, commitSchema);
    const lateBranch = this.#revisitCoarseInterval(lease, branch);
    if (tip.sha === lease.frontier && lateBranch === undefined) {
      return {
        frontier: tip.sha,
        ...(await this.#retryPullAttribution(context, lease, branch, tip)),
      };
    }
    let branchHistory: GitHubBranchHistory;
    let gap: string | undefined;
    try {
      branchHistory = await this.#firstParent(context, tip, lateBranch ?? lease.frontier);
    } catch (error) {
      if (!(error instanceof UnverifiedBranchHistory)) throw error;
      if (lateBranch !== undefined) {
        try {
          branchHistory = await this.#firstParent(context, tip, lease.frontier);
        } catch (anchoredError) {
          if (!(anchoredError instanceof UnverifiedBranchHistory)) throw anchoredError;
          branchHistory = await this.#recoverIndependentHistory(context, tip, lease, branch);
          gap =
            'The earlier branch history is unresolved. Verified later revisions remain available separately.';
        }
      } else {
        branchHistory = await this.#recoverIndependentHistory(context, tip, lease, branch);
        gap =
          'The earlier branch history is unresolved. Verified later revisions remain available separately.';
      }
    }
    return {
      frontier: gap === undefined ? tip.sha : lease.frontier,
      ...(gap === undefined ? {} : { gap }),
      integrations: await this.#planHistory(context, lease, branch, branchHistory),
    };
  }

  async #retryPullAttribution(
    context: GitHubReadContext,
    lease: IntegrationScanLease,
    branch: string,
    tip: GitHubCommit,
  ): Promise<Pick<IntegrationDiscovery, 'integrations' | 'attributionCursor'>> {
    const mergeHints = new Set(
      lease.signals.flatMap((signal) =>
        signal.kind === GitHubSignalKind.mergedPr &&
        signal.branch === branch &&
        signal.mergeCommit !== undefined
          ? [signal.mergeCommit]
          : [],
      ),
    );
    // A processed receipt is still a useful hint if GitHub had not indexed the association yet.
    const pending = lease.known
      .filter(
        (entry) =>
          entry.branch === branch &&
          ((entry.attribution.kind === 'branch' && mergeHints.has(entry.revisions.after)) ||
            (entry.attribution.kind === 'pull-request' && entry.comparisonRevisions === undefined)),
      )
      .map(({ revisions }) => ({ revisions, key: `${revisions.after}/${revisions.before}` }))
      .sort((left, right) => right.key.localeCompare(left.key));
    const cursor = lease.attributionCursor;
    const next = cursor === null ? 0 : pending.findIndex(({ key }) => key < cursor);
    const offset = next === -1 ? 0 : next;
    const batch = pending.slice(offset, offset + maxRevisitedIntervals);
    const last = batch.at(-1);
    if (last === undefined) return { integrations: [] };
    const results = await this.#inBatches(batch, async ({ revisions: { before, after } }) => {
      try {
        if ((await this.#associatedPullNumbers(context, after)).length !== 1) return [];
        const end =
          tip.sha === after ? tip : await this.#read(context, `/commits/${after}`, commitSchema);
        if (end.sha !== after)
          throw new UnverifiedBranchHistory('GitHub did not return the pinned interval end.');
        const history = await this.#firstParent(context, end, before);
        const intervals = await this.#planHistory(context, lease, branch, history);
        return intervals.some(({ attribution }) => attribution.kind === 'pull-request')
          ? intervals
          : [];
      } catch (error) {
        context.signal.throwIfAborted();
        // Missing optional history does not invalidate an already verified branch frontier.
        if (
          error instanceof UnverifiedBranchHistory ||
          (error instanceof GitHubHistoryRequestError && error.status === 404)
        )
          return [];
        throw error;
      }
    });
    return { integrations: results.flat(), attributionCursor: last.key };
  }

  async #planHistory(
    context: GitHubReadContext,
    lease: IntegrationScanLease,
    branch: string,
    { previous, commits }: GitHubBranchHistory,
  ): Promise<readonly TrackedIntegration[]> {
    const [branchCommits, previousCommit] = await Promise.all([
      this.#inBatches(commits, (commit) => this.#withPullNumbers(context, commit)),
      this.#withPullNumbers(context, previous),
    ]);
    const endShas = new Set(branchCommits.map(({ sha }) => sha));
    const numbers = [
      ...new Set([
        ...branchCommits.flatMap(({ pullNumbers }) => pullNumbers),
        ...lease.signals.flatMap((entry) =>
          entry.kind === GitHubSignalKind.mergedPr &&
          entry.branch === branch &&
          entry.mergeCommit !== undefined &&
          endShas.has(entry.mergeCommit)
            ? [entry.number]
            : [],
        ),
      ]),
    ];
    const pulls = await this.#inBatches(numbers, (number) =>
      this.#read(context, `/pulls/${number}`, pullSchema),
    );
    const eligible = await this.#inBatches(pulls, async (pull) => {
      if (
        !pull.merged ||
        pull.merge_commit_sha === null ||
        pull.base.repo?.full_name.toLowerCase() !== lease.repositoryId ||
        pull.base.ref !== branch
      )
        return undefined;
      const comparisonRevisions = await this.#pullComparison(context, lease.repositoryId, pull);
      return {
        number: pull.number,
        mergeCommit: pull.merge_commit_sha,
        commitCount: pull.commits,
        branch: pull.base.ref,
        title: pull.title,
        body: pull.body,
        ...(comparisonRevisions === undefined ? {} : { comparisonRevisions }),
      };
    });
    return IntegrationHistoryPlanner.plan({
      repositoryId: lease.repositoryId,
      branch,
      previous: previousCommit,
      commits: branchCommits,
      pulls: eligible.filter((pull) => pull !== undefined),
      signals: lease.signals,
    });
  }

  async #pullComparison(
    context: GitHubReadContext,
    repository: string,
    pull: z.infer<typeof pullSchema>,
  ): Promise<{ before: string; after: string } | undefined> {
    const base = pull.base.sha;
    const head = pull.head?.sha;
    if (
      base === undefined ||
      head === undefined ||
      pull.head?.repo?.full_name.toLowerCase() !== repository
    )
      return undefined;
    try {
      const verified = await this.#read(
        context,
        `/compare/${base}...${head}?per_page=1`,
        comparisonSchema,
      );
      if (verified.base_commit.sha !== base)
        throw new Error('GitHub compared a different base revision.');
      return { before: verified.merge_base_commit.sha, after: head };
    } catch (error) {
      if (error instanceof GitHubHistoryRequestError && error.status === 404) return undefined;
      throw error;
    }
  }

  #revisitCoarseInterval(lease: IntegrationScanLease, branch: string): string | undefined {
    const fresh = lease.newSignals.filter((signal) => signal.branch === branch);
    const unresolved = fresh.some(
      (signal) =>
        signal.kind === GitHubSignalKind.mergedPr &&
        !lease.known.some(
          ({ attribution }) =>
            attribution.kind === 'pull-request' && attribution.number === signal.number,
        ),
    );
    const branchEntries = lease.known
      .filter(
        (entry) =>
          entry.branch === branch &&
          entry.attribution.kind === 'branch' &&
          (unresolved ||
            fresh.some(
              (signal) =>
                signal.kind === GitHubSignalKind.branchPush &&
                !signal.forced &&
                entry.commits?.some(
                  (commit) =>
                    commit !== entry.revisions.after &&
                    (commit === signal.revisions.before || commit === signal.revisions.after),
                ),
            )),
      )
      .sort((left, right) => right.committedAt.localeCompare(left.committedAt))
      .slice(0, maxRevisitedIntervals);
    return branchEntries.at(-1)?.revisions.before;
  }

  async #recoverIndependentHistory(
    context: GitHubReadContext,
    tip: GitHubCommit,
    lease: IntegrationScanLease,
    branch: string,
  ): Promise<GitHubBranchHistory> {
    const boundary = lease.signals.find(
      (signal) =>
        signal.kind === GitHubSignalKind.branchPush &&
        signal.branch === branch &&
        !signal.forced &&
        signal.revisions.after === tip.sha &&
        signal.revisions.before !== lease.frontier,
    );
    if (boundary === undefined || boundary.kind !== GitHubSignalKind.branchPush)
      throw new UnverifiedBranchHistory('No independent branch interval is confirmed.');
    return this.#firstParent(context, tip, boundary.revisions.before);
  }

  async #firstParent(
    context: GitHubReadContext,
    tip: GitHubCommit,
    frontier: string,
  ): Promise<GitHubBranchHistory> {
    const queue: GitHubCommit[] = [];
    let current = tip;
    const cached = new Map([[tip.sha, tip]]);
    const visited = new Set<string>();
    for (;;) {
      if (current.sha === frontier) return { previous: current, commits: queue.reverse() };
      const predecessor: string | undefined = current.parents[0]?.sha;
      if (predecessor === undefined || visited.has(predecessor) || current.sha === predecessor)
        throw new UnverifiedBranchHistory(
          'Could not establish first-parent history from the recorded revision.',
        );
      visited.add(current.sha);
      queue.push(current);
      if (!cached.has(predecessor)) {
        const batch = await this.#read(
          context,
          `/commits?sha=${encodeURIComponent(predecessor)}&per_page=${reconciliationBatch}`,
          z.array(commitSchema),
          'pinned-predecessor',
        );
        for (const record of batch) cached.set(record.sha, record);
      }
      const next = cached.get(predecessor);
      if (next === undefined)
        throw new UnverifiedBranchHistory('GitHub did not return the pinned first parent.');
      current = next;
    }
  }

  async #withPullNumbers(context: GitHubReadContext, commit: GitHubCommit): Promise<BranchCommit> {
    return {
      sha: commit.sha,
      parents: commit.parents.map(({ sha: parent }) => parent),
      committedAt: commit.commit.committer.date,
      message: commit.commit.message,
      pullNumbers: await this.#associatedPullNumbers(context, commit.sha),
    };
  }

  async #associatedPullNumbers(
    context: GitHubReadContext,
    revision: string,
  ): Promise<readonly number[]> {
    const pulls = await this.#read(
      context,
      `/commits/${revision}/pulls?per_page=100`,
      pullNumbersSchema,
    );
    if (pulls.length === 100) throw new Error('Commit pull-request history is not bounded.');
    return [...new Set(pulls.map(({ number }) => number))];
  }

  async #inBatches<Input, Output>(
    items: readonly Input[],
    action: (item: Input) => Promise<Output>,
  ): Promise<readonly Output[]> {
    const results: Output[] = [];
    for (let index = 0; index < items.length; index += 6) {
      results.push(...(await Promise.all(items.slice(index, index + 6).map(action))));
    }
    return results;
  }

  async #context(repositoryId: string, signal: AbortSignal): Promise<GitHubReadContext> {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repositoryId))
      throw new Error('Invalid tracked repository identity.');
    const token = await this.#options.accessToken();
    if (!token) throw new Error('GitHub App installation access is unavailable.');
    return {
      base: `${githubApi}/repos/${repositoryId.split('/').map(encodeURIComponent).join('/')}`,
      token,
      signal,
    };
  }

  async #read<T>(
    context: GitHubReadContext,
    path: string,
    schema: z.ZodType<T>,
    missing?: 'pinned-predecessor',
  ): Promise<T> {
    const response = await (this.#options.fetcher ?? fetch)(context.base + path, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${context.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Narys',
      },
      signal: context.signal,
      redirect: 'error',
    });
    if (response.status === 404 && missing === 'pinned-predecessor')
      throw new UnverifiedBranchHistory('GitHub did not return the pinned first parent.');
    if (!response.ok) throw new GitHubHistoryRequestError(response.status);
    return schema.parse(await response.json());
  }
}
