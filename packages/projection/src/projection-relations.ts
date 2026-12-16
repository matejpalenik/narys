import type {
  Association,
  AssertionSupport,
  Record_CallSite,
  RecordId,
  Record_ModuleReferenceResolution,
  SirRecord,
} from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import type { RelationContribution, SupportBasis } from '../contract/generated/model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const qualifiedRegions: ReadonlySet<SirRecord['kind']> = new Set([
  RecordKinds.BranchRegion,
  RecordKinds.Loop,
  RecordKinds.CollectionIteration,
  RecordKinds.CatchClause,
  RecordKinds.FinallyClause,
]);

/** Supplies the applicable support used by the relationship rules. */
export interface RelationshipKnowledge {
  readonly records: ReadonlyMap<string, SirRecord>;
  readonly supports: (id: string) => readonly AssertionSupport[];
  readonly bases: (id: string) => readonly SupportBasis[];
  readonly contexts: (id: string) => readonly string[];
}

/** Derives scoped relationships from the registered, checked canonical witness shapes. */
export class ProjectionRelations {
  public static readonly workImplementationKinds: readonly [
    typeof AssociationKinds.BackgroundWorkAndEvents.HasHandlerCallable,
    typeof AssociationKinds.BackgroundWorkAndEvents.HasWorkOperation,
  ] = [
    AssociationKinds.BackgroundWorkAndEvents.HasHandlerCallable,
    AssociationKinds.BackgroundWorkAndEvents.HasWorkOperation,
  ] as const satisfies readonly Association['kind'][];

  public static isWorkImplementation(kind: Association['kind']): boolean {
    return this.workImplementationKinds.some((candidate) => candidate === kind);
  }

  /** Keeps alternate supports whose complete cited source applies to this selection. */
  public static sourceBackedSupports(
    supports: readonly AssertionSupport[],
    hasSource: (id: AssertionSupport['evidenceIds'][number]) => boolean,
  ): readonly AssertionSupport[] {
    return supports.filter(
      ({ evidenceIds }) => evidenceIds.length > 0 && evidenceIds.every(hasSource),
    );
  }

  /** Preserves the declared work implementation and the applicable source-defined endpoints. */
  public static workImplementation(
    link: Association,
    knowledge: RelationshipKnowledge,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): RelationContribution | undefined {
    const { id, kind, sourceId, targetId } = link;
    const { records, bases } = knowledge;
    const source = records.get(sourceId);
    const target = records.get(targetId);
    const valid =
      kind === AssociationKinds.BackgroundWorkAndEvents.HasHandlerCallable
        ? source?.kind === RecordKinds.BackgroundWorkAndEvents.WorkHandler &&
          target?.kind === RecordKinds.Callable
        : kind === AssociationKinds.BackgroundWorkAndEvents.HasWorkOperation &&
          target?.kind === RecordKinds.Operation &&
          (source?.kind === RecordKinds.BackgroundWorkAndEvents.WorkDefinition ||
            (source?.kind === RecordKinds.Operation &&
              source.facets?.some(
                ({ kind }) => kind === RecordKinds.BackgroundWorkAndEvents.WorkDefinition,
              )));
    if (!valid || source === undefined || target === undefined) return undefined;
    const availableSpans = (record: SirRecord) =>
      record.evidenceIds.filter(
        (span) => records.get(span)?.kind === RecordKinds.SourceSpan && bases(span).length > 0,
      );
    const sourceEvidence = availableSpans(source);
    const targetEvidence = availableSpans(target);
    const associationEvidence = this.sourceBackedSupports(
      knowledge.supports(id),
      (span) => records.get(span)?.kind === RecordKinds.SourceSpan && bases(span).length > 0,
    );
    const spans = associationEvidence.flatMap(({ evidenceIds }) => evidenceIds);
    const support = [sourceId, targetId, ...sourceEvidence, ...targetEvidence, ...spans];
    if (
      sourceEvidence.length === 0 ||
      targetEvidence.length === 0 ||
      associationEvidence.length === 0 ||
      support.some((id) => bases(id).length === 0)
    )
      return undefined;
    return this.withPremiseSupport(
      {
        sourceId,
        targetId,
        scopeRelation: direction(sourceId, targetId),
        modality: 'static-relation',
        witness: { kind: 'association', associationKind: kind, associationId: id },
        supportBases: [...new Set(associationEvidence.map(({ basis }) => basis))].sort(),
        contextIds: [
          ...new Set(
            associationEvidence.flatMap(({ contextId }) =>
              contextId === undefined ? [] : [contextId],
            ),
          ),
        ].sort(),
        qualifierIds: [],
      },
      support,
      knowledge,
    );
  }

  /** Resolves a written module reference through its exact admitted re-export chain. */
  public static resolvedModule(
    first: Record_ModuleReferenceResolution,
    knowledge: RelationshipKnowledge,
    scopeRelation: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): RelationContribution | undefined {
    const { records, bases, contexts } = knowledge;
    const path = this.modulePath(first, records);
    if (path === undefined || path.orderedWitness.some((premise) => bases(premise).length === 0))
      return undefined;
    const { sourceId, targetId, orderedWitness, qualifierIds } = path;
    return {
      sourceId,
      targetId,
      scopeRelation: scopeRelation(sourceId, targetId),
      modality: 'static-relation',
      witness: {
        kind: 'qualified',
        recordKind: RecordKinds.ModuleReferenceResolution,
        recordId: first.id,
        orderedWitness,
      },
      supportBases: [...new Set(orderedWitness.flatMap((premise) => bases(premise)))].sort(),
      contextIds: [
        ...new Set(
          orderedWitness.flatMap((premise) => [
            ...contexts(premise),
            ...(records.get(premise)?.contextId === undefined
              ? []
              : [records.get(premise)?.contextId ?? '']),
          ]),
        ),
      ].sort(),
      qualifierIds,
    };
  }

  /** Returns the admitted records in the exact resolution sequence before applying support. */
  public static modulePath(
    first: Record_ModuleReferenceResolution,
    records: ReadonlyMap<string, SirRecord>,
  ):
    | {
        readonly sourceId: RecordId<typeof RecordKinds.SourceModule>;
        readonly targetId: RecordId<typeof RecordKinds.SourceModule>;
        readonly orderedWitness: string[];
        readonly qualifierIds: string[];
      }
    | undefined {
    const written = records.get(first.referenceId);
    if (
      written?.kind !== RecordKinds.WrittenModuleReference ||
      records.get(written.moduleId)?.kind !== RecordKinds.SourceModule
    )
      return undefined;
    let step = first;
    const visited = new Set<string>();
    const orderedWitness: string[] = [written.moduleId];
    const qualifierIds: string[] = [];
    for (;;) {
      const { id, outcome, locatedModuleId, nextResolutionId } = step;
      const reference = records.get(step.referenceId);
      if (
        visited.has(id) ||
        outcome !== 'resolved' ||
        locatedModuleId === undefined ||
        reference?.kind !== RecordKinds.WrittenModuleReference ||
        records.get(locatedModuleId)?.kind !== RecordKinds.SourceModule
      )
        return undefined;
      visited.add(id);
      orderedWitness.push(reference.id, id, locatedModuleId);
      qualifierIds.push(reference.id);
      if (nextResolutionId === undefined) {
        return {
          sourceId: written.moduleId,
          targetId: locatedModuleId,
          orderedWitness,
          qualifierIds,
        };
      }
      const next = records.get(nextResolutionId);
      const reexport =
        next?.kind === RecordKinds.ModuleReferenceResolution
          ? records.get(next.referenceId)
          : undefined;
      if (
        next?.kind !== RecordKinds.ModuleReferenceResolution ||
        reexport?.kind !== RecordKinds.WrittenModuleReference ||
        reexport.moduleId !== locatedModuleId ||
        reexport.moduleReferenceKind !== 're-export' ||
        reexport.writtenLocalName !== reference.referencedExportName
      )
        return undefined;
      step = next;
    }
  }

  public static supported(row: SirRecord, knowledge: RelationshipKnowledge) {
    const { records, bases, supports } = knowledge;
    return (
      row.evidenceIds.length > 0 &&
      row.evidenceIds.every(
        (id) =>
          records.get(id)?.kind === 'SourceSpan' &&
          bases(id).length > 0 &&
          supports(row.id).some((s) => s.evidenceIds.includes(id)),
      )
    );
  }

  /** Traces physical ownership through the call's checked lexical parents. */
  public static callPath(
    call: Record_CallSite,
    records: ReadonlyMap<string, SirRecord>,
  ): readonly SirRecord[] | undefined {
    return call.callerId === call.ownerId ? this.placementPath(call, records) : undefined;
  }

  /** Lexical parents from the occurrence to its own root. Never follow a call as a child. */
  public static placementPath(
    row: SirRecord,
    records: ReadonlyMap<string, SirRecord>,
  ): readonly SirRecord[] | undefined {
    if (!('placement' in row) || row.placement?.kind !== 'child' || !row.ownerId) return undefined;
    const { ownerId } = row;
    const path: SirRecord[] = [];
    const seen = new Set<string>([row.id]);
    let parentId = row.placement.parentId;
    for (;;) {
      const parent = records.get(parentId);
      if (
        parent === undefined ||
        seen.has(parent.id) ||
        !('placement' in parent) ||
        parent.placement === undefined ||
        parent.ownerId !== ownerId
      )
        return undefined;
      seen.add(parent.id);
      path.push(parent);
      if (parent.placement.kind === 'root') return path;
      parentId = parent.placement.parentId;
    }
  }

  /** Keeps enclosing branches, iteration and cleanup qualifications available for inspection. */
  public static qualifiers(path: readonly SirRecord[]): readonly string[] {
    const ids = new Set<string>();
    for (const [index, region] of path.entries()) {
      if (qualifiedRegions.has(region.kind)) ids.add(region.id);
      if (region.kind !== RecordKinds.BranchRegion) continue;
      const decision = path[index + 1];
      if (decision?.kind === RecordKinds.Decision && decision.guardId !== undefined)
        ids.add(decision.guardId);
    }
    return [...ids].sort();
  }

  /** Indexes the admitted selected facts so inspection can replay the same rule. */
  public static knowledge(
    records: ReadonlyMap<string, SirRecord>,
    facts: ReadableSirSnapshot['provenance']['facts'],
    associations: ReadableSirSnapshot['provenance']['associations'] = [],
  ): RelationshipKnowledge {
    const support = new Map<string, AssertionSupport[]>();
    for (const { subjectId, supports } of facts) {
      const current = support.get(subjectId) ?? [];
      current.push(...supports);
      support.set(subjectId, current);
    }
    for (const { associationId, supports } of associations)
      support.set(associationId, [...supports]);
    return {
      records,
      supports: (id) => support.get(id) ?? [],
      bases: (id) => [...new Set((support.get(id) ?? []).map(({ basis }) => basis))].sort(),
      contexts: (id) =>
        [
          ...new Set(
            (support.get(id) ?? []).flatMap(({ contextId }) =>
              contextId === undefined ? [] : [contextId],
            ),
          ),
        ].sort(),
    };
  }

  /** Preserves declared and possible implementation targets as distinct interactions. */
  public static invocations(
    call: Record_CallSite,
    knowledge: RelationshipKnowledge,
    scopeRelation: (caller: string, target: string) => RelationContribution['scopeRelation'],
  ): readonly RelationContribution[] {
    const { records, bases } = knowledge;
    const { callerId, ownerId, targetReferenceId } = call;
    const written = records.get(targetReferenceId);
    if (
      callerId === undefined ||
      ownerId !== callerId ||
      records.get(callerId)?.kind !== RecordKinds.Callable ||
      written?.kind !== RecordKinds.WrittenCallTargetReference ||
      bases(callerId).length === 0 ||
      bases(call.id).length === 0 ||
      bases(written.id).length === 0
    )
      return [];
    const path = this.callPath(call, records);
    if (path === undefined || path.some(({ id }) => bases(id).length === 0)) return [];
    const qualifierIds = this.qualifiers(path);
    if (qualifierIds.some((id) => !records.has(id) || bases(id).length === 0)) return [];

    const contributions = new Map<string, RelationContribution>();
    for (const id of call.applicableBindingIds.toSorted()) {
      const binding = records.get(id);
      if (
        binding?.kind !== RecordKinds.TargetBinding ||
        binding.referenceId !== written.id ||
        records.get(binding.callableId)?.kind !== RecordKinds.Callable ||
        bases(id).length === 0 ||
        bases(binding.callableId).length === 0
      )
        continue;
      const premises = [
        callerId,
        call.id,
        written.id,
        binding.id,
        binding.callableId,
        ...path.map(({ id }) => id),
        ...qualifierIds,
      ];
      const contextIds = ProjectionRelations.#contextIds(premises, knowledge);
      const key = CanonicalIdentity.tuple([
        binding.callableId,
        binding.bindingLevel,
        ...contextIds,
      ]);
      const previous = contributions.get(key);
      const existing = previous?.witness.kind === 'binding' ? previous.witness.bindingIds : [];
      const supportBases = [
        ...new Set([...(previous?.supportBases ?? []), ...premises.flatMap(bases)]),
      ].sort();
      contributions.set(key, {
        sourceId: call.id,
        targetId: binding.callableId,
        scopeRelation: scopeRelation(callerId, binding.callableId),
        modality:
          binding.bindingLevel === 'declared' ? 'declared-target' : 'possible-implementation',
        witness: {
          kind: 'binding',
          callSiteId: call.id,
          writtenReferenceId: written.id,
          bindingIds: [...new Set([...existing, binding.id])],
          level: binding.bindingLevel,
        },
        supportBases,
        contextIds,
        qualifierIds,
      });
    }
    return [...contributions.values()];
  }

  /** Carries the applicable bases and contexts of additional required premises. */
  public static withPremiseSupport(
    contribution: RelationContribution,
    ids: readonly string[],
    knowledge: RelationshipKnowledge,
  ): RelationContribution {
    if (ids.length === 0) return contribution;
    return {
      ...contribution,
      supportBases: [
        ...new Set([...contribution.supportBases, ...ids.flatMap(knowledge.bases)]),
      ].sort(),
      contextIds: [
        ...new Set([
          ...contribution.contextIds,
          ...ProjectionRelations.#contextIds(ids, knowledge),
        ]),
      ].sort(),
    };
  }

  static #contextIds(ids: readonly string[], knowledge: RelationshipKnowledge): readonly string[] {
    return [
      ...new Set(
        ids.flatMap((id) => {
          const contextId = knowledge.records.get(id)?.contextId;
          return [...knowledge.contexts(id), ...(contextId === undefined ? [] : [contextId])];
        }),
      ),
    ].sort();
  }
}
