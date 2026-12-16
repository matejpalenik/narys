import type { WorkflowAccessResult } from '@narys/projection/engine';
import type { ArchitectureMapData, MapItem } from '@narys/ui/components/architecture-map';
import {
  replaySources,
  type CallerCatalog,
  type InvestigationScene,
  type Recorded,
} from './callers';

type Recording = { result: Recorded<WorkflowAccessResult>; sources: CallerCatalog['sources'] };
export type WorkflowCatalog = readonly Recording[];

function view({ result, sources }: Recording) {
  const records = new Map(sources.map((row) => [row.binding.target.node.primaryId, row]));
  function source(id: string) {
    const binding = records.get(id)?.binding;
    if (
      !binding ||
      binding.target.request.snapshotId !== result.snapshotId ||
      JSON.stringify(binding.target.context) !== JSON.stringify(result.context)
    )
      throw Error('Missing workflow source in this scope.');
    return binding;
  }
  const root = source(result.rootId);
  const links: ArchitectureMapData['links'][number][] = [];
  const statements = new Map<string, MapItem>();
  const tables = new Map<string, MapItem>();
  const sites = [...result.reads, ...result.writes]
    .toSorted((a, b) => a.tableName.localeCompare(b.tableName) || a.action.localeCompare(b.action))
    .map((entry) => {
      const { witness } = entry.contribution;
      if (
        witness.kind !== 'qualified' ||
        witness.recordKind !== 'sql_database.StatementEffect' ||
        entry.contribution.modality !== 'potential-effect' ||
        entry.contribution.targetId !== entry.tableId ||
        entry.contribution.sourceId !== entry.statementId ||
        entry.steps[0]?.callerId !== result.rootId
      )
        throw Error('Mismatched workflow effect');
      const sql = source(entry.statementId);
      const table = source(entry.tableId).target.node;
      const steps = entry.steps.map((step, i) => {
        const binding = source(step.callId);
        const next = entry.steps[i + 1];
        if (
          !step.transitionIds.length ||
          !step.evidenceIds.includes(binding.target.request.evidenceId) ||
          (next &&
            (step.binding?.targetId !== next.callerId ||
              step.binding.modality !== 'possible-implementation' ||
              step.binding.sourceId !== step.callId))
        )
          throw Error('Missing workflow call evidence');
        return { ...step, source: binding };
      });
      const read = entry.action === 'read';
      const action = read ? 'SELECT' : entry.action.toUpperCase();
      const statement = sql.target.node;
      const label = steps[1] ? 'Via ' + steps[1].callerName : 'Issues';
      const path = steps.flatMap((s) => [
        s.callId,
        ...s.transitionIds,
        ...s.qualifierIds,
        ...(s.binding?.witness.kind === 'binding' ? s.binding.witness.bindingIds : []),
      ]);
      const id = [entry.invocationId, witness.recordId, ...steps.map((step) => step.callId)].join(
        '/',
      );
      statements.set(statement.id, { node: statement, label: action, detail: location(sql) });
      tables.set(table.id, { node: table, label: entry.tableName + ' table' });
      links.push(
        {
          source: root.target.node.id,
          target: statement.id,
          label,
          pattern: 'dashed',
          summary: 'Call paths',
          witnesses: [entry.invocationId, ...path],
        },
        {
          source: statement.id,
          target: table.id,
          label: read ? 'May read' : 'May write',
          pattern: read ? 'dashed' : 'dotted',
          summary: 'May access',
          witnesses: [witness.recordId, ...witness.orderedWitness],
        },
      );
      return {
        id,
        effectId: witness.recordId,
        invocationId: entry.invocationId,
        action,
        read,
        steps,
        sql,
        table,
        name: entry.tableName,
        qualified: entry.contribution.qualifierIds.length > 0,
      };
    });
  const scene: InvestigationScene = {
    title: 'Data access · ' + root.target.node.label,
    hint: 'Select a statement to trace its calls and inspect the SQL.',
    open: [],
    data: {
      columns: [[{ node: root.target.node }], [...statements.values()], [...tables.values()]],
      links,
    },
    accessId: result.targetId,
  };
  return { scene, root, sites, result, replay: replaySources(records) };
}

export function location(binding: { path: string; startLine: number }) {
  return binding.path.split('/').at(-1) + ':' + binding.startLine;
}
export type WorkflowView = ReturnType<typeof view>;

export function workflowViews(catalog: WorkflowCatalog) {
  const views = catalog.map(view);
  const initial = views.toSorted((a, b) => b.sites.length - a.sites.length)[0];
  if (!initial) throw Error('Missing workflow selection');
  return { initial: initial.scene, entries: new Map(views.map((v) => [v.result.targetId, v])) };
}
