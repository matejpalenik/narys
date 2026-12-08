import type {
  GraphScene,
  MemberEntry,
  MemberListScene,
  ProjectionRequest,
  RelationContribution,
  RouteStep,
} from '../generated/model';
import type {
  Binding,
  InspectorRequest,
  InspectorResponse,
  Page,
  PageRequest,
  ResponseBinding,
} from '../../inspector/src/model';

/** Version of the protected transport carrying exact or verified limited results. */
export const scopedProjectionVersion = '0.1.0-draft.3';
export const relationshipPreviewLimit = 8;

/** Versions supported by the shared inspector materializer. */
export type ProjectionTransportVersion =
  ProjectionRequest['schemaVersion'] | typeof scopedProjectionVersion;

type WithVersion<Value, Version extends ProjectionTransportVersion> = Value extends {
  readonly schemaVersion: string;
}
  ? Omit<Value, 'schemaVersion'> & { readonly schemaVersion: Version }
  : never;

/** The selection request passed to the inspector after resolving any result handle. */
export type ProjectionInspectionRequest<
  Version extends ProjectionTransportVersion = ProjectionTransportVersion,
> = WithVersion<InspectorRequest, Version>;

/** The shared inspector's response at the selected request version. */
export type ProjectionInspectionResponse<
  Version extends ProjectionTransportVersion = ProjectionTransportVersion,
> = WithScopedOverview<WithVersion<InspectorResponse, Version>>;

/** An inspectable source-defined write whose written table lacks an established allocation. */
export interface ScopedUnresolvedWrite {
  readonly claimId: string;
  readonly writtenTarget: string;
}

/** A source-defined authorization outcome under the recorded gate conditions. */
export interface ScopedAuthorizationCase {
  readonly gateId: string;
  readonly permission: string;
  readonly outcome: 'allow' | 'deny';
  readonly conditions: readonly string[];
}

type WithScopedOverview<Value> = Value extends {
  readonly section: 'overview';
  readonly data: infer Data;
}
  ? Omit<Value, 'data'> & {
      readonly data: Data & {
        readonly unresolvedWrites?: readonly ScopedUnresolvedWrite[];
        readonly authorization?: readonly ScopedAuthorizationCase[];
      };
    }
  : Value;

/** Requires the exact issued result before any selection or citation is resolved. */
export type ScopedInspectorRequest = (
  | (ProjectionInspectionRequest<typeof scopedProjectionVersion> & {
      readonly contributionId?: string;
    })
  | ScopedContributionPageRequest
) & { readonly resultHandle: string };

/** Identifies the exact issued result that supplied this protected evidence. */
export type ScopedInspectorResponse = (
  | (ProjectionInspectionResponse<typeof scopedProjectionVersion> & {
      readonly contributionId?: string;
    })
  | ScopedContributionPageResponse
) & { readonly resultId: string };

/** Reads the exact interaction page of one directed relationship in the issued graph. */
export type ScopedContributionPageRequest = Omit<Binding, 'schemaVersion' | 'selection'> & {
  readonly schemaVersion: typeof scopedProjectionVersion;
  readonly section: 'contributions';
  readonly selection: { readonly kind: 'edge'; readonly id: string };
  readonly page: PageRequest;
};

/** Carries ordered evidence identities and the group count for the selected edge. */
export type ScopedContributionPageResponse = Omit<
  ResponseBinding,
  'schemaVersion' | 'selection'
> & {
  readonly schemaVersion: typeof scopedProjectionVersion;
  readonly section: 'contributions';
  readonly selection: ScopedContributionPageRequest['selection'];
  readonly page: Page<ScopedContributionEntry>;
};

/** Identifies the immutable semantic scope and the policy that interprets it. */
export type ScopedProjectionScope = Omit<
  ProjectionRequest['scope'],
  'policyVersion' | 'policyDigest'
> & {
  readonly policyVersion: typeof scopedProjectionVersion;
  readonly policyDigest: string;
};

/** Specifies an exact scope or continues a previously issued read in that scope. */
export type ScopedProjectionRequest = Omit<
  ProjectionRequest,
  'schemaVersion' | 'scope' | 'cursor'
> & {
  readonly schemaVersion: typeof scopedProjectionVersion;
  readonly scope: ScopedProjectionScope;
  readonly continuation?: string;
};

/** Reuses the graph and member payload fields under the scoped transport request. */
type ScopedScene<Scene> = Omit<Scene, 'schemaVersion' | 'request'> & {
  readonly schemaVersion: typeof scopedProjectionVersion;
  readonly request: ScopedProjectionRequest;
  readonly destinations?: readonly ScopedDestination[];
};

/** Supplies the witnessed route for a navigation action on an exact result occurrence. */
export interface ScopedDestination {
  readonly selectionId: string;
  readonly actionIndex: number;
  readonly route: readonly RouteStep[];
  /** Independently eligible single-context selections for a qualified workflow destination. */
  readonly eligibleContextIds?: readonly string[];
}

/** Describes the complete count behind one bounded relationship preview. */
export interface ScopedRelationshipExtent {
  readonly edgeId: string;
  readonly totalKnown: number;
}

/** Identifies one exact interaction in its directed relationship group. */
export interface ScopedContributionEntry {
  readonly id: string;
  readonly contribution: RelationContribution;
  readonly sourceLabel: string;
  readonly targetLabel: string;
}

/** Carries an established and completely accounted graph or member page. */
export type ScopedExactScene =
  | (ScopedScene<GraphScene> & {
      readonly relationshipExtents?: readonly ScopedRelationshipExtent[];
    })
  | ScopedScene<MemberListScene>;

/** Binds an issued view to the server's reproducible result and expiration time. */
export interface IssuedScopeBinding {
  readonly schemaVersion: typeof scopedProjectionVersion;
  readonly scopeId: string;
  readonly resultId: string;
  readonly resultHandle: string;
  readonly expiresAt: number;
}

/** Exposes exact accounting only on the exact outcome. */
export type ScopedProjectionResult = IssuedScopeBinding &
  (
    | { readonly kind: 'exact'; readonly view: ScopedExactScene; readonly continuation?: string }
    | {
        readonly kind: 'limited';
        readonly request: ScopedProjectionRequest;
        readonly entries: readonly MemberEntry[];
        readonly extent: 'unmeasured';
        readonly reason: 'reader-limit';
        readonly continuation?: string;
      }
  );
