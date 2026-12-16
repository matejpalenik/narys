import Ajv2020 from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv';
import type { Association, RecordId, RecordKind } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { AdmissionFields, AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import admissionMapping from '@narys/semantic-model/admission-mapping.json' with { type: 'json' };
import type { PrimaryNode, RelationContribution, RelationEdge } from '../contract/generated/model';
import scene from '../contract/generated/projection-scene.schema.json' with { type: 'json' };
import registry from '../mapping-registry.json';
import pins from '../contract/scoped/generated/policy-pins.json';
import { ProjectionKeys } from './projection-keys';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionNavigation, ProjectionScopeError } from './projection-navigation';
import { ProjectionPaging, type ProjectionPagingContext } from './projection-paging';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';
import {
  boundaryKinds as roots,
  StructureClosure,
  StructureReadError,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureReadResult,
} from './structural-projection-read';

import type {
  OverviewScope,
  OverviewPage,
  OverviewEntry,
  OverviewQuery,
} from '../contract/overview-model';
export type {
  OverviewScope,
  OverviewPage,
  OverviewEntry,
  OverviewQuery,
} from '../contract/overview-model';

const namePredicate = admissionMapping.fields.find(
  ({ path }) => path === AdmissionFields.DescriptiveName,
)?.predicate;
const overviewPolicy = 'architecture-overview/v1';
type Limitations = Set<OverviewPage['limitations'][number]>;

/** Independent, paged index over one already authorized seal. No synthetic system is created. */
export class ArchitectureOverview {
  static #validateNode: ValidateFunction<PrimaryNode> | undefined;
  private constructor() {}

  public static async read(
    reader: StructureFactsReader,
    query: OverviewQuery,
    control: StructureReadControl,
    paging: ProjectionPagingContext,
  ): Promise<StructureReadResult<OverviewPage>> {
    try {
      control.charge('items', 1);
      const { snapshotId, context, limit = 12 } = query;
      if (reader.snapshot.snapshotId !== snapshotId) throw new StructureReadError('unavailable');
      if (reader.snapshot.schemaVersion !== '0.1.0-draft.4' || !reader.orderedRecords)
        throw new StructureReadError('outside-pilot');
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 24)
        throw new StructureReadError('invalid-selection');
      const policy = ProjectionContextPolicy.resolve(
        context,
        context.kind === 'selected' ? await reader.contexts(context.ids) : [],
      );
      const cursors = new ProjectionPaging(paging);
      const binding = ProjectionKeys.key('scope', [
        overviewPolicy,
        pins.policyDigest,
        snapshotId,
        context,
        query.scope,
        limit,
      ]);
      const after =
        query.cursor === undefined
          ? undefined
          : CanonicalIdentity.decodeRecordId(cursors.verify(query.cursor, binding));
      const revision = reader.snapshot.sourceRevisionId;
      const { scope, ids, candidates, more, facts, withheld, excludedRecords } =
        await this.#collect(reader, control, policy, query.scope, limit, after);
      const knowledge = ProjectionRelations.knowledge(
        new Map(facts.records.map((r) => [r.id, r])),
        facts.provenance.facts,
        facts.provenance.associations,
      );
      const origin = knowledge.records.get(revision);
      if (origin?.kind !== RecordKinds.SourceRevision || !knowledge.bases(revision).length)
        throw new StructureReadError('unavailable');
      const limits: Limitations = new Set();
      if (excludedRecords.size || withheld.size) limits.add('context-excluded');
      const gaps = new Map<string, RecordId[]>();
      for (const row of facts.coverage) {
        if (row.status !== 'complete' || row.gapIds.length) limits.add('partial-coverage');
        gaps.set(row.subjectId, [...(gaps.get(row.subjectId) ?? []), ...row.gapIds]);
      }
      const scopeId = ProjectionKeys.key('scope', [
        overviewPolicy,
        pins.policyDigest,
        snapshotId,
        context,
        scope,
      ]);
      const modelRuns = new Set(
        facts.provenance.runs.filter((run) => run.producer === 'codex').map((run) => run.id),
      );
      const names = new Set(
        facts.provenance.facts
          .filter(
            (f) =>
              f.predicateIri === namePredicate &&
              f.supports.every(
                (s) =>
                  s.basis === 'inferred' || (s.basis !== 'deterministic' && modelRuns.has(s.runId)),
              ),
          )
          .map((f) => f.subjectId),
      );
      const entry = (id: RecordId, support: readonly Association[] = []) =>
        this.#entry(scopeId, knowledge, id, support, names.has(id), gaps.get(id) ?? [], revision);
      const anchor = 'anchorId' in scope ? entry(scope.anchorId) : undefined;
      if ('anchorId' in scope && !anchor) throw new StructureReadError('invalid-selection');
      const members = new Map<string, Association[]>();
      const nested = new Set<string>();
      const proven: Association[] = [];
      const memberKinds = 'anchorId' in scope ? this.#kinds(scope) : [];
      const relationshipSources: Record<string, OverviewEntry['locations']> = {};
      for (const link of facts.associations) {
        const supports = ProjectionRelations.sourceBackedSupports(
          knowledge.supports(link.id),
          (id) => this.#span(knowledge, id, revision) !== undefined,
        );
        if (
          !supports.length ||
          !knowledge.bases(link.sourceId).length ||
          !knowledge.bases(link.targetId).length
        ) {
          limits.add('missing-evidence');
          continue;
        }
        proven.push(link);
        if (ProjectionNavigation.isDirectRelationship(link.kind))
          relationshipSources[link.id] = this.#locations(
            knowledge,
            supports.flatMap((s) => s.evidenceIds),
            revision,
          );
        if (
          scope.kind === 'overview' &&
          link.kind === AssociationKinds.StructuralPart &&
          roots.some((kind) => kind === knowledge.records.get(link.sourceId)?.kind) &&
          entry(link.sourceId)
        )
          nested.add(link.targetId);
        if (
          'anchorId' in scope &&
          link.sourceId === scope.anchorId &&
          memberKinds.includes(link.kind)
        ) {
          const group = members.get(link.targetId) ?? [];
          group.push(link);
          members.set(link.targetId, group);
        }
      }
      const entries: OverviewEntry[] = [];
      const unresolvedReferences: OverviewPage['unresolvedReferences'][number][] = [];
      const paths: RelationContribution[] = [];
      if (scope.kind === 'references') {
        const references = new Set<string>();
        const targets = new Set<RecordId>();
        for (const resolution of knowledge.records.values()) {
          if (
            resolution.kind !== RecordKinds.ModuleReferenceResolution ||
            !ids.includes(resolution.referenceId)
          )
            continue;
          const path = ProjectionRelations.resolvedModule(resolution, knowledge, () => 'internal');
          if (!path || path.sourceId !== scope.anchorId) continue;
          const written = knowledge.records.get(resolution.referenceId);
          if (
            !written ||
            path.qualifierIds.some((id) => {
              const ref = knowledge.records.get(id);
              return !ref || !this.#locations(knowledge, ref.evidenceIds, revision).length;
            })
          ) {
            limits.add('missing-evidence');
            continue;
          }
          relationshipSources[resolution.id] = this.#locations(
            knowledge,
            written.evidenceIds,
            revision,
          );
          references.add(resolution.referenceId);
          paths.push(path);
          targets.add(CanonicalIdentity.decodeRecordId(path.targetId));
        }
        for (const id of ids) {
          const record = knowledge.records.get(id);
          if (references.has(id) || record?.kind !== RecordKinds.WrittenModuleReference) continue;
          const locations = this.#locations(knowledge, record.evidenceIds, revision);
          if (!locations.length || !knowledge.bases(id).length) {
            limits.add('missing-evidence');
            continue;
          }
          limits.add('unresolved-reference');
          unresolvedReferences.push({ id, specifier: record.moduleSpecifier, locations });
        }
        for (const target of [...targets].sort()) {
          const item = entry(target);
          if (item && target !== scope.anchorId) entries.push(item);
          else limits.add('missing-evidence');
        }
      } else {
        for (const record of candidates) {
          if (nested.has(record.id) || excludedRecords.has(record.id)) continue;
          if (
            (scope.kind === 'overview' && !roots.includes(record.kind)) ||
            (scope.kind === 'modules' && record.kind !== RecordKinds.SourceModule)
          )
            throw new StructureReadError('unavailable');
          const support = members.get(record.id);
          if ('anchorId' in scope && (!support || record.id === scope.anchorId)) {
            limits.add('missing-evidence');
            continue;
          }
          const item = entry(record.id, support);
          if (item) entries.push(item);
          else limits.add('missing-evidence');
        }
      }
      const edges = this.#edges(
        scopeId,
        knowledge,
        proven,
        anchor ? [anchor, ...entries] : entries,
        limits,
        paths,
      );
      const last = ids.at(-1);
      const pageId = ProjectionKeys.key('scene', [scopeId, limit, after ?? null]);
      control.charge('items', entries.length + edges.length);
      return {
        kind: 'ready',
        value: {
          snapshotId,
          context,
          scope,
          scopeId,
          pageId,
          repository: origin.repositoryIdentifier,
          revision: origin.revisionIdentifier,
          ...(anchor && { anchor }),
          entries,
          edges,
          relationshipSources,
          unresolvedReferences,
          limitations: [...limits].sort(),
          ...(more && last && { nextCursor: cursors.issue(last, binding) }),
        },
      };
    } catch (error) {
      if (error instanceof StructureReadError || error instanceof ProjectionContextError)
        return { kind: 'failed', reason: error.reason };
      if (error instanceof ProjectionScopeError)
        return { kind: 'failed', reason: 'invalid-selection' };
      throw error;
    }
  }

  /** Read one candidate window. Withheld rows advance the cursor without widening this read. */
  static async #collect(
    reader: StructureFactsReader,
    control: StructureReadControl,
    policy: ProjectionContextPolicy,
    scope: OverviewScope,
    limit: number,
    after?: RecordId,
  ) {
    const window = { limit: limit + 1, ...(after !== undefined && { after }) };
    if (!reader.orderedRecords) throw new StructureReadError('outside-pilot');
    const closure = new StructureClosure(reader, control);
    const revision = reader.snapshot.sourceRevisionId;
    await closure.load([revision]);
    let keys: readonly RecordId[];
    if ('anchorId' in scope) {
      const { anchorId } = scope;
      await closure.load([anchorId]);
      const record = closure.record(anchorId);
      if (
        !this.#destinations(record.kind, anchorId).some(
          (destination) => destination.kind === scope.kind,
        )
      )
        throw new StructureReadError('invalid-selection');
      if (scope.kind === 'references') {
        if (!reader.orderedReferences) throw new StructureReadError('outside-pilot');
        keys = await reader.orderedReferences({ ...window, moduleId: anchorId });
      } else {
        const kinds = this.#kinds(scope);
        keys = await reader.orderedTargets({ ...window, sourceId: anchorId, kinds });
        await closure.relations('out', [anchorId], kinds, keys.slice(0, limit));
      }
    } else {
      keys = await reader.orderedRecords({
        ...window,
        kinds: scope.kind === 'overview' ? roots : [RecordKinds.SourceModule],
      });
      if (scope.kind === 'overview' && keys.length === 0) {
        scope = { kind: 'modules' };
        keys = await reader.orderedRecords({ ...window, kinds: [RecordKinds.SourceModule] });
      }
    }
    if (keys.length > limit + 1 || keys.some((key, i) => key <= (keys[i - 1] ?? after ?? '')))
      throw new StructureReadError('unavailable');
    const ids = keys.slice(0, limit);
    const candidates = await closure.load(ids);
    if (scope.kind === 'references') {
      for (const candidate of candidates)
        if (
          candidate.kind !== RecordKinds.WrittenModuleReference ||
          candidate.moduleId !== scope.anchorId
        )
          throw new StructureReadError('unavailable');
      await closure.modulePaths(candidates);
    }
    if (scope.kind === 'overview') {
      const parents = await closure.relations('in', ids, [AssociationKinds.StructuralPart]);
      await closure.load(parents.map((parent) => parent.sourceId));
    }
    await closure.relations('out', ids, [AssociationKinds.DependsOn], ids);

    const coverage = await reader.coverage([
      ...new Set([
        revision,
        ...ids,
        ...('anchorId' in scope ? [scope.anchorId] : []),
        ...(scope.kind === 'references'
          ? [...closure.records.values()]
              .filter((r) => r.kind === RecordKinds.SourceModule)
              .map((r) => r.id)
          : []),
      ]),
    ]);
    await closure.load(coverage.flatMap((c) => c.gapIds));
    const evidence = [...closure.records.values()].flatMap((r) => r.evidenceIds);
    const links = [...closure.associations.values()];
    await closure.load([...evidence, ...(await closure.associationSource(links))]);
    const provenance = await reader.provenance({
      subjectIds: [...closure.records.keys()].sort(),
      associationIds: [...closure.associations.keys()].sort(),
    });
    control.charge('items', provenance.facts.length + provenance.associations.length);
    return {
      scope,
      ids,
      candidates,
      more: keys.length > limit,
      ...policy.knowledge({
        ...closure.navigationInput(),
        coverage,
        provenance,
      }),
    };
  }

  static #destinations(kind: RecordKind, anchorId: RecordId): OverviewScope[] {
    const actions: OverviewScope[] = [];
    const structural =
      registry.recordKinds[kind].projectionKind === 'StructuralComponent' ||
      registry.recordKinds[kind].projectionKind === 'Resource';
    if (kind === RecordKinds.Operation) actions.push({ kind: 'implementations', anchorId });
    if (kind === RecordKinds.SourceModule) actions.push({ kind: 'references', anchorId });
    if (structural) {
      if (kind !== RecordKinds.SourceModule) actions.push({ kind: 'capabilities', anchorId });
      actions.push({ kind: 'structure', anchorId });
      if (kind === RecordKinds.Component) actions.push({ kind: 'participants', anchorId });
      if (kind !== RecordKinds.SourceModule) actions.push({ kind: 'dependencies', anchorId });
    }
    return actions;
  }

  static #kinds(
    scope: Extract<OverviewScope, { anchorId: RecordId }>,
  ): readonly Association['kind'][] {
    if (scope.kind === 'references') return [];
    if (scope.kind === 'dependencies') return [AssociationKinds.DependsOn];
    return scope.kind === 'participants'
      ? [AssociationKinds.ComponentParticipation]
      : ProjectionNavigation.membershipKinds(
          scope.kind,
          scope.kind === 'structure' ? 'implementation' : 'architecture',
        );
  }

  static #span(knowledge: RelationshipKnowledge, id: RecordId, revision: RecordId) {
    const span = knowledge.records.get(id);
    return span?.kind === RecordKinds.SourceSpan &&
      span.revisionId === revision &&
      knowledge.bases(id).length
      ? span
      : undefined;
  }

  static #locations(
    knowledge: RelationshipKnowledge,
    evidenceIds: readonly RecordId[],
    revision: RecordId,
  ) {
    return [...new Set(evidenceIds)].sort().flatMap((evidence) => {
      const span = this.#span(knowledge, evidence, revision);
      if (!span) return [];
      return [{ id: span.id, path: span.path, startLine: span.startLine, endLine: span.endLine }];
    });
  }

  static #entry(
    scopeId: string,
    knowledge: RelationshipKnowledge,
    id: RecordId,
    links: readonly Association[],
    interpreted: boolean,
    gapIds: readonly RecordId[],
    revision: RecordId,
  ): OverviewEntry | undefined {
    const record = knowledge.records.get(id);
    if (!record || !knowledge.bases(id).length) return;
    const { projectionKind, variant, disposition } = registry.recordKinds[record.kind];
    if (!projectionKind || disposition !== 'component') return;
    const locations = this.#locations(knowledge, record.evidenceIds, revision);
    if (!locations.length) return;
    const represented = { kind: 'inline', ids: [id] };
    const node = {
      id: ProjectionKeys.placement(scopeId, id, []),
      identity: 'primary',
      primaryId: id,
      recordKind: record.kind,
      kind: projectionKind,
      variant,
      ...ProjectionNavigation.label(record),
      mode: 'leaf',
      represented,
      endpointMembers: represented,
      membershipSupportIds: links
        .filter(
          (l) =>
            l.kind !== AssociationKinds.ComponentParticipation &&
            l.kind !== AssociationKinds.DependsOn,
        )
        .map((l) => l.id)
        .sort(),
      contributingRecordIds: [],
      facets: [],
      roles: [],
      supportBases: knowledge.bases(id),
      navigation: [],
      disclosures: [],
    };
    const check = (this.#validateNode ??= new Ajv2020({ strict: true, ownProperties: true })
      .addSchema(scene)
      .compile<PrimaryNode>({ $ref: scene.$id + '#/$defs/PrimaryNode' }));
    if (!check(node)) throw new StructureReadError('unavailable');
    return {
      node,
      recordId: id,
      locations,
      interpreted,
      destinations: this.#destinations(record.kind, id),
      gapReasons: [
        ...new Set(
          gapIds.flatMap((gapId) => {
            const gap = knowledge.records.get(gapId);
            return gap?.kind === RecordKinds.AnalysisGap &&
              gap.subjectId === id &&
              knowledge.bases(gapId).length
              ? [gap.reason]
              : [];
          }),
        ),
      ].sort(),
      referenceSupportIds: links
        .filter(
          (l) =>
            l.kind === AssociationKinds.ComponentParticipation ||
            l.kind === AssociationKinds.DependsOn,
        )
        .map((l) => l.id)
        .sort(),
      gapIds: [...new Set(gapIds)].sort(),
    };
  }

  static #edges(
    scopeId: string,
    knowledge: RelationshipKnowledge,
    links: readonly Association[],
    visible: readonly OverviewEntry[],
    limitations: Limitations,
    paths: readonly RelationContribution[],
  ): RelationEdge[] {
    const nodes = new Map<string, string>(visible.map((e) => [e.recordId, e.node.id]));
    const groups = new Map<
      string,
      Omit<RelationEdge, 'id' | 'derivation' | 'contributions'> & {
        contributions: RelationContribution[];
      }
    >();
    const add = (family: RelationEdge['family'], contribution: RelationContribution) => {
      const sourceNodeId = nodes.get(contribution.sourceId);
      const targetNodeId = nodes.get(contribution.targetId);
      if (!sourceNodeId) return;
      if (!targetNodeId || sourceNodeId === targetNodeId) {
        limitations.add('off-page');
        return;
      }
      const key = JSON.stringify([
        family,
        sourceNodeId,
        targetNodeId,
        contribution.contextIds,
        contribution.qualifierIds,
      ]);
      const group = groups.get(key) ?? {
        kind: 'relation',
        family,
        sourceNodeId,
        targetNodeId,
        contributions: [],
      };
      group.contributions.push(contribution);
      groups.set(key, group);
    };
    for (const link of links) {
      if (!ProjectionNavigation.isDirectRelationship(link.kind)) continue;
      const family = registry.associations[link.kind].family;
      if (family !== 'dependency' && family !== 'implementation' && family !== 'capability')
        throw new StructureReadError('unavailable');
      add(
        family,
        ProjectionRelations.withPremiseSupport(
          {
            sourceId: link.sourceId,
            targetId: link.targetId,
            scopeRelation: 'internal',
            modality: 'static-relation',
            witness: { kind: 'association', associationKind: link.kind, associationId: link.id },
            supportBases: [],
            contextIds: [],
            qualifierIds: [],
          },
          [link.sourceId, link.targetId, link.id],
          knowledge,
        ),
      );
    }

    for (const path of paths) add('module-reference', path);

    return [...groups.values()]
      .map((group) => {
        group.contributions.sort((a, b) => {
          const x = CanonicalIdentity.serialize(a.witness);
          const y = CanonicalIdentity.serialize(b.witness);
          return x < y ? -1 : Number(x > y);
        });
        const edge = {
          ...group,
          derivation:
            group.contributions.length > 1
              ? ('aggregated' as const)
              : group.family === 'module-reference'
                ? ('derived' as const)
                : ('direct' as const),
        };
        return { ...edge, id: ProjectionKeys.relation(scopeId, edge) };
      })
      .sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));
  }
}
