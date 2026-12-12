import { Fingerprint } from './fingerprint';
import type { ExecutionResult, Metric } from './model';
import type { RecordedRun } from './run-manifest';

interface MetricSummary {
  readonly aggregation: 'micro' | 'macro' | 'unavailable';
  readonly value: number | null;
  readonly measured: number;
  readonly unavailable: number;
  readonly numerator?: number;
  readonly denominator?: number;
  readonly min?: number;
  readonly max?: number;
}

type ResourceSummary = {
  readonly total: number | null;
  readonly measured: number;
  readonly unavailable: number;
};

type ExecutionSummary = {
  readonly completed: number;
  readonly passed: number;
  readonly failed: number;
  readonly errors: number;
  readonly timedOut: number;
  readonly cancelled: number;
  readonly criticalFailures: number;
  readonly groups: Readonly<
    Record<
      string,
      {
        readonly executions: number;
        readonly metrics: Record<string, MetricSummary>;
        readonly usage: ResourceSummary;
        readonly consumedModelCents: ResourceSummary;
        readonly sessionCreationAttempts: ResourceSummary;
        readonly originalConsumedModelCents: ResourceSummary;
      }
    >
  >;
};

type RunComparisonReport = {
  readonly baseline: { readonly run: string; readonly variant: string };
  readonly candidate: { readonly run: string; readonly variant: string };
  readonly metrics: Readonly<
    Record<
      string,
      {
        readonly baseline: MetricSummary | null;
        readonly candidate: MetricSummary | null;
        readonly delta: number | null;
      }
    >
  >;
};

type ComparedVariant = RecordedRun['manifest']['variants'][number] & {
  readonly results: readonly ExecutionResult[];
};

/** Preserves execution variability and uses ratio counts for micro-aggregation. */
export class RunSummary {
  public static summarize(results: readonly ExecutionResult[]): ExecutionSummary {
    const groups = new Map<string, ExecutionResult[]>();
    for (const result of results) {
      const id = `${result.identity.variantId}/${result.identity.mode}`;
      const group = groups.get(id) ?? [];
      group.push(result);
      groups.set(id, group);
    }
    return {
      completed: results.length,
      passed: results.filter(({ status }) => status === 'passed').length,
      failed: results.filter(({ status }) => status === 'failed').length,
      errors: results.filter(({ status }) => status === 'error').length,
      timedOut: results.filter(({ status }) => status === 'timeout').length,
      cancelled: results.filter(({ status }) => status === 'cancelled').length,
      criticalFailures: results.reduce(
        (count, result) =>
          count +
          result.assertions.filter(({ critical, status }) => critical && status !== 'passed')
            .length,
        0,
      ),
      groups: Object.fromEntries(
        [...groups]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([id, group]) => [
            id,
            {
              executions: group.length,
              metrics: this.metrics(group),
              usage: RunSummary.#resources(
                group.map(({ resources }) => resources.usage?.totalTokens),
              ),
              consumedModelCents: RunSummary.#resources(
                group.map(({ resources }) => resources.consumedModelCents),
              ),
              sessionCreationAttempts: RunSummary.#resources(
                group.map(({ resources }) => resources.sessionCreationAttempts),
              ),
              originalConsumedModelCents: RunSummary.#resources(
                group.map(({ originalResources }) => originalResources?.consumedModelCents),
              ),
            },
          ]),
      ),
    };
  }

  public static metrics(results: readonly ExecutionResult[]): Record<string, MetricSummary> {
    const names = new Set(results.flatMap(({ metrics }) => Object.keys(metrics)));
    return Object.fromEntries(
      [...names]
        .sort()
        .map((name) => [name, RunSummary.#aggregate(results.map(({ metrics }) => metrics[name]))]),
    );
  }

  static #aggregate(metrics: readonly (Metric | undefined)[]): MetricSummary {
    const ratios = metrics.filter((metric) => metric?.kind === 'ratio');
    const values = metrics.filter((metric) => metric?.kind === 'value').map(({ value }) => value);
    if (ratios.length > 0 && values.length === 0) {
      const numerator = ratios.reduce((sum, ratio) => sum + ratio.numerator, 0);
      const denominator = ratios.reduce((sum, ratio) => sum + ratio.denominator, 0);
      const points = ratios.map((ratio) => ratio.numerator / ratio.denominator);
      return {
        aggregation: 'micro',
        value: numerator / denominator,
        numerator,
        denominator,
        measured: ratios.length,
        unavailable: metrics.length - ratios.length,
        min: Math.min(...points),
        max: Math.max(...points),
      };
    }
    if (values.length > 0 && ratios.length === 0)
      return {
        aggregation: 'macro',
        value: values.reduce((sum, value) => sum + value, 0) / values.length,
        measured: values.length,
        unavailable: metrics.length - values.length,
        min: Math.min(...values),
        max: Math.max(...values),
      };
    return { aggregation: 'unavailable', value: null, measured: 0, unavailable: metrics.length };
  }

  static #resources(values: readonly (number | null | undefined)[]): ResourceSummary {
    const known = values.filter((value) => typeof value === 'number');
    return {
      total: known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0),
      measured: known.length,
      unavailable: values.length - known.length,
    };
  }
}

/** Compares only equivalent inputs, modes and metric definitions. */
export class RunComparison {
  public static compare(
    baseline: RecordedRun,
    candidate: RecordedRun,
    baselineVariant?: string,
    candidateVariant?: string,
  ): RunComparisonReport {
    const first = RunComparison.#variant(baseline, baselineVariant);
    const second = RunComparison.#variant(candidate, candidateVariant);
    const left = baseline.manifest;
    const right = candidate.manifest;
    if (
      left.status !== 'complete' ||
      right.status !== 'complete' ||
      left.feature !== right.feature ||
      left.datasetDigest !== right.datasetDigest ||
      left.contract !== right.contract ||
      left.scoringVersion !== right.scoringVersion ||
      left.scorer !== right.scorer ||
      Fingerprint.json(left.policy) !== Fingerprint.json(right.policy) ||
      first.mode !== second.mode ||
      RunComparison.#coordinates(first.results) !== RunComparison.#coordinates(second.results)
    )
      throw new Error(
        'Runs are incompatible. Compare complete runs with the same cases, fixtures, annotations, mode, repetitions and scorer.',
      );
    const a = RunSummary.metrics(first.results);
    const b = RunSummary.metrics(second.results);
    const names = new Set([...Object.keys(a), ...Object.keys(b)]);
    return {
      baseline: { run: left.id, variant: first.id },
      candidate: { run: right.id, variant: second.id },
      metrics: Object.fromEntries(
        [...names].sort().map((name) => {
          const before = a[name];
          const after = b[name];
          const comparable =
            before !== undefined &&
            after !== undefined &&
            before.aggregation === after.aggregation &&
            before.value !== null &&
            after.value !== null;
          return [
            name,
            {
              baseline: before ?? null,
              candidate: after ?? null,
              delta: comparable ? after.value - before.value : null,
            },
          ];
        }),
      ),
    };
  }

  static #variant(run: RecordedRun, id: string | undefined): ComparedVariant {
    const variant =
      id === undefined && run.manifest.variants.length === 1
        ? run.manifest.variants[0]
        : run.manifest.variants.find((entry) => entry.id === id);
    if (variant === undefined)
      throw new Error('Select an existing variant for each comparison run.');
    return {
      ...variant,
      results: run.results.filter(({ identity }) => identity.variantId === variant.id),
    };
  }

  static #coordinates(results: readonly ExecutionResult[]): string {
    return JSON.stringify(
      results
        .map(({ identity, scopeDigest }) => [
          identity.caseId,
          identity.repetition,
          scopeDigest ?? null,
        ])
        .sort(),
    );
  }
}
