import type {
  Record_nextjs_app_router_ComponentUse,
  Record_WrittenModuleReference,
  RecordId,
  SirRecord,
} from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { RelationContribution } from '../contract/generated/model';
import { ExtensionFields, FacetKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

/** Projects source-written component uses through the checked value import chain. */
export class ProjectionComponentUses {
  /** Loads the resolution and selected client entry named by the occurrence. */
  public static links(this: void, record: SirRecord): readonly RecordId[] {
    if (record.kind === RecordKinds.NextjsAppRouter.ComponentUse) {
      const ext = record.extensions;
      return [
        ...record.evidenceIds,
        ...(ext?.[ExtensionFields.NextjsAppRouter.FirstResolution] ?? []),
        ...(ext?.[ExtensionFields.NextjsAppRouter.ResolvedClientEntry] ?? []),
      ];
    }
    if (record.kind === RecordKinds.NextjsAppRouter.ClientEntry) {
      const ext = record.extensions;
      return [
        ...record.evidenceIds,
        ...(ext?.[ExtensionFields.NextjsAppRouter.EntryModule] ?? []),
        ...(ext?.[ExtensionFields.NextjsAppRouter.CheckedApplication] ?? []),
        ...(ext?.[ExtensionFields.NextjsAppRouter.ClientDirectiveEvidence] ?? []),
      ];
    }
    return [];
  }

  /** Resolves the occurrence's issuing module even when its client target is unresolved. */
  public static reference(
    record: Record_nextjs_app_router_ComponentUse,
    records: ReadonlyMap<string, SirRecord>,
  ): Record_WrittenModuleReference | undefined {
    const ids = record.extensions?.[ExtensionFields.NextjsAppRouter.ComponentReference] ?? [];
    const [id] = ids;
    const reference = id !== undefined && ids.length === 1 ? records.get(id) : undefined;
    return reference?.kind === RecordKinds.WrittenModuleReference &&
      records.get(reference.moduleId)?.kind === RecordKinds.SourceModule
      ? reference
      : undefined;
  }

  /** Requires the same checked application and export at every applicable resolution step. */
  public static derive(
    record: Record_nextjs_app_router_ComponentUse,
    knowledge: RelationshipKnowledge,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): RelationContribution | undefined {
    const { records } = knowledge;
    const ext = record.extensions;
    const reference = this.reference(record, records);
    const [entryId] = ext?.[ExtensionFields.NextjsAppRouter.ResolvedClientEntry] ?? [];
    const [firstId] = ext?.[ExtensionFields.NextjsAppRouter.FirstResolution] ?? [];
    const names = ext?.[ExtensionFields.NextjsAppRouter.WrittenComponentName] ?? [];
    if (
      reference?.moduleReferenceKind !== 'import' ||
      names.length !== 1 ||
      names[0] !== reference.writtenLocalName ||
      ext?.[ExtensionFields.NextjsAppRouter.ResolvedClientEntry]?.length !== 1 ||
      entryId === undefined ||
      ext[ExtensionFields.NextjsAppRouter.FirstResolution]?.length !== 1 ||
      firstId === undefined
    )
      return undefined;
    const entry = records.get(entryId);
    const first = records.get(firstId);
    if (
      entry?.kind !== RecordKinds.NextjsAppRouter.ClientEntry ||
      first?.kind !== RecordKinds.ModuleReferenceResolution ||
      first.referenceId !== reference.id
    )
      return undefined;
    const client = entry.extensions;
    const [application] = client?.[ExtensionFields.NextjsAppRouter.CheckedApplication] ?? [];
    const app = application === undefined ? undefined : records.get(application);
    const appEvidence =
      app?.kind === RecordKinds.Application
        ? (app.facets ?? [])
            .filter(({ kind }) => kind === FacetKinds.Backend.HttpBackendApplication)
            .flatMap(({ evidenceIds }) => evidenceIds)
        : [];
    if (
      appEvidence.length === 0 ||
      !appEvidence.every((span) => records.get(span)?.kind === RecordKinds.SourceSpan) ||
      client?.[ExtensionFields.NextjsAppRouter.CheckedApplication]?.length !== 1 ||
      application === undefined
    )
      return undefined;
    const chain = ProjectionRelations.resolvedModule(first, knowledge, direction);
    const entryModules = client[ExtensionFields.NextjsAppRouter.EntryModule] ?? [];
    if (
      chain?.witness.kind !== 'qualified' ||
      entryModules.length !== 1 ||
      entryModules[0] !== chain.targetId
    )
      return undefined;
    const chainEvidence = new Set<string>();
    for (const id of chain.witness.orderedWitness) {
      const premise = records.get(id);
      if (premise?.kind === RecordKinds.ModuleReferenceResolution) {
        const apps = premise.extensions?.[ExtensionFields.NextjsAppRouter.CheckedApplication] ?? [];
        if (
          apps.length !== 1 ||
          apps[0] !== application ||
          premise.evidenceIds.length === 0 ||
          !premise.evidenceIds.every((span) => records.get(span)?.kind === RecordKinds.SourceSpan)
        )
          return undefined;
        for (const span of premise.evidenceIds) chainEvidence.add(span);
      } else if (premise?.kind === RecordKinds.WrittenModuleReference) {
        if (premise.moduleReferenceUsage !== 'value') return undefined;
        const cited = ProjectionComponentUses.#citations(
          premise.evidenceIds,
          premise.moduleId,
          knowledge,
        );
        if (cited.length === 0) return undefined;
        for (const span of cited) chainEvidence.add(span);
      }
    }
    const last = records.get(chain.qualifierIds.at(-1) ?? '');
    const entryExports = client[ExtensionFields.NextjsAppRouter.EntryExportName] ?? [];
    if (
      last?.kind !== RecordKinds.WrittenModuleReference ||
      entryExports.length !== 1 ||
      entryExports[0] !== last.referencedExportName
    )
      return undefined;

    const source = ProjectionComponentUses.#citations(
      record.evidenceIds,
      chain.sourceId,
      knowledge,
    );
    const definition = ProjectionComponentUses.#citations(
      entry.evidenceIds,
      chain.targetId,
      knowledge,
    );
    const directive = ProjectionComponentUses.#citations(
      client[ExtensionFields.NextjsAppRouter.ClientDirectiveEvidence] ?? [],
      chain.targetId,
      knowledge,
    );
    if (source.length === 0 || definition.length === 0 || directive.length === 0) return undefined;
    const orderedWitness = [
      ...new Set([
        application,
        ...appEvidence.toSorted(),
        ...chain.witness.orderedWitness,
        ...[...chainEvidence].sort(),
        ...source,
        entry.id,
        ...definition,
        ...directive,
      ]),
    ];
    const support = [record.id, ...orderedWitness];
    if (support.some((id) => knowledge.bases(id).length === 0)) return undefined;
    return ProjectionRelations.withPremiseSupport(
      {
        ...chain,
        witness: {
          kind: 'qualified',
          recordKind: record.kind,
          recordId: record.id,
          orderedWitness,
        },
        qualifierIds: [...chain.qualifierIds, entry.id],
      },
      support,
      knowledge,
    );
  }

  static #citations(
    ids: readonly RecordId<typeof RecordKinds.SourceSpan>[],
    moduleId: string,
    knowledge: RelationshipKnowledge,
  ): readonly RecordId[] {
    const { records, bases } = knowledge;
    const file = (id: string) => {
      const span = records.get(id);
      return span?.kind === RecordKinds.SourceSpan && bases(id).length > 0
        ? CanonicalIdentity.tuple([span.revisionId, span.path, span.fileSha256])
        : undefined;
    };
    const spans = new Map<string, RecordId[]>();
    for (const id of records.get(moduleId)?.evidenceIds ?? []) {
      const path = file(id);
      if (path === undefined) continue;
      const anchors = spans.get(path) ?? [];
      anchors.push(id);
      spans.set(path, anchors);
    }
    const matched = new Set<RecordId>();
    const matchingFiles = new Set<string>();
    for (const id of ids) {
      const path = file(id);
      if (path === undefined || !spans.has(path)) continue;
      matched.add(id);
      matchingFiles.add(path);
    }
    for (const path of matchingFiles) for (const id of spans.get(path) ?? []) matched.add(id);
    return [...matched].sort();
  }
}
