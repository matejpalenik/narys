import { z } from 'zod';
import { digest } from '../../evaluation/domain/model';

const nonempty = z.string().min(1);
export const referenceCheck = z.strictObject({
  owner: nonempty,
  path: nonempty,
  citation: digest,
  validity: z.enum(['verified', 'invalid', 'unavailable']),
  resolution: z.enum(['resolved', 'unresolved', 'unassessed', 'not-applicable']),
  reason: nonempty.optional(),
});

const disposition = z.discriminatedUnion('status', [
  z.strictObject({ id: nonempty, status: z.literal('bound'), recordId: nonempty }),
  z.strictObject({ id: nonempty, status: z.literal('withheld'), reason: nonempty }),
]);

export const extractionOutput = z.strictObject({
  version: z.literal(1),
  input: z.strictObject({
    sourceDigest: digest,
    repository: nonempty,
    revision: nonempty,
    packagedSourceDigest: digest.optional(),
    scope: z.json().optional(),
  }),
  cleanup: z.enum(['not-needed', 'deleted', 'unconfirmed']),
  submission: digest.optional(),
  remote: z
    .strictObject({ sessionId: nonempty, environmentId: nonempty, turnId: nonempty.optional() })
    .optional(),
  providerDiagnostic: z.json().optional(),
  discovery: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('unavailable') }),
    z.strictObject({
      kind: z.literal('retrieved'),
      identity: z.strictObject({ runId: nonempty, federationSha256: digest }),
      sha256: digest,
      text: z.string().nullable(),
      redacted: z.boolean(),
      parsed: z.json().optional(),
      contractIssue: nonempty.optional(),
    }),
  ]),
  references: z.array(referenceCheck),
  admission: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('not-run') }),
    z.strictObject({
      kind: z.literal('rejected'),
      reason: nonempty,
      dispositions: z.array(disposition),
    }),
    z.strictObject({
      kind: z.literal('admitted'),
      snapshot: z.json(),
      dispositions: z.array(disposition),
      coverage: z.json(),
    }),
  ]),
});

export type ExtractionOutput = z.output<typeof extractionOutput>;
export type ReferenceCheck = z.output<typeof referenceCheck>;
