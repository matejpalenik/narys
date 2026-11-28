import { z } from 'zod';

const revisionSchema = z.string().regex(/^[a-f0-9]{40}$/);
const githubUrl = z.url({ protocol: /^https$/, hostname: /^github\.com$/ });
const identifierSchema = z.string().min(1).max(120);

/** Named pane of an immutable before-and-after comparison. */
export const RevisionSide = Object.freeze({ before: 'before', after: 'after' } as const);
export type RevisionSide = (typeof RevisionSide)[keyof typeof RevisionSide];
export const RevisionSideSchema = z.enum(RevisionSide);

/** The exact repository, scope, revision, and source range supporting a claim. */
export const SourceEvidenceSchema = z
  .object({
    workspaceId: z.string().min(1),
    scopeId: z.string().min(1),
    claimId: z.string().min(1),
    revision: revisionSchema,
    path: z.string().min(1).max(240),
    startLine: z.number().int().positive().max(100_000),
    endLine: z.number().int().positive().max(100_000),
    excerpt: z.string().min(1).max(8_000),
    url: githubUrl,
  })
  .refine((value) => value.endLine >= value.startLine && value.endLine - value.startLine < 40);

export const WorkspaceObservationStatus = Object.freeze({
  supported: 'supported',
  unconfirmed: 'unconfirmed',
  possibleDivergence: 'possible-divergence',
} as const);
export type WorkspaceObservationStatus =
  (typeof WorkspaceObservationStatus)[keyof typeof WorkspaceObservationStatus];

/** A bound claim with decisive evidence or an explicit statement of uncertainty. */
export const ObservationViewSchema = z
  .object({
    id: z.string().min(1),
    scopeId: z.string().min(1),
    title: z.string().min(1).max(120),
    description: z.string().min(1).max(500),
    status: z.enum(WorkspaceObservationStatus),
    evidence: SourceEvidenceSchema.optional(),
    uncertainty: z.string().max(500).optional(),
    subjectId: identifierSchema.optional(),
  })
  .refine(
    (value) =>
      value.status === WorkspaceObservationStatus.unconfirmed || value.evidence !== undefined,
  );

export type ObservationView =
  z.infer<typeof ObservationViewSchema> | { readonly kind: 'unavailable' };

const comparisonContext = {
  comparisonId: identifierSchema,
  side: RevisionSideSchema,
};

const canvasContextSchema = z.object({ ...comparisonContext, commit: revisionSchema.optional() });

/** Selects the current map, one comparison side, or a claim at an exact revision. */
export const WorkspaceQuerySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('summary') }),
  z.object({ kind: z.literal('canvas'), context: canvasContextSchema, scopeId: identifierSchema }),
  z.object({
    kind: z.literal('observation'),
    context: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('map'), commit: revisionSchema }),
      z.object({ kind: z.literal('comparison'), ...comparisonContext, commit: revisionSchema }),
    ]),
    scopeId: identifierSchema,
    target: z.object({ kind: z.literal('change'), id: identifierSchema }),
  }),
]);
export type WorkspaceQuery = z.infer<typeof WorkspaceQuerySchema>;

/** Identifies a syntax role available to the browser in a map response. */
export const WorkspaceElementKind = Object.freeze({
  function: 'function',
  method: 'method',
  call: 'call',
} as const);
export const WorkspaceElementKindSchema = z.enum(WorkspaceElementKind);
export type WorkspaceElementKind = z.infer<typeof WorkspaceElementKindSchema>;

export const WorkspaceMapViewSchema = z.object({
  status: z.enum(['building', 'published', 'unavailable']),
  path: z.string().optional(),
  commit: revisionSchema.optional(),
  observations: z
    .array(
      z.object({
        id: identifierSchema,
        scopeId: identifierSchema.optional(),
        status: z.enum(WorkspaceObservationStatus),
        subjectId: identifierSchema.optional(),
      }),
    )
    .readonly()
    .optional(),
  scopes: z
    .array(
      z.object({ id: identifierSchema, parentId: identifierSchema.nullable(), label: z.string() }),
    )
    .readonly()
    .optional(),
  elements: z
    .array(
      z.object({
        id: identifierSchema,
        scopeId: identifierSchema,
        name: z.string(),
        kind: WorkspaceElementKindSchema.optional(),
        evidenceClaimId: identifierSchema,
      }),
    )
    .readonly()
    .optional(),
  relationships: z
    .array(
      z.object({
        id: identifierSchema,
        scopeId: identifierSchema,
        sourceElementId: identifierSchema,
        targetElementId: identifierSchema,
        kind: z.string(),
        evidenceClaimId: identifierSchema,
      }),
    )
    .readonly()
    .optional(),
});
export type WorkspaceMapView = z.infer<typeof WorkspaceMapViewSchema>;

export const MergeAttributionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pull-request'),
    number: z.number().int().positive(),
    title: z.string(),
    url: githubUrl,
  }),
  z.object({ kind: z.literal('branch'), reason: z.string() }),
]);

/** Links both revisions, and a GitHub PR only when its attribution is established. */
export const MergeListEntrySchema = z.object({
  id: identifierSchema,
  revisions: z.object({ before: revisionSchema, after: revisionSchema }),
  attribution: MergeAttributionSchema,
  roots: z.object({ before: identifierSchema, after: identifierSchema }),
});
export type MergeListEntry = z.infer<typeof MergeListEntrySchema>;

const ownerClaimSchema = z.object({ owner: z.string(), claimId: identifierSchema });

/** Describes the architectural consequence of a single immutable integration interval. */
export const MergeComparisonViewSchema = z.object({
  entry: MergeListEntrySchema,
  changes: z
    .array(
      z.object({
        kind: z.enum(['added', 'removed', 'modified']),
        subjectId: identifierSchema,
        claimId: identifierSchema,
      }),
    )
    .readonly(),
  responsibilityChanges: z
    .array(z.object({ before: ownerClaimSchema, after: ownerClaimSchema }))
    .readonly(),
  affectedBehavior: z
    .array(z.object({ scopeId: identifierSchema, label: z.string(), claimId: identifierSchema }))
    .readonly(),
  rationale: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('recorded'),
      summary: z.string(),
      source: z.string(),
      url: githubUrl,
    }),
    z.object({ kind: z.literal('missing') }),
  ]),
  deployment: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('unconfirmed') }),
    z.object({
      kind: z.literal('confirmed'),
      environment: z.string(),
      revision: revisionSchema,
      url: githubUrl,
    }),
  ]),
});
export type MergeComparisonView = z.infer<typeof MergeComparisonViewSchema>;

/** Reports pending analysis and material gaps separately from the last coherent map. */
export const WorkspaceProgressSchema = z.object({
  checking: z.boolean(),
  gaps: z.array(z.object({ label: z.string(), reason: z.string() })).readonly(),
});
export type WorkspaceProgress = z.infer<typeof WorkspaceProgressSchema>;

const readResultSchema = z.object({
  map: WorkspaceMapViewSchema,
  observation: z
    .union([ObservationViewSchema, z.object({ kind: z.literal('unavailable') })])
    .optional(),
  comparison: MergeComparisonViewSchema.optional(),
  progress: WorkspaceProgressSchema.optional(),
  recent: z.array(MergeListEntrySchema).readonly().optional(),
});
export type WorkspaceReadResult = z.infer<typeof readResultSchema>;

/** Decodes the authorized workspace response returned by the protected view endpoint. */
export const WorkspaceReadResultSchema = readResultSchema.extend({ kind: z.literal('workspace') });
