import type {
  Association,
  AssertionSupport,
  RecordId,
  Record_Callable,
  Record_ClassDeclaration,
  Record_Component,
  Record_Operation,
  SirRecord,
  Snapshot,
} from '../../../../../../docs/sir/executable/generated/model';
import { CanonicalIdentity } from './canonical-identity';
import { type FactProposal, type FactTaskGrant, SemanticProposalRejection } from './fact-proposals';
import { SirIntegrityError } from './sir-integrity-error';

type EvidenceId = RecordId<'SourceSpan'>;
type Slot =
  | { readonly kind: 'Component'; readonly anchor: Record_ClassDeclaration }
  | { readonly kind: 'Operation'; readonly anchor: Record_Callable };
type Allocation =
  | { readonly record: Record_Component; readonly slot: Extract<Slot, { kind: 'Component' }> }
  | { readonly record: Record_Operation; readonly slot: Extract<Slot, { kind: 'Operation' }> };

/** Allocates logical boundaries only at declared, independently checked implementation anchors. */
export class SirSemanticBoundaries {
  private readonly slots = new Map<string, Slot>();
  private readonly ownership: ReadonlySet<string>;
  private readonly origins: Map<RecordId, SirRecord>;
  private readonly handles: ReadonlyMap<RecordId, string>;

  constructor(
    private readonly structural: Snapshot,
    subjects: ReadonlyMap<string, SirRecord>,
  ) {
    this.origins = new Map(structural.records.map((record) => [record.id, record]));
    this.handles = new Map([...subjects].map(([handle, record]) => [record.id, handle]));
    const bodyOwners = new Set(
      structural.records.flatMap((record) =>
        record.kind === 'Sequence' && record.placement?.kind === 'root' ? [record.ownerId] : [],
      ),
    );
    const ownership = new Set<string>();
    for (const association of structural.associations) {
      if (association.kind !== 'StructuralPart' && association.kind !== 'Declares') continue;
      const owner = this.origins.get(association.sourceId);
      const declaration = this.origins.get(association.targetId);
      if (declaration?.kind !== 'Callable' || !bodyOwners.has(declaration.id)) continue;
      if (declaration.callableKind !== 'method' && declaration.callableKind !== 'function')
        continue;
      this.slots.set(this.handle(declaration.id), { kind: 'Operation', anchor: declaration });
      if (owner?.kind === 'ClassDeclaration') {
        this.slots.set(this.handle(owner.id), { kind: 'Component', anchor: owner });
        ownership.add(CanonicalIdentity.tuple([owner.id, declaration.id]));
      }
    }
    this.ownership = ownership;
  }

  grants(): FactTaskGrant['slots'] {
    return [...this.slots]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([handle, slot]) => ({
        handle,
        anchor: this.anchor(slot.anchor.id),
        kinds: [slot.kind],
      }));
  }

  /** Authorizes an identity against its exact slot and existing evidence. */
  allocate(
    proposal: Extract<FactProposal, { kind: 'proposeRecord' }>,
    evidence: readonly (EvidenceId | undefined)[],
  ): Allocation {
    const slot = this.slots.get(proposal.handle);
    if (
      slot === undefined ||
      slot.kind !== proposal.recordKind ||
      this.anchor(slot.anchor.id) !== proposal.anchorHandle ||
      proposal.contextHandle !== null
    )
      throw new SemanticProposalRejection('Semantic identity slot is unauthorized');
    const origin = this.origins.get(this.structural.sourceRevisionId);
    if (origin?.kind !== 'SourceRevision')
      throw new SirIntegrityError(
        this.structural.snapshotId,
        'Semantic identity has no source revision',
      );
    const identity = {
      policy: 'logical-boundary' as const,
      key: CanonicalIdentity.tuple([slot.kind, slot.anchor.id]),
    };
    const source = { repository: origin.repositoryIdentifier, revision: origin.revisionIdentifier };
    const evidenceIds = this.evidence(slot.anchor, evidence);
    return slot.kind === 'Component'
      ? {
          slot,
          record: {
            id: CanonicalIdentity.recordId<'Component'>(source, identity),
            kind: 'Component',
            identity,
            evidenceIds,
          },
        }
      : {
          slot,
          record: {
            id: CanonicalIdentity.recordId<'Operation'>(source, identity),
            kind: 'Operation',
            identity,
            evidenceIds,
          },
        };
  }

  /** Connects a logical record to its checked declaration, independent of agent-supplied topology. */
  implementation(value: Allocation): Association {
    if (value.record.kind === 'Component') {
      const { record, slot } = value;
      return {
        kind: 'StructuralPart',
        id: CanonicalIdentity.associationId('StructuralPart', record.id, slot.anchor.id),
        sourceId: record.id,
        targetId: slot.anchor.id,
      };
    }
    const { record, slot } = value;
    if (slot.kind !== 'Operation') throw new Error('Operation allocation lost its callable anchor');
    return {
      kind: 'ImplementedBy',
      id: CanonicalIdentity.associationId('ImplementedBy', record.id, slot.anchor.id),
      sourceId: record.id,
      targetId: slot.anchor.id,
    };
  }

  exposure(
    proposal: Extract<FactProposal, { kind: 'assertAssociation' }>,
    allocated: ReadonlyMap<string, Allocation>,
    evidence: readonly (EvidenceId | undefined)[],
  ): { readonly association: Association; readonly evidence: AssertionSupport['evidenceIds'] } {
    const source = allocated.get(proposal.sourceHandle);
    const target = allocated.get(proposal.targetHandle);
    if (
      proposal.associationKind !== 'ExposesOperation' ||
      proposal.contextHandle !== null ||
      source?.record.kind !== 'Component' ||
      target?.record.kind !== 'Operation' ||
      !this.ownership.has(CanonicalIdentity.tuple([source.slot.anchor.id, target.slot.anchor.id]))
    )
      throw new SemanticProposalRejection(
        'Semantic exposure has no checked implementation boundary',
      );
    return {
      association: {
        kind: 'ExposesOperation',
        id: CanonicalIdentity.associationId('ExposesOperation', source.record.id, target.record.id),
        sourceId: source.record.id,
        targetId: target.record.id,
      },
      evidence: this.evidence(target.slot.anchor, evidence),
    };
  }

  private evidence(
    record: SirRecord,
    ids: readonly (EvidenceId | undefined)[],
  ): readonly EvidenceId[] {
    const exact = ids.filter(
      (id): id is EvidenceId => id !== undefined && record.evidenceIds.includes(id),
    );
    if (exact.length === 0 || exact.length !== ids.length)
      throw new SemanticProposalRejection('Semantic evidence does not establish this boundary');
    return exact;
  }

  private handle(id: RecordId): string {
    return 'boundary-' + this.anchor(id);
  }

  private anchor(id: RecordId): string {
    const handle = this.handles.get(id);
    if (handle === undefined)
      throw new SirIntegrityError(id, 'Boundary has no trusted source handle');
    return handle;
  }
}
