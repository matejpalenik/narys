import type { Association, RecordId, SirRecord } from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';
import { ProjectionSqlEffects } from './projection-sql-effects';
import { ProjectionBackendPaths } from './projection-backend-paths';

const writeActions = new Set(['insert', 'update', 'delete']);
const writePremises = new Set<Association['kind']>([
  AssociationKinds.Backend.HasDataAccessHandoff,
  AssociationKinds.SqlDatabase.SpecifiesStatementEffect,
  AssociationKinds.SqlDatabase.ContainsSchemaNamespace,
  AssociationKinds.SqlDatabase.ContainsSchemaObject,
  AssociationKinds.SqlDatabase.DefinesSchemaObject,
]);

type Claim = Extract<SirRecord, { kind: typeof RecordKinds.BackendSqlBridge.WriteClaim }>;
type Direction = (source: string, target: string) => RelationContribution['scopeRelation'];

/** Supplies an applicable write or the canonical claim whose targets remain unresolved. */
interface BackendWrite {
  readonly applicationId: string;
  readonly claimId: string;
  readonly subjects?: readonly RecordId[];
  readonly effect?: {
    readonly action: string;
    readonly databaseId: string;
    readonly contribution: RelationContribution;
  };
}

type ScopedBackendWrite = {
  readonly claimId: string;
  readonly sourceOwner: string;
} & (
  | {
      readonly subjects: readonly RecordId[] | undefined;
      readonly contribution?: never;
      readonly targetOwner?: never;
      readonly action?: never;
    }
  | {
      readonly targetOwner: string;
      readonly action: string;
      readonly contribution: RelationContribution;
      readonly subjects?: never;
    }
);

/** Derives potential writes from selected operation paths and checked SQL targets. */
export class ProjectionBackendWrites {
  readonly #incoming: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #outgoing: Map<string, Association[]> = new Map<string, Association[]>();
  readonly #claims: Map<string, Claim[]> = new Map<string, Claim[]>();
  readonly #paths: ProjectionBackendPaths | undefined;
  readonly #knowledge: RelationshipKnowledge;

  public constructor(
    knowledge: RelationshipKnowledge,
    associations: readonly Association[],
    excludedDeclarations?: ReadonlySet<string>,
  ) {
    this.#knowledge = knowledge;

    for (const claim of knowledge.records.values()) {
      if (claim.kind !== RecordKinds.BackendSqlBridge.WriteClaim) continue;
      const handoffs = claim.extensions?.[ExtensionFields.BackendSqlBridge.BackendHandoff] ?? [];
      const [handoff] = handoffs;
      if (handoffs.length === 1 && handoff !== undefined) this.#add(this.#claims, handoff, claim);
    }
    if (this.#claims.size === 0) return;
    this.#paths = new ProjectionBackendPaths(knowledge, associations, excludedDeclarations);
    for (const link of associations) {
      if (!writePremises.has(link.kind)) continue;
      this.#add(this.#incoming, link.targetId, link);
      this.#add(this.#outgoing, link.sourceId, link);
    }
  }

  /** Returns the exact SQL effects referenced by a bridge claim. */
  public static effectIds(this: void, record: SirRecord): readonly RecordId[] {
    return record.kind === RecordKinds.BackendSqlBridge.WriteClaim
      ? (record.extensions?.[ExtensionFields.BackendSqlBridge.SqlWriteEffect] ?? [])
      : [];
  }

  /** Returns the source spans used as qualified write premises and inspector citations. */
  public static evidenceIds(
    this: void,
    claim: Claim,
    includeTable = true,
  ): readonly RecordId<typeof RecordKinds.SourceSpan>[] {
    const ext = claim.extensions;
    return [
      ...(ext?.[ExtensionFields.BackendSqlBridge.WritePathEvidence] ?? []).toSorted(),
      ...(ext?.[ExtensionFields.BackendSqlBridge.SqlEffectEvidence] ?? []).toSorted(),
      ...(includeTable
        ? (ext?.[ExtensionFields.BackendSqlBridge.TableBindingEvidence] ?? []).toSorted()
        : []),
    ];
  }

  /** Places canonical writes on their visible operations, tables, or witnessed owners. */
  public *forScope(
    members: ReadonlySet<string>,
    direction: Direction,
  ): Generator<ScopedBackendWrite> {
    for (const operationId of this.#paths?.operations() ?? []) {
      for (const write of this.#forOperation(operationId)) {
        const sourceOwner =
          members.has(write.applicationId) && !members.has(operationId)
            ? write.applicationId
            : operationId;
        const { effect } = write;
        if (effect === undefined) {
          if (members.has(sourceOwner))
            yield { claimId: write.claimId, sourceOwner, subjects: write.subjects };
          continue;
        }
        const { targetId } = effect.contribution;
        const targetOwner =
          members.has(effect.databaseId) && !members.has(targetId) ? effect.databaseId : targetId;
        if (!members.has(sourceOwner) && !members.has(targetOwner)) continue;
        yield {
          claimId: write.claimId,
          sourceOwner,
          targetOwner,
          action: effect.action,
          contribution: {
            ...effect.contribution,
            scopeRelation: direction(sourceOwner, targetOwner),
          },
        };
      }
    }
  }

  *#forOperation(operationId: string): Iterable<BackendWrite> {
    if (this.#paths === undefined) return;
    const writes = new Map<string, BackendWrite>();
    const handoffs = (id: string) =>
      this.#links(this.#outgoing, id, AssociationKinds.Backend.HasDataAccessHandoff);
    const traced = this.#paths.steps(operationId, (step) =>
      handoffs(step.id).some((link) => this.#claims.has(link.targetId)),
    );
    for (const { step, applicationId, premises, qualifiers, implementation } of traced) {
      for (const handoff of handoffs(step.id)) {
        for (const claim of this.#claims.get(handoff.targetId) ?? []) {
          const result =
            implementation === undefined
              ? undefined
              : this.#effect(operationId, handoff, implementation, claim, premises, qualifiers);
          writes.set(claim.id, {
            applicationId,
            claimId: claim.id,
            ...(writes.has(claim.id) ? {} : result),
          });
        }
      }
    }
    yield* writes.values();
  }

  #effect(
    sourceId: string,
    handoffLink: Association,
    bindingId: string,
    claim: Claim,
    path: readonly string[],
    conditions: readonly string[],
  ): Pick<BackendWrite, 'effect' | 'subjects'> | undefined {
    const { records } = this.#knowledge;
    const handoff = records.get(handoffLink.targetId);
    if (handoff?.kind !== RecordKinds.Backend.DataAccessHandoff) return undefined;
    const binding = handoff.extensions?.[ExtensionFields.Backend.HandoffUsesBinding] ?? [];
    const effects = ProjectionBackendWrites.effectIds(claim);
    const [effectId] = effects;
    const ext = claim.extensions;
    const tableEvidence = ext?.[ExtensionFields.BackendSqlBridge.TableBindingEvidence] ?? [];
    if (
      binding.length !== 1 ||
      binding[0] !== bindingId ||
      effects.length !== 1 ||
      effectId === undefined ||
      !ext?.[ExtensionFields.BackendSqlBridge.WritePathEvidence]?.length ||
      !ext[ExtensionFields.BackendSqlBridge.SqlEffectEvidence]?.length
    )
      return undefined;
    const definitions = this.#links(
      this.#incoming,
      effectId,
      AssociationKinds.SqlDatabase.SpecifiesStatementEffect,
    );
    const [definition] = definitions;
    if (definitions.length !== 1 || definition === undefined) return undefined;
    const written = this.#writtenTarget(effectId, definition.sourceId);
    if (written === undefined) return undefined;
    const evidence = ProjectionBackendWrites.evidenceIds(claim, false);
    const [first] = evidence;
    const span = first === undefined ? undefined : records.get(first);
    if (span?.kind !== RecordKinds.SourceSpan) return undefined;
    const revision = span.revisionId;
    const sameRevision = (id: string) => {
      const cited = records.get(id);
      return cited?.kind === RecordKinds.SourceSpan && cited.revisionId === revision;
    };
    const anchors = handoff.evidenceIds.filter(sameRevision).sort();
    if (anchors.length === 0 || !evidence.every(sameRevision)) return undefined;
    const prerequisites = [
      claim.id,
      ...path,
      handoffLink.id,
      handoff.id,
      ...anchors,
      definition.id,
      definition.sourceId,
      effectId,
      written,
      ...evidence,
    ];
    if (prerequisites.some((id) => this.#knowledge.bases(id).length === 0)) return undefined;
    const retained = { subjects: [claim.id, effectId, written] };
    const sql = ProjectionSqlEffects.derive(definition, this.#knowledge, () => 'outgoing');
    if (sql === undefined || !tableEvidence.every(sameRevision)) return retained;
    const { targetId, qualifierIds, witness } = sql.contribution;
    const scope = this.#table(targetId, tableEvidence);
    if (witness.kind !== 'qualified' || scope === undefined) return retained;
    const orderedWitness = [
      ...new Set([
        ...path,
        handoffLink.id,
        handoff.id,
        ...anchors,
        effectId,
        ...witness.orderedWitness,
        ...scope.premises,
        ...evidence,
        ...tableEvidence.toSorted(),
      ]),
    ];
    const support = [claim.id, ...orderedWitness];
    if (support.some((id) => this.#knowledge.bases(id).length === 0)) return retained;
    return {
      effect: {
        action: sql.action,
        databaseId: scope.databaseId,
        contribution: ProjectionRelations.withPremiseSupport(
          {
            sourceId,
            targetId,
            scopeRelation: 'outgoing',
            modality: 'potential-effect',
            witness: {
              kind: 'qualified',
              recordKind: claim.kind,
              recordId: claim.id,
              orderedWitness,
            },
            supportBases: [],
            contextIds: [],
            qualifierIds: [...new Set([...conditions, ...qualifierIds])].sort(),
          },
          support,
          this.#knowledge,
        ),
      },
    };
  }

  #writtenTarget(
    effectId: string,
    definitionId: string,
  ): RecordId<typeof RecordKinds.SqlDatabase.TargetReference> | undefined {
    const { records } = this.#knowledge;
    if (records.get(definitionId)?.kind !== RecordKinds.SqlDatabase.SqlStatementDefinition)
      return undefined;
    const effect = records.get(effectId);
    if (effect?.kind !== RecordKinds.SqlDatabase.StatementEffect) return undefined;
    const actions = effect.extensions?.[ExtensionFields.SqlDatabase.ActionKind] ?? [];
    const targets = effect.extensions?.[ExtensionFields.SqlDatabase.ActionTargetReference] ?? [];
    const [action] = actions;
    const [id] = targets;
    if (
      actions.length !== 1 ||
      action === undefined ||
      !writeActions.has(action) ||
      targets.length !== 1 ||
      id === undefined
    )
      return undefined;
    const target = records.get(id);
    const name =
      target?.kind === RecordKinds.SqlDatabase.TargetReference
        ? (target.extensions?.[ExtensionFields.SqlDatabase.WrittenTargetExpression] ?? [])
        : [];
    return name.length === 1 && name[0]?.trim() ? id : undefined;
  }

  #table(
    target: string,
    evidence: readonly string[],
  ):
    | {
        readonly databaseId: RecordId<typeof RecordKinds.DataResource>;
        readonly premises: readonly (Association['id'] | RecordId)[];
      }
    | undefined {
    const { records } = this.#knowledge;
    if (records.get(target)?.kind !== RecordKinds.SqlDatabase.Table) return undefined;
    const cited = new Set(evidence);
    const allocations = this.#links(
      this.#incoming,
      target,
      AssociationKinds.SqlDatabase.ContainsSchemaObject,
    ).flatMap((placement) => {
      const namespace = records.get(placement.sourceId);
      if (namespace?.kind !== RecordKinds.SqlDatabase.SchemaNamespace) return [];
      return this.#links(
        this.#incoming,
        namespace.id,
        AssociationKinds.SqlDatabase.ContainsSchemaNamespace,
      ).flatMap((ownership) => {
        const database = records.get(ownership.sourceId);
        return database?.kind === RecordKinds.DataResource &&
          database.evidenceIds.some((id) => cited.has(id))
          ? [
              {
                databaseId: database.id,
                premises: [placement.id, namespace.id, ownership.id, database.id],
              },
            ]
          : [];
      });
    });
    const schema = this.#links(
      this.#incoming,
      target,
      AssociationKinds.SqlDatabase.DefinesSchemaObject,
    )
      .flatMap((definition) => {
        const record = records.get(definition.sourceId);
        return record?.kind === RecordKinds.SqlDatabase.SchemaDefinition &&
          record.evidenceIds.some((id) => cited.has(id))
          ? [definition.id, record.id]
          : [];
      })
      .sort();
    const [allocation] = allocations;
    return allocations.length === 1 && allocation !== undefined && schema.length > 0
      ? { databaseId: allocation.databaseId, premises: [...allocation.premises, ...schema] }
      : undefined;
  }

  #links(
    index: ReadonlyMap<string, Association[]>,
    id: string,
    kind: Association['kind'],
  ): Association[] {
    return (index.get(id) ?? []).filter((link) => link.kind === kind);
  }

  #add<Value>(index: Map<string, Value[]>, id: string, value: Value): void {
    const values = index.get(id) ?? [];
    values.push(value);
    index.set(id, values);
  }
}
