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
export interface ArchitectureElement {
  readonly id: string;
  readonly scopeId: string;
  readonly name: string;
  readonly kind?: SourceElementKind | undefined;
  readonly responsibility: string;
  readonly evidenceClaimId: string;
}

/** A relationship identifies both graph endpoints and its decisive source claim. */
export interface ArchitectureRelationship {
  readonly id: string;
  readonly scopeId: string;
  readonly sourceElementId: string;
  readonly targetElementId: string;
  readonly kind: string;
  readonly evidenceClaimId: string;
}

/** An immutable map with explicit scope ancestry, graph endpoints and revision-backed claims. */
export interface StartingMap {
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly path: string;
  readonly commit: string;
  readonly scopes: readonly ArchitectureScope[];
  readonly elements: readonly ArchitectureElement[];
  readonly relationships: readonly ArchitectureRelationship[];
  readonly observations: readonly Observation[];
}
