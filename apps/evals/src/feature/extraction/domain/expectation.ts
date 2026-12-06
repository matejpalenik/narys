import { z } from 'zod';
import { SemanticFindingsContract, findingEvidenceSchema } from '@narys/worker/findings';
import { identifier } from '../../evaluation/domain/model';

const expected = {
  id: identifier,
  finding: SemanticFindingsContract.findings.element,
  matchText: z.boolean().default(true),
  reviewedEvidence: z.array(findingEvidenceSchema).default([]),
};

/** Validates one annotated finding and its expected evaluation outcome. */
export const expectation = z.discriminatedUnion('category', [
  z.strictObject({ ...expected, category: z.literal('required') }),
  z.strictObject({ ...expected, category: z.literal('forbidden') }),
  z.strictObject({ ...expected, category: z.literal('optional') }),
  z.strictObject({
    ...expected,
    category: z.literal('unresolved'),
    behavior: z.enum(['omit', 'limitation', 'either']),
    limitation: SemanticFindingsContract.findings.element.optional(),
  }),
]);

/** An annotated finding expectation after validation and defaults. */
export type Expectation = z.output<typeof expectation>;
