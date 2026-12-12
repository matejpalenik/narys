import {
  type GitHubSignal,
  GitHubSignalKind,
  type IntegrationAttribution,
  type IntegrationRecord,
  type IntegrationRevisions,
  type TrackedIntegration,
} from '@narys/shared/architecture';

/** A checked first-parent commit and the pull requests GitHub associates with it. */
export interface BranchCommit {
  readonly sha: string;
  readonly parents: readonly string[];
  readonly committedAt: string;
  readonly message: string;
  readonly pullNumbers: readonly number[];
}

/** Authoritative details for a pull request GitHub records as merged into the tracked branch. */
export interface MergedPullRequest {
  readonly number: number;
  readonly mergeCommit: string;
  readonly commitCount: number;
  readonly title: string;
  readonly body: string | null;
  readonly branch: string;
  readonly comparisonRevisions?: IntegrationRevisions;
}

export interface PlanIntegrationHistory {
  readonly repositoryId: string;
  readonly branch: string;
  readonly previous: BranchCommit;
  readonly commits: readonly BranchCommit[];
  readonly pulls: readonly MergedPullRequest[];
  readonly signals: readonly GitHubSignal[];
}

interface PullInterval {
  readonly start: number;
  readonly end: number;
  readonly pull: MergedPullRequest;
}

/** Partitions a verified branch path without treating a PR's reported base as its before revision. */
export class IntegrationHistoryPlanner {
  /** Establishes PR boundaries where corroborated and preserves ambiguous work by branch revision. */
  public static plan(input: PlanIntegrationHistory): readonly TrackedIntegration[] {
    const { commits, previous, branch, signals, pulls } = input;
    const bySha = new Map(commits.map(({ sha }, index) => [sha, index]));
    const observedPushes = signals
      .flatMap((signal) =>
        signal.kind === GitHubSignalKind.branchPush && signal.branch === branch && !signal.forced
          ? [signal.revisions]
          : [],
      )
      .filter(
        ({ after, before }) => bySha.has(after) && (before === previous.sha || bySha.has(before)),
      );
    const intervals = new Map<number, PullInterval>();
    for (const pull of pulls) {
      const end = bySha.get(pull.mergeCommit);
      if (pull.branch !== branch || end === undefined) continue;
      const ending = commits[end];
      if (
        ending === undefined ||
        !IntegrationHistoryPlanner.#exclusivelyAssociated(ending, pull.number)
      )
        continue;
      const previousSha = ending.parents[0];
      let start: number | undefined;
      if (
        ending.parents.length > 1 ||
        pull.commitCount === 1 ||
        observedPushes.some(({ before, after }) => after === ending.sha && before === previousSha)
      ) {
        start = end;
      } else {
        let beginning = end;
        for (;;) {
          const prior = commits[beginning - 1];
          if (
            prior === undefined ||
            prior.parents.length !== 1 ||
            !IntegrationHistoryPlanner.#exclusivelyAssociated(prior, pull.number)
          )
            break;
          beginning -= 1;
        }
        const outside = commits[beginning - 1] ?? previous;
        if (outside.pullNumbers.includes(pull.number)) continue;
        if (end - beginning + 1 === pull.commitCount) {
          start = beginning;
        }
      }
      if (start !== undefined) intervals.set(start, { start, end, pull });
    }

    const boundaries = new Set(observedPushes.map(({ after }) => after));
    for (const { before } of observedPushes) boundaries.add(before);
    const results: TrackedIntegration[] = [];
    let index = 0;
    while (index < commits.length) {
      const confirmed = intervals.get(index);
      let end = confirmed?.end ?? index;
      if (confirmed === undefined) {
        while (
          end + 1 < commits.length &&
          !intervals.has(end + 1) &&
          !boundaries.has(commits[end]?.sha ?? '')
        )
          end += 1;
      }
      const subset = commits.slice(index, end + 1);
      const first = subset[0];
      const last = subset.at(-1);
      const before = first?.parents[0];
      if (first !== undefined && last !== undefined && before !== undefined) {
        results.push(
          IntegrationHistoryPlanner.#integration(input, subset, before, last, confirmed?.pull),
        );
      }
      index = end + 1;
    }
    return results;
  }

  static #exclusivelyAssociated(commit: BranchCommit, number: number): boolean {
    return commit.pullNumbers.length === 1 && commit.pullNumbers[0] === number;
  }

  static #integration(
    input: PlanIntegrationHistory,
    commits: readonly BranchCommit[],
    before: string,
    last: BranchCommit,
    pull: MergedPullRequest | undefined,
  ): TrackedIntegration {
    const base = `https://github.com/${input.repositoryId}`;
    const url = pull === undefined ? undefined : `${base}/pull/${pull.number}`;
    const attribution: IntegrationAttribution =
      pull === undefined || url === undefined
        ? {
            kind: 'branch',
            reason: 'The branch revisions are verified. Individual PR attribution is unconfirmed.',
          }
        : { kind: 'pull-request', number: pull.number, title: pull.title, url };
    const records: IntegrationRecord[] = [];
    if (pull?.body != null && pull.body.trim() !== '' && url !== undefined) {
      records.push({ source: `PR #${pull.number}`, text: pull.body.slice(0, 8_000), url });
    }
    if (pull !== undefined && url !== undefined) {
      records.push({ source: `PR #${pull.number} title`, text: pull.title, url });
    }
    for (const commit of commits.slice(-10).reverse()) {
      records.push({
        source: `Commit ${commit.sha.slice(0, 8)}`,
        text: commit.message.slice(0, 2_000),
        url: `${base}/commit/${commit.sha}`,
      });
    }
    return {
      branch: input.branch,
      revisions: { before, after: last.sha },
      ...(pull?.comparisonRevisions === undefined
        ? {}
        : { comparisonRevisions: pull.comparisonRevisions }),
      attribution,
      records,
      committedAt: last.committedAt,
      commits: commits.map(({ sha }) => sha),
    };
  }
}
