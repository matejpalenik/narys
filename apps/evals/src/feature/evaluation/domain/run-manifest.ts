import { z } from 'zod';
import {
  digest,
  identifier,
  identitySchema,
  limitsSchema,
  profileName,
  qualityPolicy,
  RunStatus,
  type ExecutionResult,
} from './model';

const caseEntry = z.strictObject({
  id: identifier,
  fixture: digest,
  fingerprint: digest,
  truthDigest: digest,
  truthVersion: z.int().positive(),
});

export const manifestSchema = z.strictObject({
  version: z.literal(1),
  id: z.uuid(),
  feature: identifier,
  profile: profileName,
  kind: z.enum(['live', 'replay', 'self-test']),
  status: z.enum(RunStatus),
  startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().optional(),
  repositoryRevision: z.string().nullable(),
  implementation: digest,
  scorer: digest,
  scoringVersion: z.string(),
  contract: z.string(),
  datasetDigest: digest,
  node: z.string(),
  engine: z.string(),
  cases: z.array(caseEntry).min(1),
  variants: z
    .array(z.strictObject({ id: identifier, mode: identifier, provenance: z.json() }))
    .min(1),
  executions: z.array(identitySchema).min(1),
  limits: limitsSchema,
  policy: qualityPolicy,
  replayOf: z.uuid().optional(),
  engineResult: z.string().optional(),
  failure: z.string().optional(),
});

export type RunManifest = z.output<typeof manifestSchema>;
export type CaseProvenance = z.output<typeof caseEntry>;
export type RunDescriptor = Omit<
  RunManifest,
  'version' | 'id' | 'status' | 'startedAt' | 'completedAt' | 'engineResult' | 'failure'
>;

export interface RecordedRun {
  readonly manifest: RunManifest;
  readonly results: readonly ExecutionResult[];
}

/** Determines the terminal state using observed results and the planned logical executions. */
export class RunLifecycle {
  public static finish(input: {
    readonly results: readonly ExecutionResult[];
    readonly planned: number;
    readonly interrupted: boolean;
    readonly timedOut: boolean;
    readonly engineFailed: boolean;
  }): RunManifest['status'] {
    if (input.interrupted) return RunStatus.Cancelled;
    if (input.timedOut || input.results.length !== input.planned) return RunStatus.Incomplete;
    if (
      input.engineFailed ||
      input.results.some(
        ({ status }) => status === 'error' || status === 'timeout' || status === 'cancelled',
      )
    )
      return RunStatus.Failed;
    return RunStatus.Complete;
  }
}
