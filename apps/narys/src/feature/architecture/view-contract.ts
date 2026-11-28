import { z } from 'zod';

const sourceEvidenceSchema = z
  .object({
    workspaceId: z.string().min(1),
    scopeId: z.string().min(1),
    claimId: z.string().min(1),
    revision: z.string().regex(/^[a-f0-9]{40}$/i),
    path: z.string().min(1).max(240),
    startLine: z.number().int().positive().max(100_000),
    endLine: z.number().int().positive().max(100_000),
    excerpt: z.string().min(1).max(8_000),
    url: z.url(),
  })
  .refine((value) => value.endLine >= value.startLine && value.endLine - value.startLine < 40);

const observationSchema = z
  .object({
    id: z.string().min(1),
    scopeId: z.string().min(1),
    title: z.string().min(1).max(120),
    description: z.string().min(1).max(500),
    status: z.enum(['supported', 'unconfirmed']),
    evidence: sourceEvidenceSchema.optional(),
    uncertainty: z.string().max(500).optional(),
  })
  .refine((value) => value.status !== 'supported' || value.evidence !== undefined);

export const WorkspaceQuerySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('summary') }),
  z.object({
    kind: z.literal('observation'),
    context: z.object({ kind: z.literal('map'), commit: z.string().regex(/^[a-f0-9]{40}$/i) }),
    scopeId: z.string().min(1).max(120),
    target: z.object({ kind: z.literal('change'), id: z.string().min(1).max(80) }),
  }),
]);
export type WorkspaceQuery = z.infer<typeof WorkspaceQuerySchema>;

/** Identifies a syntax role available to the browser in a map response. */
export const WorkspaceElementKind = Object.freeze({
  function: 'function',
  method: 'method',
  call: 'call',
} as const);
/** Decodes a checked role from the workspace transport. */
export const WorkspaceElementKindSchema = z.enum(WorkspaceElementKind);
/** Represents the optional code role sent with an element. */
export type WorkspaceElementKind = z.infer<typeof WorkspaceElementKindSchema>;

export const SourceEvidenceSchema = sourceEvidenceSchema;
export type ObservationView = z.infer<typeof observationSchema> | { readonly kind: 'unavailable' };

export interface WorkspaceMapView {
  readonly status: 'building' | 'published' | 'unavailable';
  readonly path?: string;
  readonly commit?: string;
  readonly observations?: readonly {
    readonly id: string;
    readonly status: 'supported' | 'unconfirmed';
  }[];
  readonly scopes?: readonly {
    readonly id: string;
    readonly parentId: string | null;
    readonly label: string;
  }[];
  readonly elements?: readonly {
    readonly id: string;
    readonly scopeId: string;
    readonly name: string;
    readonly kind?: WorkspaceElementKind | undefined;
    readonly evidenceClaimId: string;
  }[];
  readonly relationships?: readonly {
    readonly id: string;
    readonly scopeId: string;
    readonly sourceElementId: string;
    readonly targetElementId: string;
    readonly kind: string;
    readonly evidenceClaimId: string;
  }[];
}

export type WorkspaceReadResult = {
  readonly map: WorkspaceMapView;
  readonly observation?: ObservationView;
};

export const ObservationViewSchema = observationSchema;
