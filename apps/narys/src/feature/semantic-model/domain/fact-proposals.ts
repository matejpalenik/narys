import type {
  Association,
  Facet,
  RecordKind,
} from '../../../../../../docs/sir/executable/generated/model';

/** Trust grants supplied by the caller for one fact artifact in a repository-wide session. */
export interface FactTaskGrant {
  readonly taskId: string;
  readonly subjects: readonly string[];
  readonly evidence: readonly string[];
  readonly contexts: readonly string[];
  readonly slots: readonly {
    readonly handle: string;
    readonly anchor: string;
    readonly kinds: readonly RecordKind[];
  }[];
  readonly facets: readonly Facet['kind'][];
  readonly associations: readonly Association['kind'][];
  readonly references: readonly { readonly iri: string; readonly targets: readonly string[] }[];
  readonly vocabulary: readonly { readonly iri: string; readonly values: readonly string[] }[];
  readonly literals: readonly {
    readonly iri: string;
    readonly type: 'string' | 'boolean' | 'integer';
  }[];
}

interface ProposalSupport {
  readonly contextHandle: string | null;
  readonly evidenceHandles: readonly string[];
}

/** The registered draft.3 proposal variants, expressed only in caller-issued handles. */
export type FactProposal = ProposalSupport &
  (
    | {
        readonly kind: 'proposeRecord';
        readonly handle: string;
        readonly recordKind: RecordKind;
        readonly anchorHandle: string;
      }
    | {
        readonly kind: 'attachFacet';
        readonly subjectHandle: string;
        readonly facetKind: Facet['kind'];
      }
    | {
        readonly kind: 'assertLiteral';
        readonly subjectHandle: string;
        readonly predicateIri: string;
        readonly value: string | boolean | number;
      }
    | {
        readonly kind: 'assertReference';
        readonly subjectHandle: string;
        readonly predicateIri: string;
        readonly targetHandle: string;
      }
    | {
        readonly kind: 'assertVocabulary';
        readonly subjectHandle: string;
        readonly predicateIri: string;
        readonly valueIri: string;
      }
    | {
        readonly kind: 'assertAssociation';
        readonly associationKind: Association['kind'];
        readonly sourceHandle: string;
        readonly targetHandle: string;
      }
    | { readonly kind: 'withhold'; readonly subjectHandle: string; readonly reason: string }
  );

/** One schema-validated fact artifact. Its contents still require semantic reconciliation. */
export interface FactProposalBatch {
  readonly taskId: string;
  readonly proposals: readonly FactProposal[];
}

/** An individual, schema-valid proposal cannot establish the requested knowledge. */
export class SemanticProposalRejection extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'SemanticProposalRejection';
  }
}
