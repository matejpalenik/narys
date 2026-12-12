import { join } from 'node:path';
import { z } from 'zod';
import {
  commandArgs,
  commandReceipt,
  commitSha,
  DeliveryEvidence,
  demonstrationReceipt,
  evidenceId,
  revisionBinding,
  type DeliveryRevision,
} from './delivery-evidence';

const checkPlan = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('command'),
    id: evidenceId,
    argv: commandArgs,
    required: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('github'),
    id: evidenceId,
    name: z.string().min(1),
    appId: z.int().positive(),
    required: z.boolean(),
  }),
]);

export const qualificationPlan = z.strictObject({
  schemaVersion: z.literal(1),
  revision: revisionBinding,
  checks: z.array(checkPlan).refine((checks) => checks.some(({ required }) => required), {
    message: 'Specify at least one mandatory check.',
  }),
  acceptance: z.array(
    z.strictObject({ id: z.string().regex(/^AC-\d{2,}$/), checks: z.array(evidenceId).nonempty() }),
  ),
  demonstration: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('required'),
      project: z.string().min(1),
      scenario: z.string().min(1),
    }),
    z.strictObject({ kind: z.literal('not-applicable'), reason: z.string().min(1) }),
    z.strictObject({
      kind: z.literal('exception'),
      reason: z.string().min(1),
      authorization: z.string().min(1),
    }),
  ]),
  independentReviewRequired: z.boolean(),
});

const githubChecks = z.object({
  check_runs: z.array(
    z.object({
      id: z.int().positive(),
      name: z.string(),
      head_sha: commitSha,
      status: z.string(),
      conclusion: z.string().nullable(),
      app: z.object({ id: z.int().positive() }).nullable(),
      details_url: z.url().nullable(),
    }),
  ),
});

const Outcome = Object.freeze({
  Passed: 'Passed',
  Failed: 'Failed',
  NotRun: 'Not run',
  NotApplicable: 'Not applicable',
} as const);

type Result = {
  readonly id: string;
  readonly result: (typeof Outcome)[keyof typeof Outcome];
  readonly evidence: readonly string[];
  readonly detail?: string;
};
type Plan = z.infer<typeof qualificationPlan>;
type Check = Plan['checks'][number];
type Assessment = {
  readonly revision: DeliveryRevision;
  readonly qualified: boolean;
  readonly projectEvidenceComplete: boolean;
  readonly checks: readonly Result[];
  readonly acceptance: readonly (Result & { readonly checks: readonly string[] })[];
  readonly demonstration: Result;
  readonly review: string;
};

export class DeliveryQualification {
  public static async assess(rawPlan: unknown, directory: string): Promise<Assessment> {
    const plan = qualificationPlan.parse(rawPlan);
    this.#checkReferences(plan);
    const github = plan.checks.some(({ kind }) => kind === 'github')
      ? await this.#read(join(directory, 'github-checks.json'), githubChecks)
      : undefined;
    const checks = await Promise.all(
      plan.checks.map(async (check) =>
        check.kind === 'command'
          ? await this.#command(check, plan.revision, directory)
          : this.#github(check, plan.revision, github),
      ),
    );
    const byId = new Map(checks.map((check) => [check.id, check]));
    const acceptance = plan.acceptance.map(({ id, checks }) => {
      const evidence = checks.map((check) => byId.get(check));
      return {
        id,
        result: evidence.some((row) => row?.result === Outcome.Failed)
          ? Outcome.Failed
          : evidence.every((row) => row?.result === Outcome.Passed)
            ? Outcome.Passed
            : Outcome.NotRun,
        evidence: [...new Set(evidence.flatMap((row) => row?.evidence ?? []))],
        checks,
      };
    });
    const demonstration = await this.#demonstration(plan, directory);
    const review = plan.independentReviewRequired
      ? 'Independent review requires a decision from the trusted review system.'
      : 'Review and merge decisions belong to the authorized reviewer and maintainer.';
    const projectEvidenceComplete =
      plan.checks.every(
        ({ id, required }) => !required || byId.get(id)?.result === Outcome.Passed,
      ) &&
      acceptance.every(({ result }) => result === Outcome.Passed) &&
      [Outcome.Passed, Outcome.NotApplicable].some((accepted) => accepted === demonstration.result);
    return {
      revision: plan.revision,
      qualified: projectEvidenceComplete && !plan.independentReviewRequired,
      projectEvidenceComplete,
      checks,
      acceptance,
      demonstration,
      review,
    };
  }

  static #checkReferences(plan: Plan): void {
    const ids = new Set(plan.checks.map(({ id }) => id));
    if (ids.size !== plan.checks.length) throw new Error('Check identifiers must be unique.');
    if (new Set(plan.acceptance.map(({ id }) => id)).size !== plan.acceptance.length) {
      throw new Error('Acceptance identifiers must be unique.');
    }
    for (const { id, checks } of plan.acceptance) {
      if (new Set(checks).size !== checks.length || checks.some((check) => !ids.has(check))) {
        throw new Error(id + ' must map to distinct declared checks.');
      }
    }
  }

  static async #command(
    check: Extract<Check, { kind: 'command' }>,
    revision: DeliveryRevision,
    directory: string,
  ): Promise<Result> {
    const path = join(directory, check.id + '.json');
    const receipt = await this.#read(path, commandReceipt);
    if (receipt === undefined) return { id: check.id, result: Outcome.NotRun, evidence: [] };

    const evidence = [path];
    if (
      receipt.id !== check.id ||
      !DeliveryEvidence.matches(revision, receipt.revision) ||
      JSON.stringify(check.argv) !== JSON.stringify(receipt.argv)
    ) {
      return {
        id: check.id,
        result: Outcome.Failed,
        evidence,
        detail: 'Receipt scope or command differs from the plan.',
      };
    }
    return {
      id: check.id,
      result:
        receipt.exitCode === null
          ? Outcome.NotRun
          : receipt.exitCode === 0
            ? Outcome.Passed
            : Outcome.Failed,
      evidence,
    };
  }

  static #github(
    check: Extract<Check, { kind: 'github' }>,
    revision: DeliveryRevision,
    response: z.infer<typeof githubChecks> | undefined,
  ): Result {
    const run = response?.check_runs
      .filter(
        (run) =>
          run.name === check.name &&
          run.app?.id === check.appId &&
          run.head_sha === revision.testedRevision,
      )
      .sort((left, right) => right.id - left.id)[0];
    const evidence = run ? [run.details_url ?? 'github-checks.json'] : [];
    if (
      !run ||
      run.status !== 'completed' ||
      run.conclusion === null ||
      run.conclusion === 'skipped'
    ) {
      return {
        id: check.id,
        result: Outcome.NotRun,
        evidence,
        detail: 'No completed check from the expected producer at the tested revision.',
      };
    }
    return {
      id: check.id,
      result: run.conclusion === 'success' ? Outcome.Passed : Outcome.Failed,
      evidence,
      detail: run.conclusion,
    };
  }

  static async #demonstration(plan: Plan, directory: string): Promise<Result> {
    const id = 'demonstration';
    const policy = plan.demonstration;
    if (policy.kind !== 'required') {
      return {
        id,
        result: Outcome.NotApplicable,
        evidence: policy.kind === 'exception' ? [policy.authorization] : [],
        detail: policy.reason,
      };
    }

    const path = join(directory, 'demonstration.json');
    const receipt = await this.#read(path, demonstrationReceipt);
    if (receipt === undefined) return { id, result: Outcome.NotRun, evidence: [] };
    if (!DeliveryEvidence.matches(plan.revision, receipt.revision)) {
      return {
        id,
        result: Outcome.Failed,
        evidence: [path],
        detail: 'The recording is for a different revision.',
      };
    }
    if (receipt.project !== policy.project || receipt.scenario !== policy.scenario) {
      return {
        id,
        result: Outcome.Failed,
        evidence: [path],
        detail: 'The recording covers a different journey.',
      };
    }

    const evidence = [path];
    for (const recording of receipt.recordings) {
      const video = join(directory, recording.file);
      try {
        const observed = await DeliveryEvidence.file(video);
        if (observed.sha256 !== recording.sha256 || observed.bytes !== recording.bytes) {
          throw new Error('The recording does not match its manifest.');
        }
      } catch {
        return {
          id,
          result: Outcome.Failed,
          evidence,
          detail: 'The recording file is absent or differs from its manifest.',
        };
      }
      evidence.push(video);
    }
    return { id, result: Outcome.Passed, evidence };
  }

  static async #read<Value>(path: string, schema: z.ZodType<Value>): Promise<Value | undefined> {
    try {
      return schema.parse(await DeliveryEvidence.json(path));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    }
  }
}
