import { ArchitectureMap } from '@narys/ui/components/architecture-map';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import { board, mapResponses, service } from '../../fixtures/taskboard/map.generated';
import { inspectionFor, replay, type ReadSource } from '../../fixtures/taskboard/map-replay';
import { fixtureLink } from '../../fixtures/taskboard/source-link';
import { branchViews } from '../../fixtures/projection/branches';
import { taskboardBranches } from '../../fixtures/projection/branches.generated';
import { InvestigationMap } from './investigation-map';

const [[client], [backend], [authentication]] = board.columns;
const [retrieve, create, apply] = backend.children;
const call = apply.children.find((child) => 'flow' in child);
if (!call) throw Error('Missing TaskBoard service');
const starts = {
  overview: [],
  operations: [backend.node.id],
  retrieve: [backend.node.id, retrieve.node.id],
  create: [backend.node.id, create.node.id],
  apply: [backend.node.id, apply.node.id],
  save: [backend.node.id, apply.node.id, call.node.id],
  expanded: [
    client.node.id,
    authentication.node.id,
    backend.node.id,
    apply.node.id,
    call.node.id,
    service.guardId,
    service.loopId,
  ],
};
const branches = branchViews(taskboardBranches);
// The main journey uses the same placements and source replay as the SDK map
// checks below. The investigation adds path controls and the top-level inspector.
function System({
  start = 'overview',
  read = replay,
  initialChoice,
}: {
  initialChoice?: string;
  start?: keyof typeof starts;
  read?: ReadSource;
}) {
  return (
    <InvestigationMap
      key={start}
      title="TaskBoard"
      overview={{ title: '', hint: '', data: board, open: starts[start] }}
      initialChoice={start === 'save' ? service.afterId : initialChoice}
      views={{ ...branches, data: board, inspectionFor, replay: read }}
      branches={branches}
      resolveGitHubLink={fixtureLink}
    />
  );
}

function Example({
  read = replay,
  start = 'overview',
}: {
  read?: ReadSource;
  start?: keyof typeof starts;
}) {
  return (
    <div className="h-dvh w-full min-w-0">
      <ArchitectureMap
        key={start}
        initialOpen={starts[start]}
        data={board}
        title="TaskBoard"
        colorScheme={useCatalogColorScheme()}
        inspectionFor={inspectionFor}
        readSource={read}
        resolveGitHubLink={fixtureLink}
      />
    </div>
  );
}
const meta = {
  title: 'Narys/Journeys/TaskBoard',
  component: Example,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  args: { start: 'overview' },
  argTypes: {
    start: {
      control: {
        type: 'radio',
        labels: {
          overview: 'Overview',
          operations: 'Backend operations',
          retrieve: 'GET implementation',
          create: 'POST implementation',
          apply: 'PATCH implementation',
          save: 'PATCH save decision',
          expanded: 'PATCH loop',
        },
      },
      options: Object.keys(starts),
    },
    read: { control: false, table: { disable: true } },
  },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

function controls(element: HTMLElement) {
  const canvas = within(element);
  const button = (name: string | RegExp) => canvas.findByRole('button', { name });
  const press = async (name: string | RegExp) => userEvent.click(await button(name));
  const open = async (...labels: string[]) => {
    await canvas.findByRole('toolbar', { name: 'Canvas viewport' });
    for (const label of labels) await press('Expand ' + label);
  };
  const implementation = async () => {
    await open('Backend', 'Apply task operations', 'Call apply.execute');
  };
  const code = async (excerpt: string) => {
    const inspector = await canvas.findByRole('region', { name: 'Inspector' });
    await expect(inspector.closest('.react-flow, [data-node-id]')).toBeNull();
    await waitFor(() => expect(inspector.querySelector('code')?.textContent).toBe(excerpt));
    return inspector;
  };
  const edge = (label: string) =>
    element.querySelector('.react-flow__edge[aria-label="' + label + '"]');
  return { canvas, button, press, open, implementation, code, edge };
}

export const ExpandInPlace: Story = {
  name: 'Expand in place',
  render: System,
  play: async ({ canvasElement, args }) => {
    const { canvas, button } = controls(canvasElement);
    await canvas.findByRole('toolbar', { name: 'Canvas viewport' });

    await expect(
      await button(args.start === 'overview' ? 'Expand Backend' : 'Collapse Backend'),
    ).toBeVisible();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    if (args.start === 'overview') {
      await expect(canvasElement.querySelectorAll('.react-flow__node')).toHaveLength(4);
      await expect(canvasElement.querySelectorAll('.react-flow__edge')).toHaveLength(4);
      await expect(canvas.getByText('3 requests')).toBeVisible();
    } else if (args.start === 'expanded')
      await expect(await button('Inspect Continue to next iteration')).toBeVisible();
    else if (args.start === 'retrieve')
      await expect(await button('Expand Return JSON')).toBeVisible();
  },
};

const tokenDecision = authentication.children[0].children.find(
  (item) => item.node.kind === 'Decision',
);
if (!tokenDecision) throw Error('Missing session decision');

export const DecisionSelection: Story = {
  render: () => <System initialChoice={tokenDecision.node.id} />,
  play: async ({ canvasElement }) => {
    const { canvas, button } = controls(canvasElement);
    const decision = await button('Inspect decision Token check failed?');
    await expect(decision).toHaveAttribute('aria-pressed', 'true');
    await expect(decision.closest('.react-flow__node')).not.toHaveTextContent('2 outcomes');
    await expect(
      canvas.queryByRole('button', { name: /^(Expand|Collapse) Token check failed/u }),
    ).toBeNull();
    await expect(await button('Highlight Yes')).toHaveAttribute('aria-pressed', 'false');
    await expect(await button('Highlight No')).toHaveAttribute('aria-pressed', 'false');
    await expect(await canvas.findByRole('region', { name: 'Condition' })).toHaveTextContent(
      '!token',
    );
  },
};

export const StableViewport: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { button, press, canvas } = controls(canvasElement);
    await canvas.findByRole('toolbar', { name: 'Canvas viewport' });
    const viewport = canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
    const pane = canvasElement.querySelector<HTMLElement>('.react-flow__pane');
    if (!viewport || !pane) throw Error('Missing canvas');
    const camera = () => viewport.style.transform;
    const initial = camera();
    const backend = await button('Expand Backend');
    const node = backend.closest<HTMLElement>('[data-node-id]');
    if (!node) throw Error('Missing backend node');
    const header = node.getBoundingClientRect();
    await userEvent.click(backend);
    await button('Collapse Backend');
    await expect(camera()).toBe(initial);
    await expect(node.getBoundingClientRect().left).toBeCloseTo(header.left, 0);
    await expect(node.getBoundingClientRect().top).toBeCloseTo(header.top, 0);
    await expect(node.offsetWidth - backend.offsetLeft - backend.offsetWidth).toBe(2);
    await press('Zoom in');
    await waitFor(() => expect(camera()).not.toBe(initial));
    const zoomed = camera();
    await fireEvent.wheel(pane, { deltaX: 26, deltaY: 41 });
    await waitFor(() => expect(camera()).not.toBe(zoomed));
    const panned = camera();
    const operation = await button('Expand Create task');
    await userEvent.click(operation);
    await button('Collapse Create task');
    await expect(camera()).toBe(panned);
    await userEvent.keyboard('{Enter}');
    await button('Expand Create task');
    await expect(camera()).toBe(panned);
    await press('Collapse Backend');
    await button('Expand Backend');
    await expect(camera()).toBe(panned);
    await press('Reset');
    await waitFor(() => expect(camera()).toBe(initial));
  },
};

export const StableSystemViewport: Story = {
  tags: ['!dev'],
  render: System,
  play: StableViewport.play,
};

export const SaveOutcomes: Story = {
  tags: ['!dev'],
  args: { start: 'save' },
  render: System,
  play: async ({ canvasElement }) => {
    const { canvas, button, press, edge } = controls(canvasElement);
    await button('Inspect decision Anything processed and dry run off?');
    const yes = 'Yes from Anything processed and dry run off? to Call saveAll';
    const no = 'No from Anything processed and dry run off? to Return processed, skipped, dry run';
    const skip = await button('Highlight No');
    const owner = await button('Inspect decision Anything processed and dry run off?');
    const position = owner.getBoundingClientRect();
    const viewport = canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
    const camera = viewport?.style.transform;
    await expect(skip).toHaveAttribute('aria-expanded', 'false');
    skip.focus();
    await userEvent.keyboard('{Enter}');
    await expect(skip).toHaveFocus();
    await expect(skip).toHaveAttribute('aria-pressed', 'true');
    await expect(skip).toHaveAttribute('aria-expanded', 'true');
    const fork = canvas.getByRole('list', { name: 'Paths for No' });
    await expect(fork.closest('.react-flow__edgelabel-renderer')).not.toBeNull();
    const [early, later] = within(fork).getAllByRole('button');
    await expect(owner.getBoundingClientRect().left).toBeCloseTo(position.left, 0);
    await expect(owner.getBoundingClientRect().top).toBeCloseTo(position.top, 0);
    await expect(early).toHaveAccessibleName('Nothing processed Dry run check skipped');
    await expect(later).toHaveAccessibleName('Dry run enabled At least one processed');
    for (const caption of [early, later]) {
      await expect(caption).not.toHaveAccessibleName(/truthy|falsy|is false|is true/u);
    }
    await expect(early).toHaveAccessibleDescription(/processed > 0 is false/u);
    await expect(early).toHaveTextContent(/skipped/iu);
    await expect(later).toHaveAccessibleDescription(
      /processed > 0 is true.*!command.dryRun is false/u,
    );
    await expect(early.getBoundingClientRect().right).toBeLessThan(
      later.getBoundingClientRect().left,
    );
    await expect(viewport?.style.transform).toBe(camera);
    await expect(edge(no)?.querySelectorAll('path[marker-end]')).toHaveLength(2);
    await expect(
      canvas.getAllByRole('button', { name: 'Inspect Return processed, skipped, dry run' }),
    ).toHaveLength(1);
    await expect(edge(yes)).not.toHaveClass('selected');
    await expect(
      (await button('Inspect Return processed, skipped, dry run')).closest('.react-flow__node'),
    ).toHaveClass('ring-action');
    await expect((await button('Inspect Call saveAll')).closest('.react-flow__node')).toHaveClass(
      'text-muted-foreground',
    );
    await expect(canvas.queryByRole('region', { name: 'Possible paths' })).toBeNull();
    await userEvent.tab();
    await expect(early).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(early).toHaveAttribute('aria-pressed', 'true');
    await expect(later).toHaveAttribute('aria-pressed', 'false');
    await userEvent.tab();
    await expect(later).toHaveFocus();
    await userEvent.click(later);
    await expect(later).toHaveAttribute('aria-pressed', 'true');
    await expect(early).toHaveAttribute('aria-pressed', 'false');
    await userEvent.keyboard(' ');
    await expect(later).toHaveAttribute('aria-pressed', 'false');
    await userEvent.keyboard('{Escape}');
    await expect(skip).toHaveFocus();
    await expect(skip).toHaveAttribute('aria-expanded', 'false');
    await expect(viewport?.style.transform).toBe(camera);
    await userEvent.keyboard('{Enter}');
    await expect(skip).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard(' ');
    await expect(skip).toHaveAttribute('aria-expanded', 'false');
    await press('Highlight No');
    await press('Highlight Yes');
    await expect(canvas.queryByRole('list', { name: 'Paths for No' })).toBeNull();
    await expect(await button('Highlight Yes')).not.toHaveAttribute('aria-expanded');
    await expect(edge(yes)).toHaveClass('selected');
    await expect(edge(no)).not.toHaveClass('selected');
    await expect(skip).toHaveAttribute('aria-pressed', 'false');
    await canvas.findByText('Line 88');
    await press('Inspect decision Anything processed and dry run off?');
    await expect(edge(yes)).not.toHaveClass('selected');
    await expect(await button('Source Lines 87–89')).toHaveAttribute('aria-expanded', 'false');
  },
};

export const BranchEvidence: Story = {
  tags: ['!dev'],
  args: { start: 'save' },
  render: System,
  play: async ({ canvasElement }) => {
    const { button, press, canvas } = controls(canvasElement);
    const panel = await canvas.findByRole('complementary', { name: 'Selection' });
    await press('Highlight Yes');
    await expect(panel).not.toHaveTextContent(
      /Outcomes|Path steps|Error handling|execution details/u,
    );
    await press('Source Call saveAll Line 88');
    await expect(await within(panel).findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'this.repository.saveAll',
    );
    await userEvent.keyboard('{Escape}');
    await expect(await button('Source Call saveAll Line 88')).toHaveFocus();
    await expect(await button('Highlight Yes')).toHaveAttribute('aria-pressed', 'true');
    await press('Highlight No');
    await expect(await button('Source Return processed, skipped, dry run Line 91')).toBeVisible();
    await expect(within(panel).queryByText('Verified excerpt')).toBeNull();
    await press('Inspect decision at tasks.ts:87');
    await expect(await within(panel).findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'processed > 0 && !command.dryRun',
    );
    await expect(await button('Highlight No · 2 paths')).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);

    // The projected operations and exceptional transfers remain available to other views.
    const saveId = inspectionFor(service.afterId, new Set(starts.save))?.target.node.primaryId;
    if (!saveId) throw Error('Missing save decision binding');
    const save = branches.entries.get(saveId);
    const path = save?.paths.find((p) => p.destination?.binding.startLine === 88);
    if (!path) throw Error('Missing witnessed save path');
    await expect(path.trace).toHaveLength(11);
    await expect(
      path.trace.slice(4, 6).map((row) => [row.step.recordKind, row.evidence.excerpt]),
    ).toEqual([
      ['Evaluation', 'changedTasks.values'],
      ['CallSite', 'changedTasks.values()'],
    ]);
    await expect(path.exceptions).toHaveLength(9);
    await expect(path.exceptions.every((edge) => edge.kind === 'exit')).toBe(true);
  },
};

export const InspectorSections: Story = {
  tags: ['!dev'],
  args: { start: 'save' },
  render: System,
  play: async ({ canvasElement }) => {
    const { button, press, canvas } = controls(canvasElement);
    const panel = await canvas.findByRole('complementary', { name: 'Selection' });
    await expect(
      within(panel)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Condition', 'Values2', 'Workflow lineage', 'SourceLines 87–89']);
    const values = await button('Values 2');
    const camera = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await expect(values).toHaveAttribute('aria-expanded', 'false');
    await expect(within(panel).queryByRole('list', { name: 'References' })).toBeNull();
    await press('Highlight Yes');
    const top = () => values.getBoundingClientRect().top + panel.scrollTop;
    const initial = top();
    const before = camera();
    values.focus();
    await userEvent.keyboard('{Enter}');
    await expect(values).toHaveAttribute('aria-expanded', 'true');
    await expect(within(panel).queryByRole('region', { name: 'Value origin' })).toBeNull();
    const agent = createAgent();
    const result = await agent.act({
      steps: [{ ref: 'Show origin of processed', action: 'press' }],
    });
    await expect(result.ok, result.error?.message).toBe(true);
    const origin = () => within(panel).getByRole('region', { name: 'Value origin' });
    await expect(origin()).toHaveTextContent('processed++');
    await press('Inspect processed++ Increment tasks.ts:84');
    await canvas.findByText('Line 84');
    await expect(within(panel).getAllByRole('button', { name: /^Close/u })).toHaveLength(1);
    await press('Show origin of command.dryRun');
    await expect(origin()).toHaveTextContent('last write to the field is unknown');
    await expect(origin()).not.toHaveTextContent('processed++');
    await expect(within(panel).queryByText('Line 84')).toBeNull();
    await expect(top()).toBeCloseTo(initial, 0);
    await expect(camera()).toBe(before);
    await press('Show origin of processed');
    await userEvent.click(values);
    await expect(values).toHaveFocus();
    await expect(within(panel).queryByRole('region', { name: 'Value origin' })).toBeNull();
    await expect(
      canvas.getByLabelText('Done from For each operation to Anything processed and dry run off?'),
    ).not.toHaveClass('selected');
    await expect(await button('Highlight Yes')).toHaveAttribute('aria-pressed', 'true');
    await press('Highlight No');
    await expect(within(panel).queryByRole('button', { name: /Outcomes/u })).toBeNull();
    await expect(values).toHaveAttribute('aria-expanded', 'false');
    await expect(await button('Highlight No · 2 paths')).toHaveAttribute('aria-pressed', 'true');
  },
};

export const MutableValue: Story = {
  tags: ['!dev'],
  args: { start: 'save' },
  render: System,
  play: async ({ canvasElement }) => {
    const { press, button, canvas, edge } = controls(canvasElement);
    const camera = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await press('Values 2');
    await press('Show origin of processed');
    const before = camera();
    const decision = await button('Inspect decision Anything processed and dry run off?');
    const top = decision.getBoundingClientRect().top;
    await expect(await button('Expand For each operation')).toBeVisible();
    await expect(
      edge('Done from For each operation to Anything processed and dry run off?'),
    ).toHaveClass('selected');
    const increment = await button('Inspect processed++ Increment tasks.ts:84');
    await userEvent.click(increment);
    const panel = canvas.getByRole('complementary', { name: 'Selection' });
    const excerpt = await within(panel).findByText('Verified excerpt');
    excerpt.scrollIntoView({ block: 'nearest' });
    await userEvent.keyboard('{Escape}');
    await expect(increment).toHaveFocus();
    await expect(increment.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      panel.getBoundingClientRect().top,
    );
    await expect(increment.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );
    await press('Show change on canvas');
    await expect(await button('Collapse For each operation')).toBeVisible();
    await expect(await button('Inspect Increment processed count')).toBeVisible();
    await expect(canvas.getByRole('region', { name: 'Value origin' })).toHaveTextContent(
      'processed++',
    );
    await expect(decision.getBoundingClientRect().top).toBeCloseTo(top, 0);
    await expect(camera()).toBe(before);
    await press('Inspect command.operations Loop exit tasks.ts:67');
    await canvas.findByText('Lines 67–85');
    await userEvent.keyboard('{Escape}');
    await press('Show origin of command.dryRun');
    await expect(canvas.getByRole('region', { name: 'Value origin' })).not.toHaveTextContent(
      'processed++',
    );
    await expect(
      edge('Done from For each operation to Anything processed and dry run off?'),
    ).not.toHaveClass('selected');
    await expect(camera()).toBe(before);
  },
};

export const SingleStepBranch: Story = {
  tags: ['!dev'],
  args: { start: 'save' },
  render: System,
  play: async ({ canvasElement }) => {
    const { press, button, canvas, edge } = controls(canvasElement);
    const select = await button('Inspect decision Anything processed and dry run off?');
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    await expect(
      canvas.queryByRole('button', { name: /^(Expand|Collapse) Anything processed/u }),
    ).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: 'Inspect Persist changed tasks' }),
    ).toBeNull();
    const step = await button('Inspect Call saveAll');
    await expect(step.closest('.react-flow__node')).toHaveTextContent('Invocation');
    await press('Highlight Yes');
    await expect(edge('Yes from Anything processed and dry run off? to Call saveAll')).toHaveClass(
      'selected',
    );
    await expect(await button('Highlight Yes')).toHaveAttribute('aria-pressed', 'true');
    await expect(await button('Inspect Call saveAll')).toBe(step);
    await userEvent.click(step);
    await canvas.findByText('Line 88');
    await expect(canvas.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'this.repository.saveAll',
    );
  },
};

export const DirectDecisionLabel: Story = {
  tags: ['!dev'],
  args: { start: 'create' },
  render: System,
  play: async ({ canvasElement }) => {
    const { canvas, button, edge } = controls(canvasElement);
    await button('Collapse Create task');
    const label = 'Highlight Yes from access.mayEdit check failed? to Return HTTP 403';
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: label, action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(await button('Inspect decision access.mayEdit check failed?')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(edge('Yes from access.mayEdit check failed? to Return HTTP 403')).toHaveClass(
      'selected',
    );
    await expect(canvasElement.querySelectorAll('.react-flow__edge.selected')).toHaveLength(1);
    await canvas.findByText('Line 48');
    await userEvent.click(await button('Close inspector'));
    await expect(await button(label)).toHaveFocus();
    await expect(canvasElement.querySelector('.react-flow__edge.selected')).toBeNull();
  },
};

export const RepeatedBranchLabels: Story = {
  tags: ['!dev'],
  args: { start: 'create' },
  render: System,
  play: async ({ canvasElement }) => {
    const { button, press, canvas } = controls(canvasElement);
    await press('Expand Retrieve project tasks');
    await press('Highlight Yes from User check failed? to Return HTTP 401 in Create task');
    await expect(canvasElement.querySelectorAll('.react-flow__edge.selected')).toHaveLength(1);
    await expect(
      await button(
        'Highlight Yes from User check failed? to Return HTTP 401 in Retrieve project tasks',
      ),
    ).toHaveAttribute('aria-pressed', 'false');
    await canvas.findByText('Line 47');
    await press(
      'Highlight Yes from User check failed? to Return HTTP 401 in Retrieve project tasks',
    );
    await canvas.findByText('Line 39');
    await expect(canvas.queryByText('Line 47')).toBeNull();
  },
};

export const InlineDecisions: Story = {
  tags: ['!dev'],
  render: System,
  play: async ({ canvasElement }) => {
    const { open, press, button, canvas, edge } = controls(canvasElement);
    await open('Backend', 'Create task');
    await press('Inspect decision User check failed?');
    const map = canvasElement.querySelector('.react-flow');
    const outcome = await button('Highlight No');
    outcome.focus();
    await userEvent.keyboard('{Enter}');
    await expect(edge('No from User check failed? to access.mayEdit check failed?')).toHaveClass(
      'selected',
    );
    await expect(edge('Yes from User check failed? to Return HTTP 401')).not.toHaveClass(
      'selected',
    );
    await press('Inspect decision access.mayEdit check failed?');
    await expect(await button('Inspect decision access.mayEdit check failed?')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      canvas.queryByRole('button', { name: /^(Expand|Collapse) access.mayEdit check failed/u }),
    ).toBeNull();
    await press('Highlight Yes');
    await canvas.findByText('Line 48');
    await expect(edge('Yes from access.mayEdit check failed? to Return HTTP 403')).toHaveClass(
      'selected',
    );
    await expect(edge('No from access.mayEdit check failed? to Initialize input')).not.toHaveClass(
      'selected',
    );
    await press('Inspect decision User check failed?');
    await press('Highlight No');
    await expect(edge('No from User check failed? to access.mayEdit check failed?')).toHaveClass(
      'selected',
    );
    const title = await button('Inspect decision Missing or invalid title?');
    await userEvent.click(title);
    const decision = title.closest('.react-flow__node');
    await expect(decision).not.toHaveTextContent('2 outcomes');
    await expect(decision?.querySelector('[aria-expanded]')).toBeNull();
    await expect(decision?.querySelector('code')).toBeNull();
    await expect(decision).not.toHaveTextContent('input.title');
    const condition = await canvas.findByRole('region', { name: 'Condition' });
    await expect(condition).toHaveTextContent("typeof input.title !== 'string'");
    await expect(condition).toHaveTextContent('!input.title.trim()');
    await expect(canvas.queryByRole('heading', { name: /Outcomes/u })).toBeNull();
    await press('Highlight Yes');
    await expect(await button('Highlight Yes · 5 paths')).toHaveAttribute('aria-pressed', 'true');
    await canvas.findByText('Line 57');
    const checks = within(canvas.getByRole('list', { name: 'Paths for Yes' })).getAllByRole(
      'button',
    );
    await expect(checks).toHaveLength(5);
    await expect(checks[0]).toHaveTextContent('Input isn’t an object');
    await expect(checks[1]).toHaveAccessibleName('Input is null After 1 check');
    await expect(checks[2]).toHaveTextContent('Title missing');
    await expect(checks[3]).toHaveTextContent('Title isn’t a string');
    await expect(checks[4]).toHaveTextContent('Title blank');
    await expect(checks[0]).toHaveAccessibleDescription(/typeof input !== 'object' is true/u);
    await expect(checks[4]).toHaveAccessibleDescription(/!input.title.trim\(\) is true/u);
    await expect(checks[0].getBoundingClientRect().bottom).toBeLessThan(
      checks[1].getBoundingClientRect().top,
    );
    const invalid = 'Yes from Missing or invalid title? to Return HTTP 400';
    const create = 'No from Missing or invalid title? to Return HTTP 201';
    await expect(
      (await button('Inspect Return HTTP 400')).closest('.react-flow__node'),
    ).toHaveClass('ring-action');
    await expect(edge(create)).not.toHaveClass('selected');
    await press(/^Source .*Line 57/u);
    const invalidSource = await canvas.findByRole('region', { name: 'Inspector' });
    await expect(invalidSource).toHaveTextContent('status: 400');
    await expect(invalidSource).not.toHaveTextContent('tasks.create');
    await press('Highlight No');
    await canvas.findByText('Line 58');
    await expect(edge(invalid)).not.toHaveClass('selected');
    await expect(edge(create)).toHaveClass('selected');
    await expect(canvas.queryByRole('list', { name: 'Execution order' })).toBeNull();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await userEvent.click(await canvas.findByRole('button', { name: /^Source .*Line/u }));
    await canvas.findByText('Line 58');
    await expect(canvas.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'tasks.create',
    );
    await expect(canvasElement.querySelector('.react-flow')).toBe(map);
    await press('Collapse Create task');
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(canvasElement.querySelector('.react-flow__edge.selected')).toBeNull();
    await expect(await button('Expand Create task')).toBeVisible();
    await open('Frontend', 'Create a task');
    await press('Inspect decision response.ok check failed?');
    await press('Highlight No');
    await expect(edge('No from response.ok check failed? to Function exit')).toHaveClass(
      'selected',
    );
    await expect(edge('Yes from response.ok check failed? to Throw Error')).not.toHaveClass(
      'selected',
    );
    await expect((await button('Inspect Function exit')).closest('.react-flow__node')).toHaveClass(
      'ring-action',
    );
  },
};

export const ExpandedStart: Story = {
  tags: ['!dev'],
  args: { start: 'expanded' },
  play: async ({ canvasElement }) => {
    const { canvas, button, press, code } = controls(canvasElement);
    await canvas.findByRole('toolbar');
    await press('Inspect source for Continue to next iteration');
    await code('continue;');
    await expect(await button('Collapse Frontend')).toBeVisible();
    await expect(await button('Collapse Authentication')).toBeVisible();
    await expect(await button('Inspect source for Call saveAll')).toBeVisible();
    const flow = canvasElement.querySelector('.react-flow');
    const zoom = await canvas.findByLabelText('Zoom level');
    const before = zoom.textContent;
    await press('Zoom in');
    await waitFor(() => expect(zoom.textContent).not.toBe(before));
    await press('Fit canvas');
    await waitFor(async () => {
      const view = flow?.getBoundingClientRect();
      if (!view) throw Error('Missing canvas');
      for (const node of canvasElement.querySelectorAll('.react-flow__node')) {
        const box = node.getBoundingClientRect();
        await expect(box.top).toBeGreaterThanOrEqual(view.top - 1);
        await expect(box.bottom).toBeLessThanOrEqual(view.bottom + 1);
        await expect(box.left).toBeGreaterThanOrEqual(view.left - 1);
        await expect(box.right).toBeLessThanOrEqual(view.right + 1);
      }
    });
    const fitted = zoom.textContent;
    await press('Collapse Authentication');
    await expect(zoom.textContent).toBe(fitted);
    await expect(canvasElement.querySelector('.react-flow')).toBe(flow);
    await code('continue;');
    await press('Reset');
    await expect(await button('Expand Backend')).toBeVisible();
    await expect(await button('Expand Authentication')).toBeVisible();
    await expect(canvas.queryByText('Verified excerpt')).toBeNull();
    await press('Expand Backend');
    await press('Expand Apply task operations');
    await expect(await button('Expand Call apply.execute')).toBeVisible();
  },
};

export const MixedDepth: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, button, press, open, code } = controls(canvasElement);
    await canvas.findByRole('toolbar');
    await open('Frontend');
    const result = await createAgent().act({ steps: [{ ref: 'Expand Backend', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await press('Expand Apply task operations');
    await open('Call apply.execute', service.loop, service.guard, 'Authentication');
    await expect(canvas.getByText('Complete or reopen tasks')).toBeVisible();
    await expect(await button('Expand Resolve session')).toBeVisible();
    await expect(canvas.getByText('Database')).toBeVisible();
    await expect(canvas.getByText('Select operation type')).toBeVisible();
    await expect(canvas.getByText('Find task')).toBeVisible();
    await expect(canvas.getByText('Increment skipped')).toBeVisible();
    await expect(canvasElement.querySelectorAll('.react-flow__node-architecture')).toHaveLength(
      canvasElement.querySelectorAll('.react-flow__node').length,
    );
    const trigger = await button('Inspect source for Continue to next iteration');
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await code('continue;');
    await expect(canvas.getByText('Line 71')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await press('Inspect source for Call saveAll');
    const inspector = await code('this.repository.saveAll([...changedTasks.values()])');
    await expect(inspector).toHaveTextContent('whether the call ran');
    await expect(inspector).toHaveTextContent('Line 88');
    await press('Collapse ' + service.loop);
    await code('this.repository.saveAll([...changedTasks.values()])');
    await expect(canvas.queryByText('Continue to next iteration')).toBeNull();
    await expect(await button('Collapse Frontend')).toBeVisible();
    await expect(await button('Collapse Authentication')).toBeVisible();
    await press('Reset');
    await expect(await button('Expand Backend')).toBeVisible();
    await expect(await button('Expand Frontend')).toBeVisible();
    await expect(await button('Expand Authentication')).toBeVisible();
    await expect(canvasElement.querySelector('code')).toBeNull();
  },
};

export const PersistenceFirst: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, press, open, implementation, code } = controls(canvasElement);
    await implementation();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await press('Inspect source for Call saveAll');
    await code('this.repository.saveAll([...changedTasks.values()])');
    await open(service.loop, service.guard);
    await code('this.repository.saveAll([...changedTasks.values()])');
    await press('Inspect source for Continue to next iteration');
    await code('continue;');
    await expect(canvas.queryByText('Line 88')).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Collapse ' + service.after })).toBeNull();
    await expect(canvas.getByText('Select operation type')).toBeVisible();
    await press('Collapse ' + service.guard);
    await expect(canvas.queryByText('Line 71')).toBeNull();
    await expect(canvas.getByText('Find task')).toBeVisible();
  },
};

export const SwitchOperation: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, button, open, press } = controls(canvasElement);
    await open('Backend');
    for (const operation of [retrieve, create, apply]) {
      const label = operation.node.label;
      const row = await button('Expand ' + label);
      row.focus();
      await userEvent.keyboard('{Enter}');
      await expect(row).toHaveAttribute('aria-expanded', 'true');
      await expect(row).toHaveFocus();
      await press('Inspect source for ' + label);
      await canvas.findByText('Verified excerpt');
      await expect(canvasElement.querySelector('code')).toHaveTextContent(
        'function ' + operation.detail,
      );
      await press('Close inspector');
      await expect(await button('Inspect source for ' + label)).toHaveFocus();
      await press('Collapse ' + label);
      await expect(row).toHaveFocus();
      await expect(canvas.queryByText('Verified excerpt')).toBeNull();
    }
  },
};
export const OperationRelationships: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, button, press, open, edge } = controls(canvasElement);
    await open('Backend');
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('.react-flow__edge')).toHaveLength(10),
    );
    for (const op of backend.children) {
      await expect(await button('Expand ' + op.node.label)).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      await expect(edge(op.detail + ' from Frontend to ' + op.node.label)).toBeInTheDocument();
      await expect(
        edge('Session & access from ' + op.node.label + ' to Authentication'),
      ).toBeInTheDocument();
    }
    await expect(edge('May read from Retrieve project tasks to Database')).toBeInTheDocument();
    await expect(edge('May create from Create task to Database')).toBeInTheDocument();
    await expect(
      edge('May read / save from Apply task operations to Database'),
    ).toBeInTheDocument();
    await open('Retrieve project tasks');
    await expect(canvas.queryByText('Callable')).toBeNull();
    for (const text of [
      'Read project ID',
      'Resolve session',
      'User check failed?',
      'Return HTTP 401',
      'access.mayEdit check failed?',
      'Return HTTP 403',
      'Return JSON',
    ])
      await expect(canvas.getByText(text)).toBeVisible();
    await expect(edge('Session from Resolve session to Authentication')).toBeInTheDocument();
    await expect(
      edge('Access from access.mayEdit check failed? to Authentication'),
    ).toBeInTheDocument();
    await open('Return JSON', 'Create task');
    await expect(canvas.getByText('Find tasks by project ID')).toBeVisible();
    await expect(canvas.getByText('Missing or invalid title?')).toBeVisible();
    await press('Inspect source for Find tasks by project ID');
    await canvas.findByText('Line 48');
    await expect(canvasElement.querySelector('code')).toHaveTextContent(
      'this.repository.findByProjectId',
    );
    await press('Collapse Retrieve project tasks');
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(await button('Collapse Create task')).toBeVisible();
    await press('Collapse Backend');
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('.react-flow__edge')).toHaveLength(4),
    );
    await open('Database');
    await expect(canvas.getByText('tasks')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Expand tasks' })).toBeNull();
  },
};
export const HandlerControlFlow: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, button, press, open, code, edge } = controls(canvasElement);
    await open('Backend');
    const unauthorized = 'Return HTTP 401';
    const forbidden = 'Return HTTP 403';
    const invalid = 'Return HTTP 400';
    const statuses = { [unauthorized]: 401, [forbidden]: 403, [invalid]: 400 };
    const checks = [
      [
        'Retrieve project tasks',
        [
          ['User check failed?', unauthorized, 'access.mayEdit check failed?', 39],
          ['access.mayEdit check failed?', forbidden, 'Return JSON', 40],
        ],
      ],
      [
        'Create task',
        [
          ['User check failed?', unauthorized, 'access.mayEdit check failed?', 47],
          ['access.mayEdit check failed?', forbidden, 'Initialize input', 48],
          ['Missing or invalid title?', invalid, 'Return HTTP 201', 57],
        ],
      ],
      [
        'Apply task operations',
        [
          ['User check failed?', unauthorized, 'Parse operations', 63],
          ['Command missing?', invalid, 'Read project ID', 66],
          ['access.mayEdit check failed?', forbidden, 'Call apply.execute', 69],
        ],
      ],
    ] as const;
    function frame(label: string) {
      const node = canvas.getByText(label).closest('.react-flow__node');
      if (!node) throw Error('Missing node ' + label);
      return node.getBoundingClientRect();
    }
    for (const [operation, guards] of checks) {
      await open(operation);
      await expect(canvas.queryByText(/Inferred flow/u)).toBeNull();
      if (operation === 'Create task')
        await expect(canvas.getByText('POST · Exceptions hidden')).toBeVisible();
      await waitFor(() => expect(canvas.getAllByText('Yes')).toHaveLength(guards.length));
      await expect(canvas.getAllByText('No')).toHaveLength(guards.length);
      await expect(
        edge(
          'Next from ' +
            (operation === 'Apply task operations'
              ? 'Read project ID to access.mayEdit check failed?'
              : 'Read project ID to Resolve session'),
        ),
      ).toBeInTheDocument();
      for (const [guard, exit, next, line] of guards) {
        await expect(edge('Yes from ' + guard + ' to ' + exit)).toBeInTheDocument();
        await expect(edge('No from ' + guard + ' to ' + next)).toBeInTheDocument();
        await expect(
          canvasElement.querySelector('.react-flow__edge[aria-label*=" from ' + exit + ' to "]'),
        ).toBeNull();
        const test = frame(guard);
        await expect(frame(exit).left).toBeGreaterThan(test.right);
        await expect(frame(exit).top).toBeCloseTo(test.top, 0);
        await expect(frame(next).left).toBeCloseTo(test.left, 0);
        await expect(frame(next).top).toBeGreaterThan(test.bottom);
        const inspect = await button('Inspect source for ' + exit);
        inspect.focus();
        await userEvent.keyboard('{Enter}');
        const inspector = await code(
          'return new Response(null, { status: ' + statuses[exit] + ' });',
        );
        await expect(inspector).toHaveTextContent('Line ' + line);
        await userEvent.keyboard('{Escape}');
        await expect(inspect).toHaveFocus();
      }
      if (operation === 'Create task') {
        await open('Return HTTP 201');
        await expect(canvas.getByText(/Unresolved calls/u)).toBeVisible();
        await waitFor(() =>
          expect(canvas.getByText('Return HTTP 201').getBoundingClientRect().bottom).toBeLessThan(
            frame('Call repository.create').top,
          ),
        );
        await expect(
          edge('May create from Call repository.create to Database'),
        ).toBeInTheDocument();
        await press('Inspect source for Call repository.create');
        await code('task = await this.repository.create(projectId, title)');
        await expect(canvas.getByText('Line 53')).toBeVisible();
        await userEvent.keyboard('{Escape}');
        await press('Collapse Return HTTP 201');
        await expect(canvas.queryByText(/Unresolved calls/u)).toBeNull();
      }
      await press('Collapse ' + operation);
      await expect(canvas.queryByText(unauthorized)).toBeNull();
      await waitFor(() =>
        expect(canvasElement.querySelectorAll('.react-flow__edge')).toHaveLength(10),
      );
    }
  },
};

export const LoopControlFlow: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, implementation, press, open, edge } = controls(canvasElement);
    await implementation();
    await open(service.loop);
    const result = 'Return processed, skipped, dry run';
    const selection = 'Select operation type';
    const expectLinks = async (...labels: string[]) => {
      for (const label of labels)
        await waitFor(() => expect(edge(label), label).toBeInTheDocument());
    };
    const path = (label: string) => {
      const line = edge(label)?.querySelector<SVGPathElement>('.react-flow__edge-path');
      if (!line) throw Error('Missing path for ' + label);
      return line;
    };
    const expectLoopEntry = async (skip: string) => {
      const entry = path('Next item from ' + service.loop + ' to Find task');
      const start = entry.getPointAtLength(0);
      const repeat = path('Repeat from Increment processed count to ' + service.loop);
      const continued = path('Continue from ' + skip + ' to ' + service.loop);
      for (const line of [repeat, continued]) {
        const end = line.getPointAtLength(line.getTotalLength());
        const approach = line.getPointAtLength(line.getTotalLength() - 12);
        // Both arrowheads meet the same handle, horizontally from opposite sides.
        await expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(8);
        await expect(approach.y).toBeCloseTo(end.y);
        if (line === repeat) await expect(approach.x).toBeLessThan(start.x);
        else await expect(approach.x).toBeGreaterThan(start.x);
      }
      const exit = path('Done from ' + service.loop + ' to ' + service.after);
      await expect(exit.getPointAtLength(0).y).toBeGreaterThan(repeat.getPointAtLength(0).y);
    };
    await expectLinks(
      'Next item from ' + service.loop + ' to Find task',
      'Yes from ' + service.guard + ' to Increment skipped · Continue',
      'Continue from Increment skipped · Continue to ' + service.loop,
      'No from ' + service.guard + ' to ' + selection,
      'Next from ' + selection + ' to Call changedTasks.set',
      'Repeat from Increment processed count to ' + service.loop,
      'Done from ' + service.loop + ' to ' + service.after,
      'Yes from ' + service.after + ' to Call saveAll',
      'No from ' + service.after + ' to ' + result,
    );
    await expectLoopEntry('Increment skipped · Continue');
    const header = canvas.getByRole('button', { name: 'Collapse ' + service.loop });
    const body = header.closest('[data-node-id]')?.querySelector('[data-slot="loop-body"]');
    if (!body) throw Error('Missing expanded loop background');
    await expect(body).toBeVisible();
    await expect(getComputedStyle(body).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    await open(service.guard, selection);
    await expectLinks(
      'Yes from ' + service.guard + ' to Increment skipped',
      'Next from Increment skipped to Continue to next iteration',
      'Continue from Continue to next iteration to ' + service.loop,
      'No from ' + service.guard + ' to ' + selection,
      'COMPLETE from ' + selection + ' to Complete task',
      'REOPEN from ' + selection + ' to Reopen task',
      'Unmatched from ' + selection + ' to Call changedTasks.set',
      'Next from Complete task to Call changedTasks.set',
      'Next from Reopen task to Call changedTasks.set',
      'Yes from ' + service.after + ' to Call saveAll',
      'No from ' + service.after + ' to ' + result,
      'Next from Call saveAll to ' + result,
    );
    await expectLoopEntry('Continue to next iteration');
    await expect(edge('Next from Continue to next iteration to ' + selection)).toBeNull();
    await expect(edge('Next from Complete task to Reopen task')).toBeNull();
    await expect(edge('Next from ' + selection + ' to Call changedTasks.set')).toBeNull();
    await press('Collapse ' + service.loop);
    await expect(body).not.toBeInTheDocument();
    await expect(canvas.queryByText('Unmatched')).toBeNull();
    await expectLinks(
      'Done from ' + service.loop + ' to ' + service.after,
      'Next from Call saveAll to ' + result,
    );
    await open(service.loop);
    await expectLinks(
      'REOPEN from ' + selection + ' to Reopen task',
      'Continue from Continue to next iteration to ' + service.loop,
    );
    await expectLoopEntry('Continue to next iteration');
  },
};

export const ClientAndSessionFlow: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { open, edge, press, code } = controls(canvasElement);
    await open('Frontend', 'Create a task', 'Authentication', 'Resolve session');
    await waitFor(() =>
      expect(edge('Yes from response.ok check failed? to Throw Error')).toBeInTheDocument(),
    );
    await expect(edge('No from response.ok check failed? to Function exit')).toBeInTheDocument();
    await expect(edge('Yes from Token check failed? to Return undefined')).toBeInTheDocument();
    await expect(edge('No from Token check failed? to Initialize session')).toBeInTheDocument();
    await open('Check project access');
    await expect(
      edge('Next from Initialize membership to Return comparison result'),
    ).toBeInTheDocument();
    await press('Inspect source for Return comparison result');
    await code('return membership?.can_edit === 1;');
    await press('Close inspector');
    await press('Inspect source for Throw Error');
    await code("throw new Error('Could not create task');");
    await press('Close inspector');
    await press('Inspect source for Return undefined');
    await code('return undefined;');
  },
};

export const MismatchedScene: Story = {
  tags: ['!dev'],
  render: () => {
    // Same continue statement and evidence, but from the scene that hid the single invocation.
    const unrelated = mapResponses.find(
      (response) =>
        response.sceneId === service.decision.closed.sceneId &&
        response.selection.id === service.transferId &&
        response.data.excerpt === 'continue;',
    );
    if (!unrelated || unrelated.sceneId === service.decision.open.sceneId)
      throw Error('Missing alternate scene');

    return <Example read={async () => unrelated} />;
  },
  play: async ({ canvasElement }) => {
    const { canvas, press, open, implementation } = controls(canvasElement);
    await implementation();
    await open(service.loop, service.guard);
    await press('Inspect source for Continue to next iteration');
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load the source.');
    await expect(canvas.queryByText('Verified excerpt')).toBeNull();
    await expect(canvas.queryByText('continue;')).toBeNull();
  },
};
