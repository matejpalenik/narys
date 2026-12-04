/** Serialized evidence states owned by the Architecture domain. */
export const ObservationStatus = Object.freeze({
  supported: 'supported',
  unconfirmed: 'unconfirmed',
  possibleDivergence: 'possible-divergence',
} as const);
export type ObservationStatus = (typeof ObservationStatus)[keyof typeof ObservationStatus];

/** One checked source range at a specific workspace, scope, claim and commit. */
export interface SourceEvidence {
  readonly workspaceId: string;
  readonly scopeId: string;
  readonly claimId: string;
  readonly revision: string;
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly excerpt: string;
  readonly role?: string | undefined;
  readonly url: string;
}

/** A checked or explicitly uncertain statement about one map revision. */
export interface Observation {
  readonly id: string;
  readonly scopeId: string;
  readonly title: string;
  readonly description: string;
  readonly status: ObservationStatus;
  readonly evidence?: SourceEvidence;
  /** The independently checked declaration supporting a call relationship. */
  readonly targetEvidence?: SourceEvidence;
  /** Checked role-specific source spans beyond the primary and target excerpts. */
  readonly additionalEvidence?: readonly SourceEvidence[];
  readonly uncertainty?: string;
  /** The source-supported element affected by this unconfirmed observation at this revision. */
  readonly subjectId?: string;
}

/** A map area has explicit parentage so navigation is never inferred from array order. */
export interface ArchitectureScope {
  readonly id: string;
  readonly parentId: string | null;
  readonly label: string;
}

/** Identifies the syntax verified for a starting-map element. */
export const SourceElementKind = Object.freeze({
  function: 'function',
  method: 'method',
  call: 'call',
} as const);

/** Selects one checked source element classification. */
export type SourceElementKind = (typeof SourceElementKind)[keyof typeof SourceElementKind];

/** A node's identity is separate from its name and is bound to a source-backed claim. */
/** Identifies the presentation of a source-verified architecture element. */
export const ArchitectureDisplayKind = {
  ClientApp: 'client-app',
  HttpServer: 'http-server',
  Worker: 'worker',
  Database: 'database',
  ExternalSystem: 'external-system',
  SharedModule: 'shared-module',
  HttpOperation: 'http-operation',
  HttpResponse: 'http-response',
  WorkItem: 'work-item',
  Workflow: 'workflow',
  ServerEntry: 'server-entry',
  AuthorizationGate: 'authorization-gate',
  WorkflowStep: 'workflow-step',
  WorkerInvocation: 'worker-invocation',
  Transaction: 'transaction',
  TableGroup: 'table-group',
  Table: 'table',
  Column: 'column',
  Constraint: 'constraint',
  Index: 'index',
  MigrationRunner: 'migration-runner',
  Migration: 'migration',
  IntegrationOperation: 'integration-operation',
} as const;
export type ArchitectureDisplayKind =
  (typeof ArchitectureDisplayKind)[keyof typeof ArchitectureDisplayKind];

export interface ArchitectureElementPresentation {
  readonly kind: ArchitectureDisplayKind;
  readonly technology?: string | undefined;
}

export interface ArchitectureElement {
  readonly id: string;
  readonly scopeId: string;
  readonly name: string;
  readonly kind?: SourceElementKind | undefined;
  readonly presentation?: ArchitectureElementPresentation | undefined;
  /** Display group opened by this source-backed component. */
  readonly expandableScopeId?: string | undefined;
  readonly responsibility: string;
  readonly evidenceClaimId: string;
}

/** Locates a checked component in its authorized publication scope. */
export interface ComponentPathStep {
  readonly elementId: string;
  readonly scopeId: string;
}

/** Preserves checked endpoints independently of their current visual representatives. */
export interface RelationshipEndpointPaths {
  /** Root-to-leaf memberships ending in the exact source element. */
  readonly sourcePath: readonly ComponentPathStep[];
  /** Root-to-leaf memberships ending in the exact target element. */
  readonly targetPath: readonly ComponentPathStep[];
  /** Name of the checked destination, before its page is loaded. */
  readonly targetName?: string | undefined;
}

/** Chooses the treatment of a checked flow step or dependency. */
export type RelationshipPresentation =
  | { readonly kind: 'dependency' }
  | { readonly kind: 'flow-entry' }
  | {
      readonly kind: 'flow-step';
      readonly condition?: string | undefined;
      readonly route?: 'side' | undefined;
    };

/** A relationship identifies both graph endpoints and its decisive source claim. */
export interface ArchitectureRelationship {
  readonly id: string;
  readonly scopeId: string;
  readonly sourceElementId: string;
  readonly targetElementId: string;
  readonly kind: string;
  readonly evidenceClaimId: string;
  /** Canonical scope where a projected relationship's evidence can be inspected. */
  readonly evidenceScopeId?: string | undefined;
  /** Visible group endpoints used while the checked occurrence is collapsed. */
  readonly sourceGroupElementId?: string | undefined;
  readonly targetGroupElementId?: string | undefined;
  readonly endpointPaths?: RelationshipEndpointPaths | undefined;
  readonly presentation?: RelationshipPresentation | undefined;
  readonly predicateIri?: string | undefined;
}

/** An immutable map with explicit scope ancestry, graph endpoints and revision-backed claims. */
export interface StartingMap {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly path: string;
  readonly commit: string;
  /** Identifies an expandable publication root. Legacy maps use their existing scope navigation. */
  readonly projectionRoot?: string | undefined;
  /** Counts admitted findings when the publication stores its graph as indexed scope pages. */
  readonly findingCount?: number | undefined;
  readonly scopes: readonly ArchitectureScope[];
  readonly elements: readonly ArchitectureElement[];
  readonly relationships: readonly ArchitectureRelationship[];
  readonly observations: readonly Observation[];
}
