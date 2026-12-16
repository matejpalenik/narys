import { callerViews, type InvestigationScene } from '../projection/callers';
import { taskboardCalls } from '../projection/callers.generated';
import { sqlViews } from '../projection/sql-access';
import { taskboardAccess } from '../projection/sql-access.generated';
import { workflowViews } from '../projection/workflow-access';
import { branchViews } from '../projection/branches';
import { taskboardBranches } from '../projection/branches.generated';
import { taskboardWorkflows } from '../projection/workflow-access.generated';
import { board, mapResponses, service } from './map.generated';
import { inspectionFor, replay } from './map-replay';
import { questions } from './questions';

const [, [backend], [auth, database]] = board.columns;
const [, access] = auth.children;
const [get, post, patch] = backend.children;
export const workflowAccess = workflowViews(taskboardWorkflows);
export const branches = branchViews(taskboardBranches);
if (taskboardBranches.results.some((r) => r.snapshotId !== mapResponses[0].snapshotId))
  throw Error('Branch navigation and the system map need the same snapshot.');
for (const operation of backend.children) {
  if (
    workflowAccess.entries.get(operation.node.primaryId)?.result.snapshotId !==
    mapResponses[0].snapshotId
  )
    throw Error('Missing workflow access for this snapshot.');
}
export const accessView = sqlViews(
  taskboardAccess,
  import.meta.glob<string>('./src/**/*.ts', { eager: true, query: '?raw', import: 'default' }),
);
const table = database.children.find(({ node }) => node.primaryId === accessView.initial.primaryId);
if (
  !table ||
  !database.children.every(({ node }) => accessView.tables.has(node.primaryId)) ||
  taskboardAccess.results.some((result) => result.snapshotId !== mapResponses[0].snapshotId)
)
  throw Error('The system map and SQL projection must use the same snapshot and tables.');
export const initialTable = table.node.id;
export const dataOverview: InvestigationScene = {
  title: 'Explore data access',
  hint: 'Select a table in Database to see which statements may read or change its data.',
  data: board,
  open: [database.node.id],
};
export const mayEdit = access.node.id;
export const saveCondition = 'processed > 0 && !command.dryRun';
const guard = mapResponses.find((response) => response.selection.id === service.afterId);
if (!guard?.data.excerpt.includes('if (' + saveCondition + ')'))
  throw Error('Review the save condition against its source.');
export const study = callerViews(taskboardCalls, { data: board, inspectionFor, replay });

export const overview: InvestigationScene = {
  title: 'Review project access',
  hint: 'Inspect a helper in Authentication to find its callers.',
  data: board,
  open: [auth.node.id],
};

// The storage link ends at the database. Its tables have separate evidence and selections.
const store = database;
function handler(operation: typeof get | typeof post): InvestigationScene {
  const owner = operation.children.find((step) => 'flow' in step);
  if (!owner || !('children' in owner)) throw Error('Missing TaskBoard service.');
  const links = board.links.filter(
    (link) =>
      link.target === database.node.id &&
      owner.children.some((step) => step.node.id === link.source),
  );
  return {
    title: operation.detail + ' · ' + operation.node.label,
    workflowId: operation.node.primaryId,
    method: operation.detail,
    hint: 'Select a step to inspect its source or expand a call to follow its implementation.',
    data: { columns: [[], [operation], [store]], links },
    open: [operation.node.id, store.node.id],
  };
}

const save = questions.save.data;
const serviceWindow = save.columns[1][0]?.children?.[0];
if (!serviceWindow?.flow || serviceWindow.children?.[0]?.node.id !== service.loopId)
  throw Error('Missing the witnessed PATCH loop and save decision.');

export const handlers = new Map<string, InvestigationScene>([
  [get.node.id, handler(get)],
  [post.node.id, handler(post)],
  [
    patch.node.id,
    {
      title: 'PATCH · Apply task operations',
      workflowId: patch.node.primaryId,
      file: 'tasks.ts',
      method: patch.detail,
      hint: 'Expand the loop to follow COMPLETE or REOPEN. Select the table to inspect SQL.',
      data: {
        columns: [[], [serviceWindow], [store]],
        links: save.links.filter((link) => link.target === store.node.id),
      },
      open: [serviceWindow.node.id, store.node.id],
    },
  ],
]);
