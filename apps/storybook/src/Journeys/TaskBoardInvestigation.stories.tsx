import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { branches } from '../../fixtures/taskboard/investigation';
import { Investigation } from './taskboard-investigation';

const meta = {
  title: 'Narys/Journeys/TaskBoard investigation',
  component: Investigation,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Investigation>;
export default meta;
type Story = StoryObj<typeof meta>;

async function expectInPanel(canvasElement: HTMLElement, element: HTMLElement) {
  const panel = within(canvasElement).getByRole('complementary', { name: 'Selection' });
  const bounds = panel.getBoundingClientRect();
  const control = element.getBoundingClientRect();
  await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  await expect(control.top).toBeGreaterThanOrEqual(bounds.top);
  await expect(control.bottom).toBeLessThanOrEqual(bounds.bottom);
}

export const BranchNavigation: Story = {
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(await view.findByRole('heading', { name: 'Follow a branch' })).toBeVisible();
    await expect(await view.findByRole('button', { name: 'Collapse Backend' })).toBeVisible();
    await expect(
      await view.findByRole('button', { name: 'Collapse Select operation type' }),
    ).toBeVisible();
    await view.findByLabelText('Break from Reopen task to Call changedTasks.set');
    for (const name of ['Highlight COMPLETE', 'Highlight REOPEN', 'Highlight No match'])
      await expect(await view.findByRole('button', { name })).toBeVisible();
    const inspector = within(view.getByRole('complementary', { name: 'Selection' }));
    await expect(inspector.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
      ['Switch expression', 'Values1', 'Workflow lineage', 'SourceLines 74–81'],
    );
    await view.findByText('Lines 74–81');
  },
};

export const PreviewStructure: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    const camera = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await press('Workflow overview');
    await button('Preview 2 decisions for Retrieve project tasks');
    await button('Preview 3 decisions for Create task');
    await press('Preview 3 decisions for Apply task operations');
    const list = await view.findByRole('region', { name: 'Control structure' });
    await expect(within(list).getAllByRole('button')).toHaveLength(3);
    await expect(list).not.toHaveTextContent('Select operation type');
    await userEvent.keyboard('{Escape}');
    const summary = await button('Preview 1 loop, 1 switch in execute for Apply task operations');
    summary.focus();
    const before = camera();
    await userEvent.keyboard('{Enter}');
    const reveal = await button('Reveal on canvas');
    await expect(reveal).toHaveFocus();
    await expectInPanel(canvasElement, reveal);
    await expect(camera()).toBe(before);
    await expect(view.queryByRole('button', { name: 'Collapse Apply task operations' })).toBeNull();
    await expect(view.getByRole('button', { name: 'Workflow lineage' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const trail = view.getByRole('list', { name: 'Lineage' });
    await expect(
      within(trail)
        .getAllByRole('listitem')
        .map((n) => n.textContent),
    ).toEqual([
      'PATCH · Apply task operations',
      'Calls execute',
      'Loop · For each operation',
      'Switch · operation.type',
    ]);
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await userEvent.keyboard('{Enter}');
    await button('Collapse For each operation');
    await button('Collapse Select operation type');
    await expect(await button('Workflow lineage')).toHaveAttribute('aria-expanded', 'false');
    await expect(await button('Expand Create task')).toBeVisible();
    await press('Highlight COMPLETE');
    await view.findByRole('heading', { name: 'Select operation type' });
    await press('Source Complete task Line 76');
    await view.findByText('Line 76');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'task.complete()',
    );
    await press('Highlight REOPEN');
    await expect(view.queryByText('Line 76')).toBeNull();
    await expect(await button('Source Reopen task Line 79')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await press('Back to preview');
    await expect(await button('Reveal on canvas')).toHaveFocus();
    await waitFor(() => expect(camera()).toBe(before));
    await press('Loop · For each operation');
    await button('Expand For each operation');
    await button('Workflow lineage');
    await expect(view.queryByRole('button', { name: 'Expand Select operation type' })).toBeNull();
    await press('Back to preview');
    await expect(await button('Reveal on canvas')).toHaveFocus();
    await press('Close inspector');
    await press('Expand Apply task operations');
    await button('Preview 2 decisions · 1 loop · 1 switch for Call apply.execute');
    await press('Expand Call apply.execute');
    await button('Preview 1 decision · 1 switch for For each operation');
    await press('Expand For each operation');
    await button('Preview 2 cases · 3 outcomes for Select operation type');
  },
};

export const ExpressionChecks: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    const checks = async (count: number) => {
      const toggle = await button('Expression checks');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(toggle);
      const list = await view.findByRole('region', { name: 'Expression checks' });
      await expect(within(list).getAllByRole('button')).toHaveLength(count);
      return within(list);
    };
    await press('Preview 1 decision for resolveSession');
    await view.findByRole('heading', { name: 'Token check failed?' });
    await expect(view.queryByRole('region', { name: 'Possible outcomes' })).toBeNull();
    await expect(await view.findByRole('region', { name: 'Condition' })).toHaveTextContent(
      '!token',
    );
    await button('Reveal on canvas');
    await press('Close inspector');
    await expect(view.queryByRole('button', { name: /^Preview .* for mayEdit$/u })).toBeNull();
    await press('Inspect source for resolveSession');
    const operation = await checks(4);
    await expect(operation.getByText('Initialize token')).toBeVisible();
    await expect(operation.getByText('Return conditional result')).toBeVisible();
    await press('Expand resolveSession');
    const label = 'Inspect decision Token check failed?';
    const select = await button(label);
    const token = select.closest('.react-flow__node');
    if (!token) throw Error('Missing decision');
    await expect(token.querySelector('[aria-expanded]')).toBeNull();
    await expect(token).not.toHaveTextContent('2 outcomes');
    await expect(view.queryByRole('button', { name: /Preview .*actions?/u })).toBeNull();
    const before = token.getBoundingClientRect();
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: label, action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    await expect(await button('Highlight Yes')).toHaveAttribute('aria-pressed', 'false');
    await expect(await button('Highlight No')).toHaveAttribute('aria-pressed', 'false');
    await expect(token.getBoundingClientRect().height).toBe(before.height);
    await expect(view.queryByRole('button', { name: 'Show branches' })).toBeNull();
    await expect(token).not.toHaveTextContent('!token');
    await expect(await view.findByRole('region', { name: 'Condition' })).toHaveTextContent(
      '!token',
    );
    await press('Highlight Yes');
    await expect(await button('Highlight Yes')).toHaveAttribute('aria-pressed', 'true');
    await expect(await button('Highlight No')).toHaveAttribute('aria-pressed', 'false');
    await press('Close inspector');
    await expect(select).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(await button('Values 1')).toHaveFocus();
    await press('Close inspector');
    await press('Inspect Initialize token');
    const cookie = await checks(2);
    await expect(cookie.getAllByRole('button', { name: /auth.ts:7/u })).toHaveLength(2);
    await press('Inspect Initialize session');
    await expect(view.queryByRole('button', { name: 'Expression checks' })).toBeNull();
    await press('Inspect Return conditional result');
    const identity = await checks(2);
    const condition = identity.getByRole('button', { name: /typeof session/u });
    condition.focus();
    await userEvent.keyboard('{Enter}');
    const lineage = await view.findByRole('list', { name: 'Lineage' });
    await expect(
      within(lineage)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'resolveSession',
      'Return conditional result',
      "Check · typeof session?.user_id === 'string'",
    ]);
    await expect(view.queryByRole('button', { name: 'Reveal on canvas' })).toBeNull();
    await press(/^Source .*Line/u);
    await view.findByText('Line 12');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'typeof session',
    );
    await press('Back to checks');
    await expect(await button(/typeof session/u)).toHaveFocus();
    await press('Inspect source for mayEdit');
    await button('Show callers');
    const access = await checks(1);
    await userEvent.click(access.getByRole('button', { name: /membership/u }));
    await expect(view.queryByRole('button', { name: 'Reveal on canvas' })).toBeNull();
    await expect(view.queryByRole('heading', { name: /Outcomes/u })).toBeNull();
    await expect(view.getByRole('list', { name: 'Lineage' })).toHaveTextContent('membership');
    await press(/^Source .*Line/u);
    await expect(await view.findByText('Line 19')).toBeVisible();
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent('membership');
  },
};

export const InlineSwitch: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    const node = async (name: string) => (await button(name)).closest('.react-flow__node');
    const selected = () =>
      Array.from(canvasElement.querySelectorAll('.react-flow__edge.selected'), (el) =>
        el.getAttribute('aria-label'),
      ).sort();
    const common = [
      'Next from Call changedTasks.set to Increment processed count',
      'Repeat from Increment processed count to For each operation',
    ];
    const flow = canvasElement.querySelector('.react-flow');
    const camera = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await button('Highlight COMPLETE');
    const zoom = view.getByLabelText('Zoom level').textContent;
    await press('Zoom in');
    await waitFor(() => expect(view.getByLabelText('Zoom level').textContent).not.toBe(zoom));
    const before = camera();
    await press('Highlight COMPLETE');
    await view.findByText('Line 76');
    await expect(selected()).toEqual(
      [
        ...common,
        'COMPLETE from Select operation type to Complete task',
        'Break from Complete task to Call changedTasks.set',
      ].sort(),
    );
    await expect(await node('Inspect Complete task')).toHaveClass('ring-action');
    await expect(await node('Inspect Call changedTasks.set')).toHaveClass('ring-action');
    await expect(await node('Inspect Reopen task')).toHaveClass('text-muted-foreground');
    await expect(await node('Collapse Database')).toHaveClass('text-muted-foreground');
    await expect(await node('Collapse For each operation')).not.toHaveClass(
      'text-muted-foreground',
    );
    await expect(camera()).toBe(before);
    await press('Inspect Call changedTasks.set');
    await expect(await button('Inspect Call changedTasks.set')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(await button('Inspect switch Select operation type')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await view.findByText('Line 83');
    await expect(await button('Highlight COMPLETE')).toHaveAttribute('aria-pressed', 'true');
    await expect(await button('Highlight No match')).toHaveAttribute('aria-pressed', 'false');
    await press('Highlight REOPEN');
    await view.findByText('Line 79');
    await expect(selected()).toEqual(
      [
        ...common,
        'REOPEN from Select operation type to Reopen task',
        'Break from Reopen task to Call changedTasks.set',
      ].sort(),
    );
    await expect(await node('Inspect Complete task')).toHaveClass('text-muted-foreground');
    await press('Highlight No match');
    await view.findByText('Line 83');
    await expect(selected()).toEqual(
      [...common, 'No match from Select operation type to Call changedTasks.set'].sort(),
    );
    await userEvent.keyboard('{Escape}');
    await expect(selected()).toEqual([]);
    await expect(camera()).toBe(before);
    await expect(await node('Inspect Reopen task')).not.toHaveClass('text-muted-foreground');
    await expect(canvasElement.querySelector('.react-flow')).toBe(flow);
    await press('Collapse Select operation type');
    await expect(view.queryByRole('button', { name: 'Inspect Complete task' })).toBeNull();
    await expect(await button('Collapse Backend')).toBeVisible();
    await expect(camera()).toBe(before);
    await expect(await button('Inspect switch Select operation type')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await press('Close inspector');
    await press('Expand Task missing or cannot apply?');
    await expect(view.queryByRole('complementary', { name: 'Selection' })).toBeNull();
    await press('Inspect decision Task missing or cannot apply?');
    await press('Highlight Yes');
    await expect(camera()).toBe(before);
    await expect(
      await button(/^Highlight Continue from Continue to next iteration/u),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(await node('Expand Select operation type')).toHaveClass('text-muted-foreground');
    await press('Highlight No');
    await press('Inspect switch Select operation type');
    await expect(await button('Expand Select operation type')).toBeVisible();
    await press('Expand Select operation type');
    await expect(await button('Highlight COMPLETE')).toBeVisible();
    await press('Collapse Select operation type');
    await expect(await button('Expand Select operation type')).toHaveFocus();
    await expect(camera()).toBe(before);
    await press('Collapse For each operation');
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(camera()).toBe(before);
  },
};

export const LocalOrigins: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    const camera = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await press('Inspect decision Task missing or cannot apply?');
    const before = camera();
    await press('Values 2');
    const task = await button('Show origin of task');
    task.focus();
    await userEvent.keyboard('{Enter}');
    const origin = await view.findByRole('region', { name: 'Value origin' });
    await expect(
      within(origin)
        .getAllByRole('listitem')
        .map((n) => n.querySelector('code')?.textContent),
    ).toEqual(['tasks', 'task', 'task']);
    await expect(origin).toHaveTextContent('findByProjectId');
    await expect(origin).toHaveTextContent('tasks.find');
    await expect((await button('Inspect Find task')).closest('.react-flow__node')).toHaveClass(
      'ring-action',
    );
    await press(/^Inspect task Initializer tasks\.ts:68/u);
    const inspector = await view.findByRole('region', { name: 'Inspector' });
    await expect(inspector).toHaveTextContent('candidate.id === operation.taskId');
    await userEvent.keyboard('{Escape}');
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(await button(/^Inspect task Initializer tasks\.ts:68/u)).toHaveFocus();
    await press('Show origin of operation.type');
    const field = await view.findByRole('region', { name: 'Value origin' });
    await expect(field).toHaveTextContent('command.operations');
    await expect(field).not.toHaveTextContent('tasks.find');
    await expect((await button('Inspect Find task')).closest('.react-flow__node')).not.toHaveClass(
      'ring-action',
    );
    await press(/^Inspect command Parameter tasks\.ts:61/u);
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'execute(command: TaskCommand)',
    );
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Escape}');
    await expect(view.queryByRole('region', { name: 'Value origin' })).toBeNull();
    await expect(await button('Show origin of operation.type')).toHaveFocus();
    await expect(camera()).toBe(before);
    await press('Highlight No');
    await press('Show origin of task');
    await expect(await button('Highlight No')).toHaveAttribute('aria-pressed', 'true');
    await press('Inspect decision Anything processed and dry run off?');
    await expect(view.queryByRole('region', { name: 'Value origin' })).toBeNull();
    await expect(await button('Values 2')).toHaveAttribute('aria-expanded', 'false');
    await press('Values 2');
    await press('Show origin of processed');
    const count = await view.findByRole('region', { name: 'Value origin' });
    await expect(count).toHaveTextContent('processed = 0');
    await expect(count).toHaveTextContent('processed++');
    await expect(count).toHaveTextContent('Loop exit');
    await expect(count).toHaveTextContent('processed > 0');
    await expect(count).toHaveTextContent('continue');
    await expect(count).not.toHaveTextContent('skipped++');
    await expect(
      (await button('Inspect Increment processed count')).closest('.react-flow__node'),
    ).toHaveClass('ring-action');
    for (const label of [
      'Repeat from Increment processed count to For each operation',
      'Done from For each operation to Anything processed and dry run off?',
    ])
      await expect(view.getByLabelText(label)).toHaveClass('selected');
    await expect(
      view.getByLabelText('Continue from Increment skipped · Continue to For each operation'),
    ).not.toHaveClass('selected');
    const write = await button(/^Inspect processed\+\+ Increment tasks\.ts:84/u);
    write.focus();
    await userEvent.keyboard('{Enter}');
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'processed++',
    );
    await userEvent.keyboard('{Escape}');
    await expect(write).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect(await button('Show origin of processed')).toHaveFocus();
    await expect(
      view.getByLabelText('Done from For each operation to Anything processed and dry run off?'),
    ).not.toHaveClass('selected');
    await expect(camera()).toBe(before);
  },
};

export const DirectBranchLabels: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    const node = async (name: string) => (await button(name)).closest('.react-flow__node');
    const camera = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await press('Close inspector');
    await press('Expand Task missing or cannot apply?');
    await expect(view.queryByRole('complementary', { name: 'Selection' })).toBeNull();
    const before = camera();
    const yes = await button(/^Highlight Yes from Task missing or cannot apply/u);
    await userEvent.click(yes);
    await expect(yes).toHaveAttribute('aria-pressed', 'true');
    await expect(yes).toHaveAttribute('aria-expanded', 'true');
    const reasons = within(view.getByRole('list', { name: 'Paths for Yes' })).getAllByRole(
      'button',
    );
    await expect(reasons[0]).toHaveAccessibleName('Task missing Next check skipped');
    await expect(reasons[1]).toHaveAccessibleName('Cannot apply Task present');
    await expect(reasons[0]).toHaveAccessibleDescription(/!task is true/u);
    await expect(reasons[1]).toHaveAccessibleDescription(
      /!task is false.*!task.canApply\(operation.type\) is true/u,
    );
    await expect(view.queryByRole('region', { name: 'Possible paths' })).toBeNull();
    await expect(view.queryByRole('region', { name: 'Path conditions' })).toBeNull();
    await expect(await node('Inspect Increment skipped')).toHaveClass('ring-action');
    await expect(await node('Inspect Continue to next iteration')).toHaveClass('ring-action');
    await expect(await node('Inspect switch Select operation type')).toHaveClass(
      'text-muted-foreground',
    );
    await expect(await view.findByRole('region', { name: 'Condition' })).toHaveTextContent(
      '!task || !task.canApply(operation.type)',
    );
    await expect(await button(/Source .*Line 70/u)).toBeVisible();

    // Switch directly between different owners while a path is highlighted.
    await press(/^Highlight REOPEN from Select operation type/u);
    await view.findByText('Line 79');
    await expect(await node('Inspect Reopen task')).toHaveClass('ring-action');
    await expect(await node('Inspect Increment skipped')).not.toHaveClass('ring-action');
    const no = await button(/^Highlight No from Task missing or cannot apply/u);
    no.focus({ preventScroll: true });
    const focused = camera();
    await userEvent.keyboard('{Enter}');
    await expect(await button('Highlight No')).toHaveAttribute('aria-pressed', 'true');
    await expect(no).toHaveFocus();
    await expect(view.queryByRole('list', { name: 'Workflow steps' })).toBeNull();
    await expectInPanel(canvasElement, await button('Values 2'));
    await expect(await button('Source Select operation type Lines 74–81')).toBeVisible();
    await expect(await node('Inspect switch Select operation type')).toHaveClass('ring-action');
    await expect(await node('Inspect Reopen task')).toHaveClass('text-muted-foreground');
    await expect(camera()).toBe(focused);
    await press('Close inspector');
    await expect(no).toHaveFocus();
    await expect(await button('Collapse Task missing or cannot apply?')).toBeVisible();
    await expect(await button('Collapse Select operation type')).toBeVisible();
    await expect(before).toBe(focused);
  },
};

export const DirectConnectionLabel: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const pane = canvasElement.querySelector<HTMLElement>('.react-flow__pane');
    if (!pane) throw Error('Missing canvas');
    await userEvent.click(await button(/^Highlight Break from Reopen task/u));
    await view.findByText('Line 79');
    await expect(await button('Highlight REOPEN')).toHaveAttribute('aria-pressed', 'true');
    const next = await button(/^Highlight Next item from For each operation/u);
    await userEvent.click(next);
    await expect(view.queryByRole('complementary', { name: 'Selection' })).toBeNull();
    await expect(next).toHaveAttribute('aria-pressed', 'true');
    await expect((await button('Inspect Find task')).closest('.react-flow__node')).toHaveClass(
      'ring-action',
    );
    await expect((await button('Inspect Reopen task')).closest('.react-flow__node')).toHaveClass(
      'text-muted-foreground',
    );
    await expect(canvasElement.querySelectorAll('.react-flow__edge.selected')).toHaveLength(1);
    await userEvent.click(pane);
    await expect(next).toHaveAttribute('aria-pressed', 'false');
    await expect(canvasElement.querySelector('.react-flow__edge.selected')).toBeNull();
  },
};

export const NodeSurface: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const label = 'For each operation';
    await userEvent.click(await button('Collapse ' + label));
    const toggle = await button('Expand ' + label);
    const select = await button('Inspect source for ' + label);
    const node = toggle.closest<HTMLElement>('[data-node-id]');
    if (!node) throw Error('Missing loop node');
    await expect(select.offsetWidth).toBe(node.offsetWidth);
    await expect(select.offsetHeight).toBe(node.offsetHeight);
    const checkChevron = async () => {
      const icon = toggle.querySelector('svg');
      if (!icon) throw Error('Missing loop chevron');
      await expect(getComputedStyle(icon).width).toBe('16px');
      await expect(toggle.offsetWidth).toBe(44);
      await expect(toggle.offsetHeight).toBe(44);
      await expect(node.offsetWidth - toggle.offsetLeft - toggle.offsetWidth).toBe(2);
      await expect(getComputedStyle(toggle).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    };
    await checkChevron();
    await expect(node.querySelector('.lucide-file-code')).toBeNull();
    await userEvent.click(select);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    await expect(node).toHaveAttribute('data-selected', 'true');
    await view.findByText('Lines 67–85');
    const panel = within(view.getByRole('complementary', { name: 'Selection' }));
    await expect(panel.getAllByRole('heading', { level: 3 }).map((row) => row.textContent)).toEqual(
      ['Workflow lineage', 'Source'],
    );
    await expect(panel.getAllByRole('button', { name: /^Close/u })).toHaveLength(1);
    await userEvent.click(await button('Source'));
    await expect(panel.queryByText('Verified excerpt')).toBeNull();
    await userEvent.click(await button('Inspect loop at tasks.ts:67'));
    await expect(await panel.findByText('Lines 67–85')).toBeVisible();
    await waitFor(() => expect(panel.getByRole('button', { name: 'Source' })).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await expect(select).toHaveFocus();
    await userEvent.click(toggle);
    await button('Collapse Select operation type');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await checkChevron();
    await expect(select).toHaveAttribute('aria-pressed', 'false');
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    select.focus();
    await userEvent.keyboard(' ');
    await view.findByText('Lines 67–85');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(await button('Inspect Find task'));
    await expect(node).toHaveAttribute('data-selected', 'false');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(await button('Inspect Increment processed count'));
    const action = within(view.getByRole('complementary', { name: 'Selection' }));
    await expect(await action.findByText('Line 84')).toBeVisible();
    await expect(
      action.getAllByRole('heading', { level: 3 }).map((row) => row.textContent),
    ).toEqual(['Source']);
    await expect(action.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'processed++',
    );
  },
};

export const ClearCanvasSelection: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const pane = canvasElement.querySelector<HTMLElement>('.react-flow__pane');
    const viewport = canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
    if (!pane || !viewport) throw Error('Missing canvas');
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await userEvent.click(await button('Highlight COMPLETE'));
    await userEvent.click(await button('Inspect Call changedTasks.set'));
    await view.findByText('Line 83');
    await expect(canvasElement.querySelector('.react-flow__edge.selected')).toBeInTheDocument();
    const before = viewport.style.transform;
    await userEvent.click(pane);
    await expect(view.queryByRole('complementary', { name: 'Selection' })).toBeNull();
    await expect(
      canvasElement.querySelector('[data-selected=true], .react-flow__edge.selected'),
    ).toBeNull();
    await expect(await button('Collapse Select operation type')).toBeVisible();
    await expect(viewport.style.transform).toBe(before);

    const loop = await button('Inspect source for For each operation');
    await userEvent.click(loop);
    await userEvent.click(await view.findByText('Lines 67–85'));
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(pane);
    await expect(loop).toHaveAttribute('aria-pressed', 'false');
    await expect(view.queryByRole('complementary', { name: 'Selection' })).toBeNull();
    await expect(viewport.style.transform).toBe(before);
  },
};

export const StableBranchViewport: Story = {
  tags: ['!dev'],
  args: { branch: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const header = await button('Collapse Select operation type');
    const viewport = canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
    if (!viewport) throw Error('Missing canvas');
    const initial = viewport.style.transform;
    await userEvent.click(await button('Zoom in'));
    await waitFor(() => expect(viewport.style.transform).not.toBe(initial));
    const camera = viewport.style.transform;
    const node = header.closest<HTMLElement>('[data-node-id]');
    if (!node) throw Error('Missing switch node');
    const { top, left } = node.getBoundingClientRect();
    const check = async () => {
      // Wait for the inspector resize and the following paint.
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
      await expect(viewport.style.transform).toBe(camera);
      await expect(node.getBoundingClientRect().top).toBeCloseTo(top, 0);
      await expect(node.getBoundingClientRect().left).toBeCloseTo(left, 0);
      await expect(node.offsetWidth - header.offsetLeft - header.offsetWidth).toBe(2);
    };
    await userEvent.click(header);
    await button('Expand Select operation type');
    await check();
    await userEvent.keyboard('{Enter}');
    await button('Highlight COMPLETE');
    await check();
    await userEvent.click(await button('Reset'));
    await waitFor(() => expect(viewport.style.transform).toBe(initial));
  },
};

export const NextChoice: Story = {
  tags: ['!dev'],
  args: { isolated: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string | RegExp) =>
      userEvent.click(await view.findByRole('button', { name }));
    const select = async (name: RegExp) => {
      await userEvent.click(await view.findByLabelText('Decision or switch'));
      await userEvent.click(
        await within(canvasElement.ownerDocument.body).findByRole('option', { name }),
      );
    };
    await select(/execute · tasks.ts:69/u);
    await press(/^Highlight Yes from/u);
    await view.findByText('Line 70');
    await expect(view.queryByRole('heading', { name: /Outcomes/u })).toBeNull();
    await press(/^Highlight No from/u);
    await view.findByText('Lines 74–81');
    await select(/execute · tasks.ts:74/u);
    await press(/^Highlight 'REOPEN' from/u);
    await view.findByText('Line 79');
    await press('Reset');
    await select(/POST · route.ts:50/u);
    await press(/^Highlight Yes from/u);
    await press(/^Source .*Line 57/u);
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'status: 400',
    );
    await press(/^Highlight No from/u);
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await press(/^Source .*Line 58/u);
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'tasks.create',
    );
    const validation = [...branches.entries.values()].find(
      (b) => b.result.ownerName === 'POST' && b.root.binding.startLine === 50,
    );
    const invalid = validation?.paths.filter((p) => p.destination?.binding.startLine === 57);
    await expect(invalid).toHaveLength(5);
    await expect(
      invalid?.every((p) => p.trace.every((t) => !t.evidence.excerpt.includes('tasks.create'))),
    ).toBe(true);
    const valid = validation?.paths.find((p) => p.destination?.binding.startLine === 58);
    await expect(valid?.guards.map((g) => [g.guardExpression, g.transitionKind])).toEqual([
      ["typeof input !== 'object'", 'false'],
      ['input === null', 'false'],
      ["!('title' in input)", 'false'],
      ["typeof input.title !== 'string'", 'false'],
      ['!input.title.trim()', 'false'],
    ]);
  },
};

export const FollowBranches: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    await press('Show callers');
    await press('Inspect PATCH call');
    await press('Open PATCH');
    await press('Expand For each operation');
    const select = await button('Inspect switch Select operation type');
    select.focus();
    await userEvent.keyboard('{Enter}');
    await expect(await button('Values 1')).toHaveFocus();
    await expect(view.getByText('Expand the switch to see its steps on the canvas.')).toBeVisible();
    const expand = await button('Expand Select operation type');
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expect(view.queryByRole('button', { name: 'Inspect Complete task' })).toBeNull();
    await expect(view.queryByRole('button', { name: 'Highlight No match' })).toBeNull();
    await userEvent.click(expand);
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    await expect(expand).toHaveFocus();
    await press('Highlight COMPLETE');
    await view.findByText('Line 76');
    await expect(await button(/^Highlight Break from Complete task/u)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(view.queryByText('Line 79')).toBeNull();
    await press('Inspect Call changedTasks.set');
    await view.findByText('Line 83');
    await userEvent.keyboard('{Escape}');
    await press('Inspect Reopen task');
    await expect(await button('Inspect Reopen task')).toHaveAttribute('aria-pressed', 'true');
    await view.findByText('Line 79');
    await expect(view.queryByRole('button', { name: /Error handling/u })).toBeNull();
    await press('Highlight No match');
    await view.findByText('Line 83');
    await expect(await button(/^Highlight Break from Reopen task/u)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(view.queryByRole('button', { name: 'Back to PATCH' })).toBeNull();
    await press('Collapse Select operation type');
    await expect(await button('Expand Select operation type')).toHaveFocus();
    await expect(await button('Collapse For each operation')).toBeVisible();
    await press('Inspect decision Anything processed and dry run off?');
    const save = (await button('Inspect decision Anything processed and dry run off?')).closest(
      '.react-flow__node',
    );
    await expect(
      view.queryByRole('button', { name: /^(Expand|Collapse) Anything processed/u }),
    ).toBeNull();
    await expect(save).not.toHaveTextContent('2 outcomes');
    await expect(save).not.toHaveTextContent('processed > 0');
    const condition = await view.findByRole('region', { name: 'Condition' });
    await expect(condition).toHaveTextContent('processed > 0 && !command.dryRun');
    await expect(within(condition).queryByRole('button')).toBeNull();
    const valuesSection = await button('Values 2');
    await userEvent.click(valuesSection);
    const values = view.getByRole('list', { name: 'References' });
    await expect(
      within(values)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['processed', 'command.dryRun']);
    await expect(view.queryByRole('heading', { name: /Outcomes/u })).toBeNull();
    const lineage = await button('Workflow lineage');
    await expect(lineage).toHaveAttribute('aria-expanded', 'false');
    const source = await button('Source Lines 87–89');
    for (const [a, b] of [
      [condition, valuesSection],
      [valuesSection, values],
      [values, lineage],
      [lineage, source],
    ]) {
      await expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    const skip = await button('Highlight No');
    skip.focus();
    await userEvent.keyboard('{Enter}');
    await expect(skip).toHaveFocus();
    await expect(skip).toHaveAttribute('aria-pressed', 'true');
    await expect((await button('Inspect Call saveAll')).closest('.react-flow__node')).toHaveClass(
      'text-muted-foreground',
    );
    await expect(view.queryByRole('region', { name: 'Possible paths' })).toBeNull();
    await expect(valuesSection).toHaveAttribute('aria-expanded', 'true');
    await press('Highlight Yes');
    await expect(skip).toHaveAttribute('aria-pressed', 'false');
    await view.findByText('Line 88');
    await press(/^Source .*Line/u);
    await view.findByText('Line 88');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'this.repository.saveAll',
    );
  },
};

export const WorkflowAccess: Story = {
  args: { workflow: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(await view.findByRole('heading', { name: 'Data access · PATCH' })).toBeVisible();
    await expect(await view.findByRole('button', { name: 'tasks UPDATE' })).toBeVisible();
  },
};

export const TraceWorkflow: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    await press('Show callers');
    await press('Inspect PATCH call');
    await press('Open PATCH');
    const show = await button('Show data access');
    show.focus();
    await userEvent.keyboard('{Enter}');
    await view.findByRole('heading', { name: 'Data access · PATCH' });
    await expect(view.queryByRole('button', { name: 'tasks INSERT' })).toBeNull();
    await press('tasks UPDATE');
    await view.findByText('Line 38');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'UPDATE tasks SET completed',
    );
    await expect(await view.findByText('!command.dryRun')).toBeVisible();
    await expect(await view.findByText('processed > 0')).toBeVisible();
    await press('saveAll database.ts:43');
    await view.findByText('Line 43');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent('update.run');
    await press('execute tasks.ts:88');
    await view.findByText('Line 88');
    await press('PATCH route.ts:71');
    await view.findByText('Line 71');
    await userEvent.keyboard('{Escape}');
    await press('sessions SELECT');
    await view.findByText('Line 10');
    await press('Back to PATCH');
    await expect(await button('Show data access')).toHaveFocus();
    await press('Back to callers of mayEdit');
    await press('Inspect POST call');
    await press('Open POST');
    await press('Show data access');
    await press('tasks INSERT');
    await view.findByText('Line 31');
    await expect(view.queryByText('Line 38')).toBeNull();
    await press('All data access');
    await expect(view.queryByRole('button', { name: 'tasks UPDATE' })).toBeNull();
    await expect(view.queryByRole('button', { name: 'tasks SELECT' })).toBeNull();
    await press('Reset');
    await press('Expand Backend');
    await press('Inspect source for Retrieve project tasks');
    await press('Show data access');
    await view.findByRole('heading', { name: 'Data access · GET' });
    await expect(await view.findByText('No known writes in this selection.')).toBeVisible();
    await press('tasks SELECT');
    await view.findByText('Line 20');
    await press('Back to system');
    await expect(await button('Collapse Backend')).toBeVisible();
    await expect(await button('Show data access')).toBeVisible();
  },
};

export const ChangeProjectAccess: Story = {
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(await view.findByText('Show callers')).toBeVisible();
    await expect(await view.findByText('Lines 15–20')).toBeVisible();
  },
};

export const HighlightInPlace: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    const node = async (name: string) => (await button(name)).closest('.react-flow__node');
    const position = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    await view.findByText('Lines 15–20');
    await press('Zoom in');
    const highlight = await button('Highlight on map');
    highlight.focus();
    const before = position();
    await userEvent.keyboard('{Enter}');
    await view.findByText('3 direct callers of mayEdit · 3 call sites');
    await expect(await view.findByText('3 calls')).toBeVisible();
    await expect(await node('Expand Backend')).toHaveClass('ring-action');
    await expect(await node('Expand Frontend')).toHaveClass('text-muted-foreground');
    await expect(await node('Expand Database')).toHaveClass('text-muted-foreground');
    await expect(await node('Inspect source for resolveSession')).toHaveClass(
      'text-muted-foreground',
    );
    await expect(await node('Inspect source for mayEdit')).not.toHaveClass('text-muted-foreground');
    await expect(position()).toEqual(before);
    await press('PATCH route.ts:69');
    await view.findByText('Line 69');
    await press('Inspect exact call');
    const inspector = view.getByRole('region', { name: 'Inspector' });
    await waitFor(() => expect(inspector).toHaveTextContent('access.mayEdit(user, projectId)'));
    await expect(inspector).not.toHaveTextContent('403');
    await press('Show callers');
    await view.findByText('Line 69');
    await press('Back to system');
    await view.findByText('Line 69');
    await waitFor(() => expect(position()).toEqual(before));
    await userEvent.keyboard('{Escape}');
    await expect(await button('Highlight on map')).toHaveFocus();
    await expect(await node('Expand Backend')).not.toHaveClass('ring-action');
    await expect(position()).toEqual(before);
    await press('Expand Backend');
    await press('Highlight on map');
    for (const number of [40, 48, 69]) {
      await expect(
        await within(view.getByRole('region', { name: 'Investigation map' })).findByText(
          'route.ts:' + number,
        ),
      ).toBeVisible();
    }
    for (const name of ['Retrieve project tasks', 'Create task', 'Apply task operations']) {
      await expect(await node('Expand ' + name)).toHaveClass('ring-action');
    }
    await press('Clear highlights');
    await expect(await button('Collapse Backend')).toBeVisible();
    await expect(await view.findByText('Lines 15–20')).toBeVisible();
  },
};

export const FollowTheChange: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    const line = async (number: number | string) => {
      const inspector = await view.findByRole('region', { name: 'Inspector' });
      await expect(inspector.closest('.react-flow, [data-node-id]')).toBeNull();
      await expect(
        await within(inspector).findByText(
          (typeof number === 'string' ? 'Lines ' : 'Line ') + number,
        ),
      ).toBeVisible();
      return inspector;
    };
    await line('15–20');
    const result = await createAgent().act({ steps: [{ ref: 'Show callers', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    const surface = view.getByRole('region', { name: 'Investigation map' });
    await waitFor(() => {
      const bounds = surface.getBoundingClientRect();
      for (const number of [40, 48, 69]) {
        const label = view.getByText('route.ts:' + number).getBoundingClientRect();
        expect(label.left).toBeGreaterThanOrEqual(bounds.left);
        expect(label.right).toBeLessThanOrEqual(bounds.right);
      }
    });
    for (const [method, number] of [
      ['GET', 40],
      ['POST', 48],
      ['PATCH', 69],
    ] as const) {
      await press('Inspect ' + method + ' call');
      const panel = await line(number);
      await expect(panel).toHaveTextContent('access.mayEdit(user, projectId)');
      await expect(panel).toHaveTextContent('403');
      await expect(await button('Open ' + method)).toBeVisible();
    }
    const zoom = view.getByLabelText('Zoom level');
    const before = zoom.textContent;
    await press('Zoom in');
    await waitFor(() => expect(zoom.textContent).not.toBe(before));
    const changed = zoom.textContent;
    const open = await button('Open PATCH');
    open.focus();
    await userEvent.keyboard('{Enter}');
    await view.findByLabelText('Yes from Anything processed and dry run off? to Call saveAll');
    await view.findByLabelText(
      'No from Anything processed and dry run off? to Return processed, skipped, dry run',
    );
    await press('Expand For each operation');
    await press('Expand Select operation type');
    await view.findByLabelText('COMPLETE from Select operation type to Complete task');
    await view.findByLabelText('REOPEN from Select operation type to Reopen task');
    await expect(view.queryByLabelText('Next from Complete task to Reopen task')).toBeNull();
    await press('Inspect Complete task');
    await expect(await line(76)).toHaveTextContent('task.complete()');
    await press('Inspect Reopen task');
    await expect(await line(79)).toHaveTextContent('task.reopen()');
    await press('Collapse For each operation');
    await expect(view.queryByText('Line 79')).toBeNull();
    await press('Inspect decision Anything processed and dry run off?');
    await userEvent.click(await view.findByRole('button', { name: 'Source Lines 87–89' }));
    await expect(await line('87–89')).toHaveTextContent('processed > 0 && !command.dryRun');
    await press('Inspect Call saveAll');
    await expect(await line(88)).toHaveTextContent('declaration');
    const table = await button('Inspect tasks table');
    table.focus();
    await userEvent.keyboard('{Enter}');
    await expect(view.queryByText('Line 88')).toBeNull();
    for (const [action, number] of [
      ['SELECT', 20],
      ['INSERT', 31],
      ['UPDATE', 38],
    ] as const) {
      await press(action + ' at database.ts:' + number);
      await expect(await line(number)).toHaveTextContent(action);
    }
    await expect(view.getByText('Whether PATCH runs this statement is unknown.')).toBeVisible();
    await waitFor(() => {
      const panel = view.getByRole('complementary', { name: 'Selection' });
      const code = panel.querySelector('code')?.getBoundingClientRect();
      expect(code?.top).toBeGreaterThanOrEqual(panel.getBoundingClientRect().top);
      expect(code?.bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
    });
    await press('Open database.ts');
    const file = await view.findByLabelText('TaskBoard database.ts');
    await expect(file.querySelector('[aria-current=true]')).toHaveTextContent(
      "38 'UPDATE tasks SET completed = ? WHERE id = ? AND project_id = ?',",
    );
    await press('Close database.ts');
    await userEvent.keyboard('{Escape}');
    await expect(table).toHaveFocus();
    await press('Back to callers of mayEdit');
    await line(69);
    await expect(view.getByLabelText('Zoom level')).toHaveTextContent(changed ?? '');
    await expect(await button('Open PATCH')).toHaveFocus();
    await press('Reset');
    await line('15–20');
    await expect(view.queryByText('Line 69')).toBeNull();
  },
};

export const SwitchCaller: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string) =>
      userEvent.click(await view.findByRole('button', { name }));
    await press('Show callers');
    await press('Inspect GET call');
    await press('Open GET');
    await view.findByLabelText('Yes from access.mayEdit check failed? to Return HTTP 403');
    await press('Expand Return JSON');
    await press('Inspect Find tasks by project ID');
    await expect(await view.findByText('Line 48')).toBeVisible();
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'findByProjectId',
    );
    await press('Back to callers of mayEdit');
    await expect(await view.findByText('Line 40')).toBeVisible();
    await press('Inspect POST call');
    await press('Open POST');
    await view.findByLabelText('Yes from Missing or invalid title? to Return HTTP 400');
    await view.findByLabelText('No from Missing or invalid title? to Return HTTP 201');
    await expect(view.queryByText('Call saveAll')).toBeNull();
    await press('Inspect Return HTTP 400');
    await expect(await view.findByText('Line 57')).toBeVisible();
    await press('Back to callers of mayEdit');
    await expect(await view.findByText('Line 48')).toBeVisible();
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'access.mayEdit',
    );
    await press('Back to system');
    await press('Inspect source for resolveSession');
    await press('Show callers');
    await press('Inspect PATCH call');
    await expect(await view.findByText('Line 62')).toBeVisible();
    const source = view.getByRole('region', { name: 'Inspector' });
    await expect(source).toHaveTextContent('access.resolveSession(request)');
    await expect(source).not.toHaveTextContent('access.mayEdit');
  },
};

export const TableAccess: Story = {
  args: { data: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(await view.findByRole('heading', { name: 'tasks' })).toBeVisible();
    await expect(await view.findByRole('button', { name: 'Show statements' })).toBeVisible();
  },
};

export const InspectData: Story = {
  args: { data: true },
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    await press('UPDATE at database.ts:38');
    await view.findByText('Line 38');
    const show = await button('Show statements');
    show.focus();
    await userEvent.keyboard('{Enter}');
    await view.findByText('SQL access to tasks');
    await view.findByText('Line 38');
    await press('Inspect INSERT at database.ts:31');
    await view.findByText('Line 31');
    await press('Back to system');
    await view.findByText('Line 38');
    await expect(view.queryByText('Line 31')).toBeNull();
    for (const [name, line] of [
      ['sessions', 10],
      ['project_members', 17],
    ] as const) {
      await press('Inspect ' + name + ' table');
      await expect(view.queryByText('Line 38')).toBeNull();
      await press('SELECT at auth.ts:' + line);
      await view.findByText('Line ' + line);
      await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
        'FROM ' + name,
      );
      await expect(await view.findByText('No known writes in this snapshot.')).toBeVisible();
    }
    await press('Inspect users table');
    await expect(await view.findByText('No known reads in this snapshot.')).toBeVisible();
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(view.queryByRole('button', { name: 'Show statements' })).toBeNull();
    await press('Collapse Database');
    await expect(view.queryByRole('complementary', { name: 'Selection' })).toBeNull();
  },
};
