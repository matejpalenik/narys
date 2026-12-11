import { type AssertionResult, Metrics, type Metric, type QualityPolicy, Verdict } from './model';

/** Applies explicit gates without averaging away failed or unavailable critical checks. */
export class QualityGate {
  public static failures(
    assertions: readonly AssertionResult[],
    metrics: Readonly<Record<string, Metric>>,
    policies: readonly QualityPolicy[],
  ): string[] {
    const critical = assertions.filter(
      ({ critical, status }) => critical && status !== Verdict.Passed,
    );
    const failures = assertions
      .filter(({ critical, status }) => !critical && status === Verdict.Failed)
      .map(({ id }) => `Assertion ${id} failed.`);
    for (const policy of policies) {
      if (critical.length > policy.maxCriticalViolations)
        failures.push(
          `Critical assertions did not pass: ${critical.map(({ id }) => id).join(', ')}.`,
        );
      for (const id of policy.requireConclusive) {
        const status = assertions.find((assertion) => assertion.id === id)?.status;
        if (status !== Verdict.Passed && status !== Verdict.Failed)
          failures.push(`Assertion ${id} requires a conclusive result.`);
      }
      for (const [name, minimum] of Object.entries(policy.minimumMetrics)) {
        const value = Metrics.number(metrics[name]);
        if (value === undefined || value < minimum)
          failures.push(
            `Metric ${name} must reach ${minimum}. Observed ${value ?? 'unavailable'}.`,
          );
      }
    }
    return [...new Set(failures)];
  }
}
