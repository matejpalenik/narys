import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { branchViews } from '../../fixtures/projection/branches';
import { callableScene } from '../../fixtures/projection/inline-branches';
import { parcelBranches } from '../../fixtures/projection/branches.generated';
import { InvestigationMap } from './investigation-map';

const branches = branchViews(parcelBranches);
const first = branches.entries.get(branches.initial.branchId ?? '');
if (!first) throw Error('Missing initial branch');
const start = first;
function ParcelMap({
  isolated = false,
  unavailable = false,
}: {
  isolated?: boolean;
  unavailable?: boolean;
}) {
  const choice = unavailable
    ? [...branches.entries.values()].find((entry) => !entry.paths.length)
    : start;
  if (!choice) throw Error('Missing choice');
  return (
    <InvestigationMap
      title="Parcel"
      branches={branches}
      views={branches}
      initialChoice={isolated ? undefined : choice.root.node.id}
      overview={isolated ? branches.initial : callableScene(branches, choice.result.ownerId)}
    />
  );
}
const meta = {
  title: 'Narys/Journeys/Branch navigation',
  component: ParcelMap,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ParcelMap>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Dispatch: Story = {
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    for (const name of ['Highlight 2 cases', 'Highlight pickup', 'Highlight Default'])
      await expect(await view.findByRole('button', { name })).toBeVisible();
    await expect(view.queryByRole('heading', { name: /Outcomes/u })).toBeNull();
    await view.findByText('Lines 6–15');
  },
};
export const LocalInput: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const values = await view.findByRole('button', { name: 'Values 1' });
    await expect(values).toHaveAttribute('aria-expanded', 'false');
    await expect(view.queryByRole('button', { name: 'Show origin of service' })).toBeNull();
    await userEvent.click(values);
    const trigger = await view.findByRole('button', { name: 'Show origin of service' });
    await userEvent.click(trigger);
    const origin = await view.findByRole('region', { name: 'Value origin' });
    await expect(origin).toHaveTextContent('Parameter');
    await userEvent.click(
      within(origin).getByRole('button', { name: /^Inspect service Parameter dispatch\.ts:5/u }),
    );
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'dispatch(service: string, paid: boolean)',
    );
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();
    await expect(view.queryByRole('region', { name: 'Value origin' })).toBeNull();
  },
};
export const PreviewCallable: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string | RegExp) =>
      userEvent.click(await view.findByRole('button', { name }));
    await press('Workflow overview');
    await press('Preview 1 decision · 1 switch for dispatch');
    const controls = await view.findByRole('region', { name: 'Control structure' });
    await userEvent.click(within(controls).getByRole('button', { name: /Switch.*dispatch.ts:6/u }));
    await expect(await view.findByRole('button', { name: 'Workflow lineage' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(view.getByRole('list', { name: 'Lineage' })).toHaveTextContent('Switch · service');
    await press('Reveal on canvas');
    await press('Collapse Select service');
    await press('Preview 3 cases · 4 outcomes for Select service');
    await expect(view.queryByRole('region', { name: 'Possible outcomes' })).toBeNull();
    await press('Reveal on canvas');
    await press('Highlight pickup');
    await expect(await view.findByRole('button', { name: 'Highlight pickup' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await view.findByText('Line 12');
  },
};
export const DirectSwitchLabel: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string | RegExp) =>
      userEvent.click(await view.findByRole('button', { name }));
    await press('Close inspector');
    await press(/^Highlight 2 cases from Select service/u);
    await expect(view.queryByRole('region', { name: 'Possible paths' })).toBeNull();
    await expect(await view.findByRole('button', { name: 'Highlight 2 cases' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      (await view.findByRole('button', { name: 'Inspect Call queue' })).closest(
        '.react-flow__node',
      ),
    ).toHaveClass('ring-action');
    await press('Source Call queue Line 9');
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      "queue('priority')",
    );
    await press('Close inspector');
    await press(/^Highlight Default from Select service/u);
    await view.findByText('Line 14');
    await expect(await view.findByRole('button', { name: 'Highlight Default' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};

export const InlineDispatch: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    const selected = () =>
      Array.from(canvasElement.querySelectorAll('.react-flow__edge.selected'), (el) =>
        el.getAttribute('aria-label'),
      );
    await expect(
      (await button('Collapse Select service')).closest('.react-flow__node'),
    ).not.toHaveTextContent('4 outcomes');
    const shared = await button('Highlight 2 cases');
    shared.focus();
    await userEvent.keyboard('{Enter}');
    await expect(shared).toHaveFocus();
    await expect(shared).toHaveAttribute('aria-pressed', 'true');
    await expect(shared).toHaveAttribute('aria-expanded', 'true');
    const choices = within(view.getByRole('list', { name: 'Paths for 2 cases' })).getAllByRole(
      'button',
    );
    await expect(choices).toHaveLength(2);
    await expect(choices[0]).toHaveTextContent("Case 'air'");
    await expect(choices[1]).toHaveTextContent("Case 'express'");
    await expect(choices[0]).toHaveTextContent(/falls through/iu);
    await expect(choices[1]).not.toHaveTextContent(/falls through/iu);
    await expect(view.getAllByRole('button', { name: 'Inspect Call queue' })).toHaveLength(1);
    await expect((await button('Inspect Call queue')).closest('.react-flow__node')).toHaveClass(
      'ring-action',
    );
    await expect((await button('Inspect decision Paid?')).closest('.react-flow__node')).toHaveClass(
      'ring-action',
    );
    await expect(view.queryByRole('button', { name: /Choose from/u })).toBeNull();
    await press('Inspect decision Paid?');
    await press('Expand Paid?');
    await press('Highlight No');
    await view.findByText('Line 17');
    await expect(await button('Collapse dispatch')).toBeVisible();
    await expect(selected()).toHaveLength(1);
    await press('Inspect switch Select service');
    await press('Highlight pickup');
    await expect(selected()).toHaveLength(1);
    await expect(selected()[0]).toContain('Return “collect”');
    await press('Highlight Default');
    await view.findByText('Line 14');
    await expect(selected()).toHaveLength(1);
    await expect(selected()[0]).toContain('Throw Error');
    await press('Collapse dispatch');
    await expect(selected()).toHaveLength(0);
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
  },
};
export const IncompleteInlineDecision: Story = {
  tags: ['!dev'],
  args: { unavailable: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByText('No paths established for this selection.');
    const decision = await view.findByRole('button', { name: 'Inspect decision delay < 0' });
    await expect(decision.closest('.react-flow__node')).toHaveTextContent('Flow unavailable');
    await expect(
      decision.closest('.react-flow__node')?.querySelector('[aria-expanded]'),
    ).toBeNull();
    await view.findByText('Line 21');
    await expect(await view.findByRole('button', { name: 'Collapse reschedule' })).toBeVisible();
    await expect(view.getByText(/^Partial coverage\./u)).toBeVisible();
    await expect(canvasElement.querySelector('.react-flow__edge')).toBeNull();
    await expect(view.queryByRole('region', { name: 'Possible paths' })).toBeNull();
    await expect(view.queryByRole('region', { name: 'Possible outcomes' })).toBeNull();
    await expect(view.getByText('Flow unavailable')).toBeVisible();
    await userEvent.click(await view.findByRole('button', { name: 'Workflow overview' }));
    // This callable has an unsupported loop without a placement on this map.
    await userEvent.click(
      await view.findByRole('button', { name: 'Preview 1 decision for reschedule' }),
    );
    await view.findByText('No paths established for this selection.');
    await expect(view.getByText(/^Partial coverage\./u)).toBeVisible();
  },
};
export const FollowDispatch: Story = {
  tags: ['!dev'],
  args: { isolated: true },
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string | RegExp) => view.findByRole('button', { name });
    const press = async (name: string | RegExp) => userEvent.click(await button(name));
    await press('Inspect Call queue');
    await expect(view.queryByRole('heading', { name: /Outcomes/u })).toBeNull();
    await expect(await button(/^Highlight 2 paths from/u)).toHaveAttribute('aria-pressed', 'true');
    await press('Source Call queue Line 9');
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      "queue('priority')",
    );
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Escape}');
    const pickup = await button(/^Highlight 'pickup' from/u);
    pickup.focus();
    await userEvent.keyboard(' ');
    await expect(pickup).toHaveAttribute('aria-pressed', 'true');
    await view.findByText('Line 12');
    await press(/^Highlight Default from/u);
    await view.findByText('Line 14');
    await expect(pickup).toHaveAttribute('aria-pressed', 'false');
    const select = async (name: RegExp) => {
      const picker = await view.findByLabelText('Decision or switch');
      picker.focus();
      await userEvent.keyboard('{Enter}');
      await userEvent.click(
        await within(canvasElement.ownerDocument.body).findByRole('option', { name }),
      );
    };
    await select(/dispatch · dispatch.ts:16/u);
    await view.findByRole('heading', { name: 'Paid?' });
    await press(/^Highlight No from/u);
    await press(/^Source .*Line 17/u);
    await expect(await view.findByRole('region', { name: 'Inspector' })).toHaveTextContent(
      "return 'waiting';",
    );
    await select(/reschedule/u);
    await view.findByText('No paths established for this selection.');
    await view.findByText('Line 21');
    await expect(view.queryByText('Line 17')).toBeNull();
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    const [air, express] = start.paths;
    await expect(air.destination?.node.id).toBe(express.destination?.node.id);
    await expect(air.trace.filter((step) => step.fallthrough).map((step) => step.label)).toEqual([
      "case 'express':",
    ]);
    await expect(express.trace.some((step) => step.fallthrough)).toBe(false);
    for (const path of [air, express])
      await expect(
        path.trace.find((step) => step.node.recordKind === 'Break')?.binding.startLine,
      ).toBe(10);
    await expect(view.queryByRole('region', { name: 'Possible paths' })).toBeNull();
  },
};
