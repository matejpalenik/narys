import type { Context, RecordId, SnapshotId } from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import type { ContextSelection, RelationContribution } from '../contract/generated/model';
import pins from '../contract/scoped/generated/policy-pins.json';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionKeys } from './projection-keys';
import { ProjectionRelations } from './projection-relations';
import { ProjectionSqlEffects, type StatementAction } from './projection-sql-effects';
import {
  StructureClosure,
  StructureReadError,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureFactSet,
  type StructureReadResult,
} from './structural-projection-read';

export interface SqlAccessQuery {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly targetId: RecordId;
}

interface StatementAccess {
  readonly statementId: RecordId<'sql_database.SqlStatementDefinition'>;
  readonly evidenceIds: readonly RecordId<'SourceSpan'>[];
  readonly action: StatementAction;
  readonly contribution: RelationContribution;
}

/** One SQL relation, with independently supported statement effects. No path or execution is implied. */
export interface SqlAccessResult extends SqlAccessQuery {
  readonly scopeId: string;
  readonly name: string;
  readonly reads: readonly StatementAccess[];
  readonly writes: readonly StatementAccess[];
  readonly gapIds: readonly string[];
}

const sql = RecordKinds.SqlDatabase;
function isRelation(kind: string) {
  return kind === sql.Table || kind === sql.View || kind === sql.NamedRelation;
}

/** Reverse of the SQL effect rule used by the forward data perspective. */
export class SqlAccess {
  private constructor() {}

  public static project(snapshot: ReadableSirSnapshot, query: SqlAccessQuery): SqlAccessResult {
    if (snapshot.snapshotId !== query.snapshotId) throw new StructureReadError('unavailable');
    if (snapshot.schemaVersion !== '0.1.0-draft.4') throw new StructureReadError('outside-pilot');
    return this.#derive(query, snapshot, snapshot.contexts);
  }

  /** Uses the existing indexed SQL references, including effects without backend write claims. */
  public static async read(
    reader: StructureFactsReader,
    query: SqlAccessQuery,
    control: StructureReadControl,
  ): Promise<StructureReadResult<SqlAccessResult>> {
    try {
      control.charge('items', 1);
      const { context, targetId, snapshotId } = query;
      if (reader.snapshot.snapshotId !== snapshotId)
        return { kind: 'failed', reason: 'unavailable' };
      if (reader.snapshot.schemaVersion !== '0.1.0-draft.4')
        return { kind: 'failed', reason: 'outside-pilot' };
      const contexts = context.kind === 'selected' ? await reader.contexts(context.ids) : [];
      ProjectionContextPolicy.resolve(context, contexts);
      const [target] = await reader.records([targetId]);
      if (target?.id !== targetId || !isRelation(target.kind))
        return { kind: 'failed', reason: 'invalid-selection' };
      const scope = new StructureClosure(reader, control);
      scope.add([target]);
      const references = await reader.sqlWriteRecords('target-references-by-table', [targetId]);
      scope.add(references);
      const effects = await reader.sqlWriteRecords(
        'effects-by-target-reference',
        references.map((row) => row.id),
      );
      scope.add(effects);
      await scope.load(effects.flatMap(ProjectionSqlEffects.links));
      const definitions = await scope.relations(
        'in',
        effects.map((row) => row.id),
        [AssociationKinds.SqlDatabase.SpecifiesStatementEffect],
      );
      const owners = await scope.relations('in', [targetId], [AssociationKinds.StructuralPart]);
      await scope.load([...definitions, ...owners].map((link) => link.sourceId));
      const coverage = await reader.coverage([targetId, ...owners.map((link) => link.sourceId)]);
      await scope.load(
        coverage.filter((c) => c.analysis === 'sql_database').flatMap((c) => c.gapIds),
      );
      const provenance = await reader.provenance({
        subjectIds: [...scope.records.keys()].sort(),
        associationIds: [...scope.associations.keys()].sort(),
      });
      control.charge('items', provenance.facts.length + provenance.associations.length);
      const value = this.#derive(
        query,
        { ...scope.navigationInput(), coverage, provenance },
        contexts,
      );
      control.charge('items', value.reads.length + value.writes.length);
      return { kind: 'ready', value };
    } catch (error) {
      if (error instanceof StructureReadError || error instanceof ProjectionContextError)
        return { kind: 'failed', reason: error.reason };
      throw error;
    }
  }

  static #derive(
    query: SqlAccessQuery,
    input: StructureFactSet,
    contexts: readonly Context[],
  ): SqlAccessResult {
    const { snapshotId, targetId, context } = query;
    const { facts } = ProjectionContextPolicy.resolve(context, contexts).knowledge(input);
    const knowledge = ProjectionRelations.knowledge(
      new Map(facts.records.map((record) => [record.id, record])),
      facts.provenance.facts,
      facts.provenance.associations,
    );
    const { records, bases } = knowledge;
    const target = records.get(targetId);
    if (!target || !isRelation(target.kind) || !bases(targetId).length)
      throw new StructureReadError('invalid-selection');
    const subjects = new Set<string>([targetId]);
    const sites: StatementAccess[] = [];
    for (const link of facts.associations) {
      if (
        link.kind === AssociationKinds.StructuralPart &&
        link.targetId === targetId &&
        bases(link.id).length &&
        bases(link.sourceId).length
      )
        subjects.add(link.sourceId);
      if (link.kind !== AssociationKinds.SqlDatabase.SpecifiesStatementEffect) continue;
      const statement = records.get(link.sourceId);
      if (statement?.kind !== sql.SqlStatementDefinition || !statement.evidenceIds.length) continue;
      const effect = ProjectionSqlEffects.derive(link, knowledge, () => 'incoming');
      if (effect?.contribution.targetId !== targetId) continue;
      sites.push({
        statementId: statement.id,
        evidenceIds: statement.evidenceIds.toSorted(),
        ...effect,
      });
    }
    sites.sort(
      (a, b) =>
        a.statementId.localeCompare(b.statementId) ||
        a.action.localeCompare(b.action) ||
        JSON.stringify(a.contribution.witness).localeCompare(
          JSON.stringify(b.contribution.witness),
        ),
    );
    const gaps = facts.coverage.flatMap((c) =>
      c.analysis === 'sql_database' && subjects.has(c.subjectId) ? c.gapIds : [],
    );
    return {
      ...query,
      scopeId: ProjectionKeys.key('scope', [
        'sql-access/1',
        pins.policyDigest,
        snapshotId,
        context,
        targetId,
      ]),
      name: target.descriptiveName ?? target.kind,
      reads: sites.filter((s) => s.action === 'read'),
      writes: sites.filter((s) => s.action !== 'read'),
      gapIds: [...new Set(gaps.filter((id) => bases(id).length))].sort(),
    };
  }
}
