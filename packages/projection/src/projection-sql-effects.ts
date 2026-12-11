import type { Association, RecordId, SirRecord } from '@narys/semantic-model';
import type { RelationContribution } from '../contract/generated/model';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';

const statementActions = new Set(['read', 'insert', 'update', 'delete']);
const relationKinds = new Set<SirRecord['kind']>([
  'sql_database.Table',
  'sql_database.View',
  'sql_database.NamedRelation',
]);

/** Applies the supported SQL statement rule to one admitted definition and target binding. */
export class ProjectionSqlEffects {
  /** Loads only the references in a statement effect or its written target. */
  public static links(this: void, record: SirRecord): readonly RecordId[] {
    if (record.kind === 'sql_database.StatementEffect') {
      return [
        ...(record.extensions?.['sql_database.actionTargetReference'] ?? []),
        ...(record.extensions?.['sql_database.guardCondition'] ?? []),
        ...(record.extensions?.['sql_database.withinDeclaredTransactionScope'] ?? []),
      ];
    }
    return record.kind === 'sql_database.TargetReference'
      ? (record.extensions?.['sql_database.resolvesTo'] ?? [])
      : [];
  }

  /** Establishes a potential data effect without claiming statement execution. */
  public static derive(
    definition: Association,
    knowledge: RelationshipKnowledge,
    direction: (source: string, target: string) => RelationContribution['scopeRelation'],
  ): { readonly action: string; readonly contribution: RelationContribution } | undefined {
    const { records } = knowledge;
    if (definition.kind !== 'sql_database.SpecifiesStatementEffect') return undefined;
    const statement = records.get(definition.sourceId);
    const effect = records.get(definition.targetId);
    if (
      statement?.kind !== 'sql_database.SqlStatementDefinition' ||
      effect?.kind !== 'sql_database.StatementEffect'
    )
      return undefined;
    const actions = effect.extensions?.['sql_database.actionKind'] ?? [];
    const references = effect.extensions?.['sql_database.actionTargetReference'] ?? [];
    const [action] = actions;
    const [refId] = references;
    if (
      actions.length !== 1 ||
      action === undefined ||
      !statementActions.has(action) ||
      references.length !== 1 ||
      refId === undefined
    )
      return undefined;
    const reference = records.get(refId);
    if (reference?.kind !== 'sql_database.TargetReference') return undefined;
    const written = reference.extensions?.['sql_database.writtenTargetExpression'] ?? [];
    const targets = reference.extensions?.['sql_database.resolvesTo'] ?? [];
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
    const guards = effect.extensions?.['sql_database.guardCondition'] ?? [];
    const transactions = effect.extensions?.['sql_database.withinDeclaredTransactionScope'] ?? [];
    if (
      guards.some((id) => {
        const kind = records.get(id)?.kind;
        return kind !== 'GuardCondition' && kind !== 'sql_database.GuardCondition';
      }) ||
      transactions.some((id) => records.get(id)?.kind !== 'sql_database.TransactionScope')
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
            recordKind: 'sql_database.StatementEffect',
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
