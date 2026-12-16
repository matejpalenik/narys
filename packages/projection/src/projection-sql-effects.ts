import type { Association, RecordId, SirRecord } from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import {
  AssociationKinds,
  ExtensionFields,
  FacetKinds,
  RecordKinds,
} from '@narys/semantic-model/vocabulary';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

export type StatementAction = 'read' | 'insert' | 'update' | 'delete';
function supported(action: string): action is StatementAction {
  return action === 'read' || action === 'insert' || action === 'update' || action === 'delete';
}
const relationKinds = new Set<SirRecord['kind']>([
  RecordKinds.SqlDatabase.Table,
  RecordKinds.SqlDatabase.View,
  RecordKinds.SqlDatabase.NamedRelation,
]);

/** Applies the supported SQL statement rule to one admitted definition and target binding. */
export class ProjectionSqlEffects {
  /** Loads only the references in a statement effect or its written target. */
  public static links(this: void, record: SirRecord): readonly RecordId[] {
    if (record.kind === RecordKinds.SqlDatabase.StatementEffect) {
      return [
        ...(record.extensions?.[ExtensionFields.SqlDatabase.ActionTargetReference] ?? []),
        ...(record.extensions?.[ExtensionFields.SqlDatabase.GuardCondition] ?? []),
        ...(record.extensions?.[ExtensionFields.SqlDatabase.WithinDeclaredTransactionScope] ?? []),
      ];
    }
    return record.kind === RecordKinds.SqlDatabase.TargetReference
      ? (record.extensions?.[ExtensionFields.SqlDatabase.ResolvesTo] ?? [])
      : [];
  }

  /** Establishes a potential data effect without claiming statement execution. */
  public static derive(
    definition: Association,
    knowledge: RelationshipKnowledge,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): { readonly action: StatementAction; readonly contribution: RelationContribution } | undefined {
    const { records } = knowledge;
    if (definition.kind !== AssociationKinds.SqlDatabase.SpecifiesStatementEffect) return undefined;
    const statement = records.get(definition.sourceId);
    const effect = records.get(definition.targetId);
    if (
      statement?.kind !== RecordKinds.SqlDatabase.SqlStatementDefinition ||
      effect?.kind !== RecordKinds.SqlDatabase.StatementEffect
    )
      return undefined;
    const actions = effect.extensions?.[ExtensionFields.SqlDatabase.ActionKind] ?? [];
    const references = effect.extensions?.[ExtensionFields.SqlDatabase.ActionTargetReference] ?? [];
    const [action] = actions;
    const [refId] = references;
    if (
      actions.length !== 1 ||
      action === undefined ||
      !supported(action) ||
      references.length !== 1 ||
      refId === undefined
    )
      return undefined;
    const reference = records.get(refId);
    if (reference?.kind !== RecordKinds.SqlDatabase.TargetReference) return undefined;
    const written =
      reference.extensions?.[ExtensionFields.SqlDatabase.WrittenTargetExpression] ?? [];
    const targets = reference.extensions?.[ExtensionFields.SqlDatabase.ResolvesTo] ?? [];
    const [targetId] = targets;
    const target = targetId === undefined ? undefined : records.get(targetId);
    if (
      written.length !== 1 ||
      !written[0]?.trim() ||
      targets.length !== 1 ||
      target === undefined ||
      !relationKinds.has(target.kind)
    )
      return undefined;
    const guards = effect.extensions?.[ExtensionFields.SqlDatabase.GuardCondition] ?? [];
    const transactions =
      effect.extensions?.[ExtensionFields.SqlDatabase.WithinDeclaredTransactionScope] ?? [];
    if (
      guards.some((id) => {
        const kind = records.get(id)?.kind;
        return (
          kind !== RecordKinds.GuardCondition && kind !== FacetKinds.SqlDatabase.GuardCondition
        );
      }) ||
      transactions.some((id) => records.get(id)?.kind !== RecordKinds.SqlDatabase.TransactionScope)
    )
      return undefined;
    const qualifierIds = [...new Set([...guards, ...transactions])].sort();
    const orderedWitness = [definition.id, statement.id, reference.id, target.id, ...qualifierIds];
    const support = [effect.id, ...orderedWitness];
    if (support.some((id) => knowledge.bases(id).length === 0)) return undefined;
    return {
      action,
      contribution: ProjectionRelations.withPremiseSupport(
        {
          sourceId: statement.id,
          targetId: target.id,
          scopeRelation: direction(statement.id, target.id),
          modality: 'potential-effect',
          witness: {
            kind: 'qualified',
            recordKind: RecordKinds.SqlDatabase.StatementEffect,
            recordId: effect.id,
            orderedWitness,
          },
          supportBases: [],
          contextIds: [],
          qualifierIds,
        },
        support,
        knowledge,
      ),
    };
  }
}
