import type {
  Association,
  AssertionSupport,
  Record_frontend_EventHandlerBinding,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

const ownershipKinds: ReadonlySet<Association['kind']> = new Set([
  'frontend.HasInterfaceElement',
  'frontend.OffersUserAction',
  'frontend.HasEventHandlerBinding',
]);

/** Projects the configured handler of a source-defined browser action. */
export class ProjectionEventBindings {
  private readonly incoming = new Map<string, Association[]>();

  constructor(
    private readonly knowledge: RelationshipKnowledge,
    associations: readonly Association[],
  ) {
    for (const association of associations) {
      if (!ownershipKinds.has(association.kind)) continue;
      const links = this.incoming.get(association.targetId) ?? [];
      links.push(association);
      this.incoming.set(association.targetId, links);
    }
  }

  /** Reads the explicit registration target and callable regardless of current context. */
  static links(this: void, record: SirRecord): readonly RecordId[] {
    return record.kind === 'frontend.EventHandlerBinding'
      ? [
          ...(record.extensions?.['frontend.eventTargetElement'] ?? []),
          ...(record.extensions?.['frontend.boundHandler'] ?? []),
        ]
      : [];
  }

  /** Includes source for the frontend facet that establishes membership in this recipe. */
  static sourceIds(this: void, record: SirRecord): readonly RecordId<'SourceSpan'>[] {
    return [
      ...record.evidenceIds,
      ...(record.kind === 'Application'
        ? (record.facets ?? []).flatMap(({ kind, evidenceIds }) =>
            kind === 'frontend.WebFrontend' ? evidenceIds : [],
          )
        : []),
    ];
  }

  /** Retains the original action when collapsing into its witnessed frontend application. */
  *forBinding(
    binding: Record_frontend_EventHandlerBinding,
    members: ReadonlySet<string>,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ) {
    for (const link of this.linksInto(binding.id, 'frontend.HasEventHandlerBinding')) {
      const action = this.knowledge.records.get(link.sourceId);
      if (action?.kind !== 'frontend.UserAction') continue;
      const applications = this.applications(action.id);
      const [application] = applications.keys();
      const owner = members.has(action.id)
        ? action.id
        : applications.size === 1 && application !== undefined && members.has(application)
          ? application
          : undefined;
      if (owner === undefined) continue;
      const checked = this.derive(binding, link, applications, owner, direction);
      yield { owner, bindingId: binding.id, ...checked };
    }
  }

  private derive(
    binding: Record_frontend_EventHandlerBinding,
    action: Association,
    owners: ReadonlyMap<string, readonly string[]>,
    owner: string,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ) {
    const ext = binding.extensions;
    const [event] = ext?.['frontend.eventType'] ?? [];
    const [targetId] = ext?.['frontend.eventTargetElement'] ?? [];
    const [handlerId] = ext?.['frontend.boundHandler'] ?? [];
    if (
      ext?.['frontend.eventType']?.length !== 1 ||
      !event?.trim() ||
      ext['frontend.eventTargetElement']?.length !== 1 ||
      targetId === undefined ||
      ext['frontend.boundHandler']?.length !== 1 ||
      handlerId === undefined
    )
      return undefined;
    const { records, bases } = this.knowledge;
    const element = records.get(targetId);
    const handler = records.get(handlerId);
    if (element?.kind !== 'frontend.UserInterfaceElement' || handler?.kind !== 'Callable')
      return undefined;
    const shared = this.linksInto(element.id, 'frontend.HasInterfaceElement').filter(
      ({ sourceId }) => owners.has(sourceId),
    );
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
    const hasSource = (id: RecordId<'SourceSpan'>) =>
      records.get(id)?.kind === 'SourceSpan' && bases(id).length > 0;
    const assertedLinks: AssertionSupport[] = [];
    for (const id of path) {
      const record = records.get(id);
      if (record !== undefined) witnessRecords.push(record);
      else {
        const supports = ProjectionRelations.sourceBackedSupports(
          this.knowledge.supports(id),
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
        this.knowledge,
      ),
    };
  }

  private applications(actionId: string): ReadonlyMap<string, readonly string[]> {
    const result = new Map<string, string[]>();
    const { records } = this.knowledge;
    for (const offered of this.linksInto(actionId, 'frontend.OffersUserAction')) {
      if (records.get(offered.sourceId)?.kind !== 'frontend.UserInterfaceElement') continue;
      for (const owns of this.linksInto(offered.sourceId, 'frontend.HasInterfaceElement')) {
        const app = records.get(owns.sourceId);
        if (
          app?.kind !== 'Application' ||
          !app.facets?.some(({ kind }) => kind === 'frontend.WebFrontend')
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

  private linksInto(id: string, kind: Association['kind']): readonly Association[] {
    return (this.incoming.get(id) ?? []).filter((link) => link.kind === kind);
  }
}
