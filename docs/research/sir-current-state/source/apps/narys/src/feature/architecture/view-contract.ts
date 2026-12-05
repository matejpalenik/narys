import { z } from 'zod';

const revisionSchema = z.string().regex(/^[a-f0-9]{40}$/);
const githubUrl = z.url({ protocol: /^https$/, hostname: /^github\.com$/ });

const identifierSchema = z.string().min(1).max(120);

const componentPathStep = z.object({ elementId: identifierSchema, scopeId: identifierSchema });
const endpointPaths = z.object({
  sourcePath: z.array(componentPathStep).min(1).readonly(),
  targetPath: z.array(componentPathStep).min(1).readonly(),
  targetName: z.string().optional(),
});
const relationshipPresentation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('dependency') }),
  z.object({ kind: z.literal('flow-entry') }),
  z.object({
    kind: z.literal('flow-step'),
    condition: z.string().optional(),
    route: z.literal('side').optional(),
  }),
]);

export type ComponentPathStep = z.infer<typeof componentPathStep>;
export type RelationshipEndpointPaths = z.infer<typeof endpointPaths>;
export type RelationshipPresentation = z.infer<typeof relationshipPresentation>;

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
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    excerpt: z.string().min(1).max(8_000),
    role: z.string().min(1).max(80).optional(),
    url: githubUrl,
  })
  .refine((value) => value.endLine >= value.startLine);
export type SourceEvidenceView = z.infer<typeof SourceEvidenceSchema>;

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
    targetEvidence: SourceEvidenceSchema.optional(),
    additionalEvidence: z.array(SourceEvidenceSchema).readonly().optional(),
    uncertainty: z.string().max(500).optional(),
    subjectId: identifierSchema.optional(),
  })
  .refine(
    (value) =>
      (value.status === WorkspaceObservationStatus.unconfirmed || value.evidence !== undefined) &&
      (value.targetEvidence === undefined || value.evidence !== undefined),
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
  z.object({
    kind: z.literal('files'),
    commit: revisionSchema,
    parent: z.uuid().optional(),
    cursor: z.uuid().optional(),
    // A displayed path can use a six-character escape for each original character.
    search: z
      .string()
      .max(240 * 6)
      .optional(),
  }),
  z.object({ kind: z.literal('canvas'), context: canvasContextSchema, scopeId: identifierSchema }),
  z.object({
    kind: z.literal('coverage-paths'),
    commit: revisionSchema,
    groupId: identifierSchema,
    cursor: z.uuid().optional(),
  }),
  z.object({
    kind: z.literal('components'),
    publicationId: identifierSchema,
    scopeId: identifierSchema,
    commit: revisionSchema,
    cursor: z
      .string()
      .regex(/^[\da-f]{64}$/)
      .optional(),
  }),
  z.object({
    kind: z.literal('component-search'),
    publicationId: identifierSchema,
    commit: revisionSchema,
    search: z.string().trim().min(1).max(120),
    cursor: identifierSchema.optional(),
  }),
  z.object({
    kind: z.literal('observation'),
    context: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('map'),
        commit: revisionSchema,
        publicationId: identifierSchema.optional(),
      }),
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
  projectionRoot: identifierSchema.optional(),
  nextCursor: z
    .string()
    .regex(/^[\da-f]{64}$/)
    .nullable()
    .optional(),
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
        presentation: z
          .object({
            kind: z.enum([
              'client-app',
              'http-server',
              'worker',
              'database',
              'external-system',
              'shared-module',
              'http-operation',
              'http-response',
              'work-item',
              'workflow',
              'server-entry',
              'authorization-gate',
              'workflow-step',
              'worker-invocation',
              'transaction',
              'table-group',
              'table',
              'column',
              'constraint',
              'index',
              'migration-runner',
              'migration',
              'integration-operation',
            ]),
            technology: z.string().min(1).max(120).optional(),
          })
          .optional(),
        evidenceClaimId: identifierSchema,
        expandableScopeId: identifierSchema.optional(),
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
        evidenceScopeId: identifierSchema.optional(),
        sourceGroupElementId: identifierSchema.optional(),
        targetGroupElementId: identifierSchema.optional(),
        endpointPaths: endpointPaths.optional(),
        presentation: relationshipPresentation.optional(),
        predicateIri: z.string().optional(),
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

/** Reports the repository revision and separate inventory and index progress. */
export const RepositoryAnalysisViewSchema = z.object({
  branch: z.string(),
  commit: revisionSchema,
  sourceUrl: githubUrl,
  filesReady: z.boolean(),
  firstMap: z
    .object({
      status: z.enum(['pending', 'partial', 'available', 'unavailable']),
      publicationId: identifierSchema.nullable(),
      scopes: z
        .array(
          z.object({
            id: identifierSchema,
            label: z.string(),
            phase: z.string(),
            status: z.string(),
            reason: z.string().nullable(),
            reportedReason: z.boolean().optional(),
            pathCount: z.number().int().nonnegative().optional(),
          }),
        )
        .readonly(),
    })
    .optional(),
  status: z.enum(['queued', 'running', 'checked', 'failed']),
  coverage: z
    .array(
      z.object({
        project: z.string(),
        status: z.string(),
        reason: z.string().nullable(),
      }),
    )
    .readonly(),
});

/** Exposes the stored coverage statuses through the sanctioned server schema. */
export function repositoryCoverageStatusSchema<T extends Readonly<Record<string, string>>>(
  statuses: T,
) {
  return z.enum(statuses);
}

export type RepositoryAnalysisView = z.infer<typeof RepositoryAnalysisViewSchema>;

/** One authorized directory page bound to a verified inventory. */
export const RepositoryFilesPageSchema = z.object({
  entries: z
    .array(
      z.object({
        id: z.uuid(),
        path: z.string(),
        sourcePath: z.string().regex(/^(?:[a-zA-Z0-9._~!'()*\/-]|%[0-9A-F]{2})+$/),
        mode: z.enum(['040000', '100644', '100755', '120000', '160000']),
      }),
    )
    .readonly(),
  nextCursor: z.uuid().nullable(),
});
export type RepositoryFilesPage = z.infer<typeof RepositoryFilesPageSchema>;

/** An authorized page of exact tracked members for one index or extraction gap. */
export const RepositoryCoveragePageSchema = RepositoryFilesPageSchema.extend({
  commit: revisionSchema,
  groupId: identifierSchema,
});
export type RepositoryCoveragePage = z.infer<typeof RepositoryCoveragePageSchema>;

/** Locates matching checked elements in one authorized publication. */
export const ComponentSearchPageSchema = z.object({
  publicationId: identifierSchema,
  commit: revisionSchema,
  items: z
    .array(
      z.object({
        elementId: identifierSchema,
        label: z.string(),
        path: z
          .array(
            z.object({
              scopeId: identifierSchema,
              cursor: z
                .string()
                .regex(/^[\da-f]{64}$/)
                .optional(),
            }),
          )
          .min(1)
          .readonly(),
      }),
    )
    .readonly(),
  nextCursor: identifierSchema.optional(),
});
export type ComponentSearchPage = z.infer<typeof ComponentSearchPageSchema>;
export type ReadComponentSearch = (
  publicationId: string,
  commit: string,
  search: string,
  signal: AbortSignal,
  cursor?: string,
) => Promise<ComponentSearchPage>;

const readResultSchema = z.object({
  map: WorkspaceMapViewSchema,
  repositoryAnalysis: RepositoryAnalysisViewSchema.optional(),
  files: RepositoryFilesPageSchema.optional(),
  coveragePaths: RepositoryCoveragePageSchema.optional(),
  componentSearch: ComponentSearchPageSchema.optional(),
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
