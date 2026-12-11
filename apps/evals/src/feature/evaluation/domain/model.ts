import { z } from 'zod';

export const Profile = {
  Smoke: 'smoke',
  Regression: 'regression',
  Full: 'full',
  Benchmark: 'benchmark',
} as const;
export const Classification = {
  Development: 'development',
  Validation: 'validation',
  Regression: 'regression',
  Holdout: 'holdout',
} as const;
export const Verdict = {
  Passed: 'passed',
  Failed: 'failed',
  Unassessed: 'unassessed',
  Error: 'error',
} as const;
export const RunStatus = {
  Running: 'running',
  Complete: 'complete',
  Failed: 'failed',
  Incomplete: 'incomplete',
  Cancelled: 'cancelled',
} as const;
export const ExecutionStatus = {
  Passed: 'passed',
  Failed: 'failed',
  Error: 'error',
  Timeout: 'timeout',
  Cancelled: 'cancelled',
} as const;
export const Failure = {
  Configuration: 'configuration-error',
  Provider: 'provider-error',
  Timeout: 'timeout',
  Cancelled: 'cancelled',
  Contract: 'contract-violation',
  Evidence: 'evidence-violation',
  Missing: 'missing-finding',
  Forbidden: 'forbidden-finding',
  Incorrect: 'incorrect-finding',
  Unreviewed: 'unreviewed-finding',
  Admission: 'admission-failure',
  Evaluator: 'evaluator-error',
  Quality: 'quality-policy-failure',
} as const;

export const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/u);
export const digest = z.string().regex(/^[a-f0-9]{64}$/u);
export const profileName = z.enum(Profile);
export const classification = z.enum(Classification);
export const tier = z.int().min(1).max(7);
const nonempty = z.string().trim().min(1);

export const caseManifest = z.strictObject({
  version: z.literal(1),
  id: identifier,
  feature: identifier,
  description: nonempty,
  intent: nonempty,
  tier,
  capabilities: z.array(identifier).min(1),
  classification,
  profiles: z.array(profileName).min(1),
  input: z.unknown(),
  groundTruth: z.literal('ground-truth.json'),
  requirements: z.strictObject({ modes: z.array(identifier).min(1) }),
  assertions: z.array(identifier).min(1),
  critical: z.array(identifier).default([]),
  policy: z.lazy(() => qualityPolicy).optional(),
});

export const limitsSchema = z.strictObject({
  repetitions: z.int().min(1).max(100),
  concurrency: z.int().min(1).max(32),
  executionMs: z.int().min(1).max(86_400_000),
  runMs: z.int().min(1).max(86_400_000),
  maxExecutions: z.int().min(1).max(10_000),
  maxSessions: z.int().min(0).max(10_000),
  maxModelCents: z.int().positive().optional(),
});

export const qualityPolicy = z.strictObject({
  maxCriticalViolations: z.int().nonnegative().default(0),
  requireConclusive: z.array(identifier).default([]),
  minimumMetrics: z.record(identifier, z.number().nonnegative()).default({}),
});

export const diagnosticSchema = z.strictObject({
  category: z.enum(Failure),
  reason: nonempty,
  reference: z.string().optional(),
});

export const assertionSchema = z.strictObject({
  id: identifier,
  capability: identifier,
  status: z.enum(Verdict),
  expected: z.string(),
  observed: z.string(),
  critical: z.boolean(),
  metric: identifier.optional(),
  diagnostic: diagnosticSchema.optional(),
});

export const metricSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('unavailable'), reason: nonempty }),
  z.strictObject({
    kind: z.literal('ratio'),
    numerator: z.int().nonnegative(),
    denominator: z.int().positive(),
  }),
  z.strictObject({ kind: z.literal('value'), value: z.number().nonnegative() }),
]);

export const identitySchema = z.strictObject({
  id: digest,
  caseId: identifier,
  variantId: identifier,
  repetition: z.int().positive(),
  mode: identifier,
});

export const usageSchema = z.strictObject({
  inputTokens: z.int().nonnegative(),
  outputTokens: z.int().nonnegative(),
  totalTokens: z.int().nonnegative(),
});

export const resourcesSchema = z.strictObject({
  durationMs: z.number().nonnegative(),
  sessionCreationAttempts: z.int().nonnegative().nullable(),
  providerRequests: z.int().nonnegative().nullable(),
  usage: usageSchema.nullable(),
  consumedModelCents: z.number().nonnegative().nullable(),
});

export const originSchema = z.strictObject({
  runId: z.uuid(),
  executionId: digest,
  scorer: digest,
});

export const resultSchema = z.strictObject({
  version: z.literal(1),
  identity: identitySchema,
  status: z.enum(ExecutionStatus),
  origin: originSchema.optional(),
  resources: resourcesSchema,
  originalResources: resourcesSchema.optional(),
  assertions: z.array(assertionSchema),
  metrics: z.record(identifier, metricSchema),
  diagnostics: z.array(diagnosticSchema),
  artifactDigest: digest.optional(),
  scopeDigest: digest.optional(),
});

export type CaseManifest = z.output<typeof caseManifest>;
export type ProfileName = z.output<typeof profileName>;
export type Limits = z.output<typeof limitsSchema>;
export type QualityPolicy = z.output<typeof qualityPolicy>;
export type Diagnostic = z.output<typeof diagnosticSchema>;
export type AssertionResult = z.output<typeof assertionSchema>;
export type Metric = z.output<typeof metricSchema>;

/** Records the scoring decisions and evidence from one evaluation execution. */
export type Assessment = {
  readonly assertions: readonly AssertionResult[];
  readonly metrics: Readonly<Record<string, Metric>>;
  readonly diagnostics: readonly Diagnostic[];
};
export type ExecutionIdentity = z.output<typeof identitySchema>;
export type Resources = z.output<typeof resourcesSchema>;
export type ReplayOrigin = z.output<typeof originSchema>;
export type ExecutionResult = z.output<typeof resultSchema>;
export type Json = z.output<ReturnType<typeof z.json>>;

export const runMetrics = new Set([
  'critical-violations',
  'assertion-coverage',
  'provider-latency-ms',
  'replay-latency-ms',
  'provider-tokens',
  'consumed-model-cents',
]);

/** Ratios retain their counts for weighted aggregation across cases. */
export class Metrics {
  public static ratio(numerator: number, denominator: number): Metric {
    return denominator === 0
      ? { kind: 'unavailable', reason: 'No applicable observations' }
      : { kind: 'ratio', numerator, denominator };
  }

  public static number(metric: Metric | undefined): number | undefined {
    if (metric === undefined || metric.kind === 'unavailable') return undefined;
    return metric.kind === 'ratio' ? metric.numerator / metric.denominator : metric.value;
  }
}
