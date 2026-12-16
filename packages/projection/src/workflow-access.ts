import type {
  Association,
  Context,
  RecordId,
  SnapshotId,
  Record_CallSite,
} from '@narys/semantic-model';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { AssociationKinds } from '@narys/semantic-model/vocabulary';
import type { ContextSelection, RelationContribution } from '../contract/generated/model';
import pins from '../contract/scoped/generated/policy-pins.json';
import { ProjectionContextError, ProjectionContextPolicy } from './projection-context';
import { ProjectionKeys } from './projection-keys';
import { ProjectionRelations, type RelationshipKnowledge } from './projection-relations';
import { ProjectionSqlEffects, type StatementAction } from './projection-sql-effects';
import { WorkflowControl, type WorkflowGuard } from './workflow-control';
import {
  StructureClosure,
  StructureReadError,
  type StructureFactsReader,
  type StructureReadControl,
  type StructureFactSet,
  type StructureReadResult,
} from './structural-projection-read';

type Owner = RecordId<'Callable'>;
export interface WorkflowAccessQuery {
  readonly snapshotId: SnapshotId;
  readonly context: ContextSelection;
  readonly targetId: RecordId;
}

interface WorkflowCall {
  readonly callerId: Owner;
  readonly callerName: string;
  readonly callId: RecordId<'CallSite'>;
  readonly evidenceIds: readonly RecordId<'SourceSpan'>[];
  readonly guards: readonly WorkflowGuard[];
  readonly transitionIds: readonly RecordId<'ControlFlowTransition'>[];
  readonly qualifierIds: readonly string[];
  readonly binding?: RelationContribution;
}

interface Access {
  readonly steps: readonly WorkflowCall[];
  readonly invocationId: string;
  readonly statementId: RecordId<'sql_database.SqlStatementDefinition'>;
  readonly tableName: string;
  readonly tableId: RecordId;
  readonly action: StatementAction;
  readonly contribution: RelationContribution;
}

/** One workflow entry. Steps end at the issuing call, independently of the SQL definition. */
export interface WorkflowAccessResult extends WorkflowAccessQuery {
  readonly scopeId: string;
  readonly rootId: Owner;
  readonly name: string;
  readonly entryWitness: readonly string[];
  readonly workflowBasis?: 'source-supported' | 'inferred';
  readonly reads: readonly Access[];
  readonly writes: readonly Access[];
  readonly gapIds: readonly string[];
  readonly unresolvedCallIds: readonly string[];
  readonly incomplete: boolean;
}

const sql = AssociationKinds.SqlDatabase;
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new StructureReadError('invalid-selection');
  return value;
}

/** Static SQL access from a selected entry. A declaration or an operation dependency is insufficient. */
export class WorkflowAccess {
  private constructor() {}

  public static project(
    snapshot: ReadableSirSnapshot,
    query: WorkflowAccessQuery,
  ): WorkflowAccessResult {
    if (snapshot.snapshotId !== query.snapshotId) throw new StructureReadError('unavailable');
    if (snapshot.schemaVersion !== '0.1.0-draft.4') throw new StructureReadError('outside-pilot');
    return this.#derive(query, snapshot, snapshot.contexts);
  }

  public static async read(
    reader: StructureFactsReader,
    query: WorkflowAccessQuery,
    control: StructureReadControl,
  ): Promise<StructureReadResult<WorkflowAccessResult>> {
    try {
      control.charge('items', 1);
      const { snapshotId, targetId, context } = query;
      if (reader.snapshot.snapshotId !== snapshotId)
        return { kind: 'failed', reason: 'unavailable' };
      if (reader.snapshot.schemaVersion !== '0.1.0-draft.4')
        return { kind: 'failed', reason: 'outside-pilot' };
      const contexts = context.kind === 'selected' ? await reader.contexts(context.ids) : [];
      const policy = ProjectionContextPolicy.resolve(context, contexts);
      const scope = new StructureClosure(reader, control);
      let [anchor] = await scope.load([targetId]);
      if (anchor?.kind === 'WorkflowDefinition') {
        if (anchor.entryStepIds.length !== 1) throw new StructureReadError('invalid-selection');
        const [step] = await scope.load(anchor.entryStepIds);
        if (step?.kind !== 'WorkflowStep' || step.workflowId !== anchor.id)
          throw new StructureReadError('invalid-selection');
        [anchor] = await scope.load([step.participantId, step.occurrenceSpanId]);
      }
      const queue =
        anchor?.kind === 'Operation'
          ? [
              ...(await scope.load(
                (await scope.relations('out', [anchor.id], [AssociationKinds.ImplementedBy])).map(
                  (a) => a.targetId,
                ),
              )),
            ]
          : [required(anchor)];
      const owners = new Set<RecordId>();
      const calls = new Set<RecordId>();
      for (const row of queue) {
        if (row.kind !== 'Callable' || !policy.allows(row) || owners.has(row.id)) continue;
        owners.add(row.id);
        if (!(await scope.roots([row.id])).length) continue;
        for (const id of await scope.executable(row, 'body')) {
          const call = scope.record(id);
          if (call.kind !== 'CallSite' || !policy.allows(call)) continue;
          calls.add(call.id);
          for (const bid of call.applicableBindingIds) {
            const binding = scope.record(bid);
            if (
              binding.kind === 'TargetBinding' &&
              binding.bindingLevel === 'implementation' &&
              policy.allows(binding) &&
              binding.referenceId === call.targetReferenceId
            )
              queue.push(scope.record(binding.callableId));
          }
        }
      }
      // Compound decisions qualify a lexical call even when their individual operands
      // carry the outgoing control transitions.
      await scope.load(
        [...scope.records.values()].flatMap((r) =>
          r.kind === 'Decision' && r.guardId ? [r.guardId] : [],
        ),
      );
      const issues = await scope.relations('in', [...calls], [sql.HasStatementInvocation]);
      const statements = issues.map((a) => a.sourceId);
      await scope.load(statements);
      const links = await scope.relations('out', statements, [sql.SpecifiesStatementEffect]);
      const effects = await scope.load(links.map((a) => a.targetId));
      const references = await scope.load(effects.flatMap(ProjectionSqlEffects.links));
      await scope.load(references.flatMap(ProjectionSqlEffects.links));
      const coverage = await reader.coverage([...owners, ...calls, ...statements]);
      await scope.load(coverage.flatMap((c) => c.gapIds));
      const provenance = await reader.provenance({
        subjectIds: [...scope.records.keys()].sort(),
        associationIds: [...scope.associations.keys()].sort(),
      });
      control.charge('items', provenance.facts.length + provenance.associations.length);
      const value = this.#derive(
        query,
        { ...scope.navigationInput(), coverage, provenance },
        contexts,
        control,
      );
      return { kind: 'ready', value };
    } catch (error) {
      if (error instanceof StructureReadError || error instanceof ProjectionContextError)
        return { kind: 'failed', reason: error.reason };
      throw error;
    }
  }

  static #entry(id: RecordId, facts: StructureFactSet, knowledge: RelationshipKnowledge) {
    const { records, bases } = knowledge;
    const witness: string[] = [id];
    let row = required(records.get(id));
    const name = row.descriptiveName;
    const workflowBasis = row.kind === 'WorkflowDefinition' ? row.basis : undefined;
    if (row.kind === 'WorkflowDefinition') {
      // The workflow is a selection, never an invocation or a control witness.
      if (!row.evidenceIds.length || row.entryStepIds.length !== 1)
        throw new StructureReadError('invalid-selection');
      const step = records.get(required(row.entryStepIds[0]));
      if (
        step?.kind !== 'WorkflowStep' ||
        step.workflowId !== row.id ||
        !step.evidenceIds.includes(step.occurrenceSpanId) ||
        records.get(step.occurrenceSpanId)?.kind !== 'SourceSpan'
      )
        throw new StructureReadError('invalid-selection');
      row = required(records.get(step.participantId));
      witness.push(step.id, step.occurrenceSpanId, row.id);
    }
    if (row.kind === 'Operation') {
      const operationId = row.id;
      const links = facts.associations.filter(
        (a) => a.kind === AssociationKinds.ImplementedBy && a.sourceId === operationId,
      );
      if (links.length !== 1) throw new StructureReadError('invalid-selection');
      const link = required(links[0]);
      row = required(records.get(link.targetId));
      witness.push(link.id, row.id);
    }
    if (
      row.kind !== 'Callable' ||
      !row.evidenceIds.length ||
      witness.some((key) => !bases(key).length)
    )
      throw new StructureReadError('invalid-selection');
    return {
      rootId: row.id,
      entryWitness: witness,
      ...(workflowBasis && { workflowBasis }),
      name: name ?? row.descriptiveName ?? row.callableName ?? row.kind,
    };
  }

  static #implementation(
    call: Record_CallSite,
    steps: readonly WorkflowCall[],
    knowledge: RelationshipKnowledge,
    contexts: readonly Context[],
  ) {
    const matches = ProjectionRelations.invocations(call, knowledge, () => 'outgoing').filter(
      (c) => {
        if (c.modality !== 'possible-implementation' || c.witness.kind !== 'binding') return false;
        return c.witness.bindingIds.every((id) => {
          const binding = knowledge.records.get(id);
          if (binding?.kind !== 'TargetBinding' || !binding.evidenceIds.length) return false;
          if (!binding.contextId) return true;
          // A selected context alone cannot transfer a receiver from a different ingress.
          const context = contexts.find((c) => c.id === binding.contextId);
          return context?.evidenceIds.some(
            (span) =>
              binding.evidenceIds.includes(span) &&
              steps.some((step) => step.evidenceIds.includes(span)),
          );
        });
      },
    );
    if (matches.length !== 1) return;
    const binding = required(matches[0]);
    const target = knowledge.records.get(binding.targetId);
    if (target?.kind === 'Callable' && target.evidenceIds.length)
      return { binding, owner: target.id };
    return undefined;
  }

  static #derive(
    query: WorkflowAccessQuery,
    input: StructureFactSet,
    contexts: readonly Context[],
    control?: StructureReadControl,
  ): WorkflowAccessResult {
    const { snapshotId, targetId, context } = query;
    const { facts } = ProjectionContextPolicy.resolve(context, contexts).knowledge(input);
    const knowledge = ProjectionRelations.knowledge(
      new Map(facts.records.map((r) => [r.id, r])),
      facts.provenance.facts,
      facts.provenance.associations,
    );
    const { records, bases } = knowledge;
    const entry = this.#entry(targetId, facts, knowledge);
    const controlFlow = new WorkflowControl(knowledge);
    const issues = new Map<RecordId, Association[]>();
    const effects = new Map<RecordId, Association[]>();
    for (const link of facts.associations) {
      if (link.kind !== sql.HasStatementInvocation && link.kind !== sql.SpecifiesStatementEffect)
        continue;
      const issuing = link.kind === sql.HasStatementInvocation;
      const group = issuing ? issues : effects;
      const key = issuing ? link.targetId : link.sourceId;
      const links = group.get(key) ?? [];
      links.push(link);
      group.set(key, links);
    }
    const queue: { owner: Owner; steps: readonly WorkflowCall[] }[] = [
      { owner: entry.rootId, steps: [] },
    ];
    const subjects = new Set<string>();
    const unresolved = new Set<string>();
    const access: Access[] = [];
    let incomplete = false;
    for (const { owner, steps } of queue) {
      const caller = required(records.get(owner));
      subjects.add(owner);
      const reachable = controlFlow.reachable(owner);
      incomplete ||= reachable.incomplete;
      for (const { call, ...proof } of reachable.sites) {
        control?.charge('items', 1 + steps.length + proof.transitionIds.length);
        subjects.add(call.id);
        const site = {
          ...proof,
          callerId: owner,
          callerName: caller.descriptiveName ?? caller.kind,
          callId: call.id,
          evidenceIds: call.evidenceIds,
        };
        let resolved = false;
        for (const issue of issues.get(call.id) ?? []) {
          const statement = records.get(issue.sourceId);
          if (
            statement?.kind !== 'sql_database.SqlStatementDefinition' ||
            !statement.evidenceIds.length ||
            !bases(issue.id).length
          )
            continue;
          subjects.add(statement.id);
          for (const link of effects.get(statement.id) ?? []) {
            const effect = ProjectionSqlEffects.derive(link, knowledge, () => 'outgoing');
            const table = effect && records.get(effect.contribution.targetId);
            if (!effect || !table) {
              incomplete = true;
              continue;
            }
            control?.charge('items', steps.length + 1);
            access.push({
              ...effect,
              invocationId: issue.id,
              statementId: statement.id,
              tableId: table.id,
              tableName: table.descriptiveName ?? table.kind,
              steps: [...steps, site],
            });
            resolved = true;
          }
        }
        const target = this.#implementation(call, steps, knowledge, contexts);
        if (
          target &&
          target.owner !== owner &&
          !steps.some((step) => step.callerId === target.owner)
        ) {
          if (queue.length >= 512) throw new StructureReadError('reader-limit');
          queue.push({
            owner: target.owner,
            steps: [...steps, { ...site, binding: target.binding }],
          });
          resolved = true;
        }
        if (!resolved) unresolved.add(call.id);
      }
    }
    const gaps = facts.coverage
      .filter((c) => subjects.has(c.subjectId))
      .flatMap((c) => c.gapIds)
      .filter((id) => bases(id).length);
    access.sort(
      (a, b) =>
        a.tableId.localeCompare(b.tableId) ||
        a.invocationId.localeCompare(b.invocationId) ||
        JSON.stringify(a.contribution.witness).localeCompare(
          JSON.stringify(b.contribution.witness),
        ),
    );
    return {
      ...query,
      ...entry,
      scopeId: ProjectionKeys.key('scope', [
        'workflow-access/1',
        pins.policyDigest,
        snapshotId,
        context,
        targetId,
      ]),
      reads: access.filter((a) => a.action === 'read'),
      writes: access.filter((a) => a.action !== 'read'),
      gapIds: [...new Set(gaps)].sort(),
      unresolvedCallIds: [...unresolved].sort(),
      incomplete: incomplete || unresolved.size > 0 || gaps.length > 0,
    };
  }
}
