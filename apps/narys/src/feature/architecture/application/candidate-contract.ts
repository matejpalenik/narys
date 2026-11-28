import { z } from 'zod';
import type { RepositoryReadFile } from './repository-reader';

const expectedCallSchema = z.object({
  functionName: z.string().min(1).max(120),
  callee: z.string().min(1).max(120),
  line: z.number().int().positive().max(100_000),
});

/** Validates one model candidate before it reaches the source-check port. */
export const CandidateSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/),
  scopeId: z.literal('root'),
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(500),
  uncertainty: z.string().max(500).nullable(),
  source: z
    .object({
      path: z.string().min(1).max(240),
      startLine: z.number().int().positive().max(100_000),
      endLine: z.number().int().positive().max(100_000),
      expectedCalls: z.array(expectedCallSchema).max(8),
    })
    .nullable(),
});

/** Validates only model claims; graph facts are derived from checks that establish source support. */
export const CandidateStartingMapSchema = z.object({
  observations: z.array(CandidateSchema).max(40),
});

export type Candidate = z.infer<typeof CandidateSchema>;
export type CandidateStartingMap = z.infer<typeof CandidateStartingMapSchema>;

/** The bounded model input contains only source already selected at a pinned revision. */
export interface ProposeCandidates {
  readonly path: string;
  readonly revision: string;
  readonly files: readonly RepositoryReadFile[];
  readonly signal: AbortSignal;
}
