import type { Association, AssociationId, RecordId, SirRecord } from '@narys/semantic-model';
import { HttpRequestWitnesses } from '@narys/semantic-model/domain/http-request-witnesses';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { RelationContribution } from '../contract/generated/model';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { StructureFactSet } from './projection-facts';
import { ProjectionRelations } from './projection-relations';

type Receiver = Extract<
  SirRecord,
  { kind: typeof RecordKinds.FrontendBackendBridge.ReceiverAssessment }
>;

interface BrowserOwner {
  readonly id: RecordId;
  readonly records: readonly RecordId[];
  readonly associations: readonly AssociationId[];
}

interface HttpContribution {
  readonly ownerId: RecordId;
  readonly targetOwnerId: RecordId;
  readonly method: string;
  readonly pathId: RecordId<typeof RecordKinds.BehaviorPath>;
  readonly applicationId: RecordId<typeof RecordKinds.Application>;
  readonly contribution: RelationContribution & {
    readonly witness: Extract<RelationContribution['witness'], { kind: 'qualified' }>;
  };
}

/** Projects the admitted, routed browser possibility through witnessed displayed owners. */
export class ProjectionHttpRelations {
  readonly #incoming: Map<string, Map<Association['kind'], Association[]>> = new Map();
  readonly #witnesses: HttpRequestWitnesses;
  readonly #knowledge: ReturnType<typeof ProjectionRelations.knowledge>;
  readonly #records: ReadonlyMap<string, SirRecord>;

  public constructor(
    records: ReadonlyMap<string, SirRecord>,
    facts: Pick<StructureFactSet, 'associations' | 'provenance'>,
  ) {
    this.#records = records;

    const { provenance, associations } = facts;
    this.#knowledge = ProjectionRelations.knowledge(
      records,
      provenance.facts,
      provenance.associations,
    );
    for (const association of associations) {
      if (this.#knowledge.bases(association.id).length === 0) continue;
      const byKind =
        this.#incoming.get(association.targetId) ?? new Map<Association['kind'], Association[]>();
      const incoming = byKind.get(association.kind) ?? [];
      incoming.push(association);
      byKind.set(association.kind, incoming);
      this.#incoming.set(association.targetId, byKind);
    }
    this.#witnesses = new HttpRequestWitnesses(
      records,
      associations.filter(({ id }) => this.#knowledge.bases(id).length > 0),
      provenance,
    );
  }

  /** Counts the same routed occurrence once while retaining each applicable assessment. */
  public forScope(visible: ReadonlySet<string>): readonly HttpContribution[] {
    const interactions = new Map<string, HttpContribution>();
    const assessments = [...this.#records.values()]
      .filter((record) => record.kind === RecordKinds.FrontendBackendBridge.ReceiverAssessment)
      .sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));
    for (const assessment of assessments) {
      for (const entry of this.forAssessment(assessment, visible)) {
        const { ownerId, targetOwnerId, method, pathId, applicationId, contribution } = entry;
        const { sourceId, targetId, contextIds, qualifierIds, witness } = contribution;
        const key = CanonicalIdentity.serialize(
          [
            ownerId,
            targetOwnerId,
            method,
            pathId,
            applicationId,
            sourceId,
            targetId,
            contextIds,
            qualifierIds,
          ],
          'preserve',
        );
        const previous = interactions.get(key);
        if (previous === undefined) {
          interactions.set(key, entry);
          continue;
        }
        const first = previous.contribution;
        if (first.witness.orderedWitness.length > 128) continue;
        interactions.set(key, {
          ...previous,
          contribution: {
            ...first,
            witness: {
              ...first.witness,
              orderedWitness: [
                ...new Set([
                  ...first.witness.orderedWitness,
                  witness.recordId,
                  ...witness.orderedWitness,
                ]),
              ],
            },
            supportBases: [
              ...new Set([...first.supportBases, ...contribution.supportBases]),
            ].sort(),
          },
        });
      }
    }
    return [...interactions.values()];
  }

  public forAssessment(
    assessment: Receiver,
    visible: ReadonlySet<string>,
  ): readonly HttpContribution[] {
    const witness = this.#witnesses.forAssessment(assessment.id);
    if (witness === undefined) return [];
    const outbound = witness.outbound;
    const operation = witness.operation;
    const [method] = outbound.extensions?.[ExtensionFields.Frontend.OutboundRequestMethod] ?? [];
    const [address] = operation.extensions?.[ExtensionFields.Backend.MountedPathTemplate] ?? [];
    const written = this.#records.get(
      outbound.extensions?.[ExtensionFields.Frontend.WrittenRequestDestination]?.[0] ?? '',
    );
    const destination = this.#records.get(
      outbound.extensions?.[ExtensionFields.Frontend.ResolvedRequestDestination]?.[0] ?? '',
    );
    if (
      method === undefined ||
      address === undefined ||
      written?.kind !== RecordKinds.Frontend.WrittenRequestDestination ||
      destination?.kind !== RecordKinds.Frontend.ResolvedRequestDestination ||
      outbound.extensions?.[ExtensionFields.Frontend.DestinationResolution]?.[0] !==
        'resolved-relative' ||
      destination.extensions?.[ExtensionFields.Frontend.ResolvedDestinationAddress]?.[0] !== address
    )
      return [];

    return this.owners(assessment, visible).flatMap((owner) => {
      const exposures = this.#relations(operation.id, AssociationKinds.ExposesOperation).flatMap<{
        readonly exposure: Association;
        readonly membership: Association | undefined;
      }>((exposure) => {
        const { sourceId } = exposure;
        if (!visible.has(sourceId) || sourceId === owner.id) return [];
        if (sourceId === witness.receivingApplicationId)
          return [{ exposure, membership: undefined }];
        const membership = this.#relations(sourceId, AssociationKinds.StructuralPart).find(
          (relation) => relation.sourceId === witness.receivingApplicationId,
        );
        return membership === undefined ? [] : [{ exposure, membership }];
      });
      const routed =
        !visible.has(operation.id) && exposures.length === 1 ? exposures[0] : undefined;
      const targetOwnerId = routed?.exposure.sourceId ?? operation.id;
      const orderedWitness = [
        ...new Set([
          ...owner.records,
          ...owner.associations,
          ...witness.premiseIds,
          ...witness.routeAssociations,
          written.id,
          destination.id,
          ...(routed === undefined ? [] : [targetOwnerId, routed.exposure.id]),
          ...(routed?.membership === undefined ? [] : [routed.membership.id]),
        ]),
      ];
      const premises = [assessment.id, ...orderedWitness];
      if (premises.some((id) => this.#knowledge.bases(id).length === 0)) return [];
      return [
        {
          ownerId: owner.id,
          targetOwnerId,
          method,
          pathId: witness.pathId,
          applicationId: witness.receivingApplicationId,
          contribution: {
            sourceId: outbound.id,
            targetId: operation.id,
            scopeRelation: visible.has(targetOwnerId) ? 'internal' : 'outgoing',
            modality: 'configured',
            witness: {
              kind: 'qualified',
              recordKind: RecordKinds.FrontendBackendBridge.ReceiverAssessment,
              recordId: assessment.id,
              orderedWitness,
            },
            supportBases: [...new Set(premises.flatMap((id) => this.#knowledge.bases(id)))].sort(),
            contextIds: [
              ...new Set(
                premises.flatMap((id) => {
                  const context = this.#records.get(id)?.contextId;
                  return [
                    ...this.#knowledge.contexts(id),
                    ...(context === undefined ? [] : [context]),
                  ];
                }),
              ),
            ].sort(),
            qualifierIds: witness.qualifierIds,
          },
        },
      ];
    });
  }

  /** Finds the admitted displayed source even when no receiver could be established. */
  public owners(assessment: Receiver, visible: ReadonlySet<string>): readonly BrowserOwner[] {
    const extensions = assessment.extensions;
    const path = this.#records.get(
      extensions?.[ExtensionFields.FrontendBackendBridge.SelectedBrowserPath]?.[0] ?? '',
    );
    const outbound = this.#records.get(
      extensions?.[ExtensionFields.FrontendBackendBridge.AssessedRequest]?.[0] ?? '',
    );
    if (
      path?.kind !== RecordKinds.BehaviorPath ||
      outbound?.kind !== RecordKinds.Frontend.OutboundHttpRequest
    )
      return [];
    const paths = this.#relations(path.id, AssociationKinds.Frontend.HasBrowserBehaviorPath);
    const owners = new Map<string, BrowserOwner>();
    for (const entry of paths) {
      if (this.#records.get(entry.sourceId)?.kind !== RecordKinds.Frontend.UserAction) continue;
      for (const action of this.#relations(
        entry.sourceId,
        AssociationKinds.Frontend.OffersUserAction,
      )) {
        if (this.#records.get(action.sourceId)?.kind !== RecordKinds.Frontend.UserInterfaceElement)
          continue;
        for (const control of this.#relations(
          action.sourceId,
          AssociationKinds.Frontend.HasInterfaceElement,
        )) {
          if (
            visible.has(control.sourceId) &&
            this.#records.get(control.sourceId)?.kind === RecordKinds.Application &&
            !owners.has(control.sourceId)
          )
            owners.set(control.sourceId, {
              id: control.sourceId,
              records: [control.sourceId, action.sourceId, entry.sourceId],
              associations: [control.id, action.id, entry.id],
            });
        }
      }
    }
    const call = this.#records.get(
      outbound.extensions?.[ExtensionFields.Frontend.RequestCallSite]?.[0] ?? '',
    );
    if (
      owners.size === 0 &&
      call?.kind === RecordKinds.CallSite &&
      call.callerId !== undefined &&
      visible.has(call.callerId)
    ) {
      const entry = paths.find(
        ({ sourceId }) => this.#records.get(sourceId)?.kind === RecordKinds.Frontend.UserAction,
      );
      if (entry !== undefined)
        owners.set(call.callerId, {
          id: call.callerId,
          records: [call.callerId, entry.sourceId],
          associations: [entry.id],
        });
    }
    return [...owners.values()];
  }

  #relations(target: string, kind: Association['kind']): readonly Association[] {
    return (this.#incoming.get(target)?.get(kind) ?? []).toSorted((left, right) =>
      left.id < right.id ? -1 : Number(left.id > right.id),
    );
  }
}
