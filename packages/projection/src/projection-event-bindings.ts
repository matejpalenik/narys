import type {
  Association,
  AssertionSupport,
  Record_frontend_EventHandlerBinding,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

const ownershipKinds: ReadonlySet<Association['kind']> = new Set([
  AssociationKinds.Frontend.HasInterfaceElement,
  AssociationKinds.Frontend.OffersUserAction,
  AssociationKinds.Frontend.HasEventHandlerBinding,
]);

/** Projects the configured handler of a source-defined browser action. */
export class ProjectionEventBindings {
  readonly #incoming: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #knowledge: RelationshipKnowledge;

  public constructor(knowledge: RelationshipKnowledge, associations: readonly Association[]) {
    this.#knowledge = knowledge;

    for (const association of associations) {
      if (!ownershipKinds.has(association.kind)) continue;
      const links = this.#incoming.get(association.targetId) ?? [];
      links.push(association);
      this.#incoming.set(association.targetId, links);
    }
  }

  /** Reads the explicit registration target and callable regardless of current context. */
  public static links(this: void, record: SirRecord): readonly RecordId[] {
    return record.kind === RecordKinds.Frontend.EventHandlerBinding
      ? [
          ...(record.extensions?.[ExtensionFields.Frontend.EventTargetElement] ?? []),
          ...(record.extensions?.[ExtensionFields.Frontend.BoundHandler] ?? []),
        ]
      : [];
  }

  /** Includes source for the frontend facet that establishes membership in this recipe. */
  public static sourceIds(
    this: void,
    record: SirRecord,
  ): readonly RecordId<typeof RecordKinds.SourceSpan>[] {
    return [
      ...record.evidenceIds,
      ...(record.kind === RecordKinds.Application
        ? (record.facets ?? []).flatMap(({ kind, evidenceIds }) =>
            kind === FacetKinds.Frontend.WebFrontend ? evidenceIds : [],
          )
        : []),
    ];
  }

  /** Retains the original action when collapsing into its witnessed frontend application. */
  public *forBinding(
    binding: Record_frontend_EventHandlerBinding,
    members: ReadonlySet<string>,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): Generator<
    {
      event?: string;
      contribution?: RelationContribution;
      owner: string;
      bindingId: RecordId<typeof RecordKinds.Frontend.EventHandlerBinding>;
    },
    void,
    unknown
  > {
    for (const link of this.#linksInto(
      binding.id,
      AssociationKinds.Frontend.HasEventHandlerBinding,
    )) {
      const action = this.#knowledge.records.get(link.sourceId);
      if (action?.kind !== RecordKinds.Frontend.UserAction) continue;
      const applications = this.#applications(action.id);
      const [application] = applications.keys();
      const owner = members.has(action.id)
        ? action.id
        : applications.size === 1 && application !== undefined && members.has(application)
          ? application
          : undefined;
      if (owner === undefined) continue;
      const checked = this.#derive(binding, link, applications, owner, direction);
      yield { owner, bindingId: binding.id, ...checked };
    }
  }

  #derive(
    binding: Record_frontend_EventHandlerBinding,
    action: Association,
    owners: ReadonlyMap<string, readonly string[]>,
    owner: string,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): { event: string; contribution: RelationContribution } | undefined {
    const ext = binding.extensions;
    const [event] = ext?.[ExtensionFields.Frontend.EventType] ?? [];
    const [targetId] = ext?.[ExtensionFields.Frontend.EventTargetElement] ?? [];
    const [handlerId] = ext?.[ExtensionFields.Frontend.BoundHandler] ?? [];
    if (
      ext?.[ExtensionFields.Frontend.EventType]?.length !== 1 ||
      !event?.trim() ||
      ext[ExtensionFields.Frontend.EventTargetElement]?.length !== 1 ||
      targetId === undefined ||
      ext[ExtensionFields.Frontend.BoundHandler]?.length !== 1 ||
      handlerId === undefined
    )
      return undefined;
    const { records, bases } = this.#knowledge;
    const element = records.get(targetId);
    const handler = records.get(handlerId);
    if (
      element?.kind !== RecordKinds.Frontend.UserInterfaceElement ||
      handler?.kind !== RecordKinds.Callable
    )
      return undefined;
    const shared = this.#linksInto(
      element.id,
      AssociationKinds.Frontend.HasInterfaceElement,
    ).filter(({ sourceId }) => owners.has(sourceId));
    const [frontend] = shared;
    if (
      shared.length !== 1 ||
      frontend === undefined ||
      (owner !== action.sourceId && owner !== frontend.sourceId)
    )
      return undefined;
    const path = [
      ...new Set([
        action.sourceId,
        action.id,
        frontend.sourceId,
        frontend.id,
        ...(owners.get(frontend.sourceId) ?? []),
        element.id,
        handler.id,
      ]),
    ];
    const witnessRecords: SirRecord[] = [binding];
    const hasSource = (id: RecordId<typeof RecordKinds.SourceSpan>) =>
      records.get(id)?.kind === RecordKinds.SourceSpan && bases(id).length > 0;
    const assertedLinks: AssertionSupport[] = [];
    for (const id of path) {
      const record = records.get(id);
      if (record !== undefined) witnessRecords.push(record);
      else {
        const supports = ProjectionRelations.sourceBackedSupports(
          this.#knowledge.supports(id),
          hasSource,
        );
        if (supports.length === 0) return undefined;
        assertedLinks.push(...supports);
      }
    }
    const evidence = [
      ...new Set([
        ...witnessRecords.flatMap(ProjectionEventBindings.sourceIds),
        ...assertedLinks.flatMap(({ evidenceIds }) => evidenceIds),
      ]),
    ].sort();
    if (
      binding.evidenceIds.length === 0 ||
      element.evidenceIds.length === 0 ||
      handler.evidenceIds.length === 0 ||
      evidence.some((span) => !hasSource(span)) ||
      witnessRecords.some(({ id }) => bases(id).length === 0)
    )
      return undefined;
    return {
      event,
      contribution: ProjectionRelations.withPremiseSupport(
        {
          sourceId: action.sourceId,
          targetId: handler.id,
          scopeRelation: direction(owner, handler.id),
          modality: 'configured',
          witness: {
            kind: 'qualified',
            recordKind: binding.kind,
            recordId: binding.id,
            orderedWitness: [...path, ...evidence],
          },
          supportBases: [...new Set(assertedLinks.map(({ basis }) => basis))].sort(),
          contextIds: [
            ...new Set(
              assertedLinks.flatMap(({ contextId }) =>
                contextId === undefined ? [] : [contextId],
              ),
            ),
          ].sort(),
          qualifierIds: [element.id],
        },
        [...witnessRecords.map(({ id }) => id), ...evidence],
        this.#knowledge,
      ),
    };
  }

  #applications(actionId: string): ReadonlyMap<string, readonly string[]> {
    const result = new Map<string, string[]>();
    const { records } = this.#knowledge;
    for (const offered of this.#linksInto(actionId, AssociationKinds.Frontend.OffersUserAction)) {
      if (records.get(offered.sourceId)?.kind !== RecordKinds.Frontend.UserInterfaceElement)
        continue;
      for (const owns of this.#linksInto(
        offered.sourceId,
        AssociationKinds.Frontend.HasInterfaceElement,
      )) {
        const app = records.get(owns.sourceId);
        if (
          app?.kind !== RecordKinds.Application ||
          !app.facets?.some(({ kind }) => kind === FacetKinds.Frontend.WebFrontend)
        )
          continue;
        const supports = result.get(app.id) ?? [];
        supports.push(offered.sourceId, offered.id, owns.id);
        result.set(app.id, supports);
      }
    }
    for (const values of result.values()) values.sort();
    return result;
  }

  #linksInto(id: string, kind: Association['kind']): readonly Association[] {
    return (this.#incoming.get(id) ?? []).filter((link) => link.kind === kind);
  }
}
