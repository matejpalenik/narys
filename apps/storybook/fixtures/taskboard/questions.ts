import type { ArchitectureMapData, MapItem } from '@narys/ui/components/architecture-map';
import { board, inspections, service } from './map.generated';
import { missing } from './missing-flow.generated';

const [[frontend], [backend], [, database]] = board.columns;
const [, post, patch] = backend.children;
const execute = patch.children.find((item) => 'flow' in item);
if (!execute || post.flow.coverage.status !== 'complete' || !post.flow.transitions.length)
  throw Error('Review the TaskBoard flow study against the new fixture.');

function collectIds(items: readonly MapItem[], ids = new Set<string>()) {
  for (const { node, children, branch } of items) {
    ids.add(node.id);
    if (children) collectIds(children, ids);
    if (branch) collectIds(branch.steps, ids);
  }
  return ids;
}

// This is a window onto existing edges. Never bridge a hidden step by joining its neighbours.
function focus(
  request: MapItem,
  operation: MapItem,
  owner: MapItem,
  first: string,
): ArchitectureMapData {
  const offset = owner.children?.findIndex((child) => child.node.id === first);
  if (!owner.flow || !owner.children || offset === undefined || offset < 0)
    throw Error('Missing TaskBoard study entry');
  const children = owner.children.slice(offset);
  const ids = collectIds(children);
  const transitions = owner.flow.transitions.filter(
    ({ source, target }) => ids.has(source) && ids.has(target),
  );
  const focused = { ...owner, children, flow: { ...owner.flow, transitions } };
  // Keep the original operation as the request target even when only its service is in view.
  const scope =
    owner === operation
      ? focused
      : { node: operation.node, detail: operation.detail, children: [focused] };
  const requester = collectIds([request]);
  const links = board.links.filter(
    ({ source, target }) =>
      (ids.has(source) && target === database.node.id) ||
      (requester.has(source) && target === operation.node.id),
  );
  return { columns: [[request], [scope], [database]], links };
}

const input = post.children.find((item) => inspections[item.node.id]?.startLine === 49);
if (!input) throw Error('Missing POST input');

export const questions = {
  system: {
    title: 'System',
    question: 'Where does a task change go?',
    answer:
      'The frontend sends a request to the backend. The backend checks access and can read or change stored tasks.',
    facts: [
      [
        '3 requests',
        'One connection groups GET, POST and PATCH. Expand Backend to see each route.',
      ],
      [
        'Task storage',
        'A dependency can cover several kinds of access. It does not tell us which request writes data.',
      ],
    ],
    next: 'requests',
    action: 'Separate the requests',
    data: board,
    open: [],
  },
  requests: {
    title: 'Requests',
    question: 'Which request can save edits?',
    answer:
      'PATCH applies a batch of changes. GET reads the task list and POST creates a new task.',
    facts: [
      [
        'Session and access',
        'All three handlers call the same two helpers. Expand Authentication to follow the cookie and membership checks.',
      ],
      [
        'Read or save',
        'PATCH can load tasks without saving them. Follow the service to see the condition that controls the save.',
      ],
    ],
    next: 'save',
    action: 'Follow PATCH to the save rule',
    data: board,
    open: [backend.node.id],
  },
  save: {
    title: 'Save rule',
    question: 'When does PATCH save changes?',
    answer:
      'After the loop, the service calls saveAll only if it processed at least one operation and dry run is off.',
    facts: [
      [
        'Yes · Save, then return',
        'The code calls the repository. This alone cannot confirm a database write.',
      ],
      [
        'No · Return counts',
        'A dry run or zero processed operations skips the save. Both paths return the result on normal completion.',
      ],
    ],
    next: 'validation',
    action: 'Compare with POST validation',
    data: focus(frontend.children[2], patch, execute, service.loopId),
    open: [patch.node.id, execute.node.id],
  },
  validation: {
    title: 'Validation',
    question: 'What leads to a 400 response?',
    answer:
      'After access checks, POST rejects non-objects, null, missing titles, non-string titles and blank titles. The first failed check stops validation.',
    facts: [
      [
        'Source available',
        'Inspect the guard at line 50 or the 400 return at line 57. Verification applies only to the excerpt.',
      ],
      [
        'Valid title',
        'POST awaits task creation before sending 201. The database link shows a possible effect. A fixture run stored one trimmed title.',
      ],
    ],
    next: 'system',
    action: 'Back to the system',
    data: focus(frontend.children[1], post, post, input.node.id),
    open: [post.node.id],
  },
} as const;

export type Question = keyof typeof questions;

// The old source recording is a separate snapshot. These three hand-drawn
// links exist only for the historical comparison and have no transition IDs.
const [, [earlier]] = missing.columns;
const [body, guard, success] = earlier.children;
const [failure] = guard.branch.steps;
if (earlier.flow.coverage.status !== 'partial' || earlier.flow.inventory.length)
  throw Error('Expected the archived POST gap');

export const historicalValidation = {
  ...questions.validation,
  question: 'What did the earlier analysis miss?',
  answer:
    'The original snapshot recorded these statements and a gap in POST. It supplied no control-flow arrows.',
  facts: [
    ['Same source', 'Inspect the return at line 57. Only the excerpt is verified.'],
    [
      'Missing path',
      'Toggle the illustration to compare a reading of the code with the available evidence.',
    ],
  ],
  data: missing,
  open: [earlier.node.id],
} as const;

export const illustratedValidation: ArchitectureMapData = {
  ...missing,
  columns: [
    missing.columns[0],
    [
      {
        ...earlier,
        flow: {
          ...earlier.flow,
          illustration: [
            { source: body.node.id, target: guard.node.id, kind: 'normal' },
            { source: guard.node.id, target: failure.node.id, kind: 'true' },
            { source: guard.node.id, target: success.node.id, kind: 'false' },
          ],
        },
      },
    ],
    missing.columns[2],
  ],
};
