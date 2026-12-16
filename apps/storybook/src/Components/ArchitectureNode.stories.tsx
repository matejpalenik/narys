import { ArchitectureMap } from '@narys/ui/components/architecture-map';
import { ArchitectureNode } from '@narys/ui/components/architecture-node';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import { inspectionFor, replay } from '../../fixtures/taskboard/map-replay';
import { board } from '../../fixtures/taskboard/map.generated';
import { nodes } from '../../fixtures/taskboard/nodes.generated';

function Example({
  example,
  initiallySelected,
  compact,
}: {
  example: keyof typeof nodes;
  initiallySelected: boolean;
  compact: boolean;
}) {
  const [selected, setSelected] = useState(initiallySelected);
  return (
    <ArchitectureNode
      node={nodes[example]}
      selected={selected}
      onSelectedChange={setSelected}
      className={compact ? 'w-48' : ''}
    />
  );
}

const meta = {
  title: 'Narys/Components/Architecture Node',
  component: Example,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  argTypes: {
    example: { control: 'select', options: Object.keys(nodes) },
    initiallySelected: { control: false },
  },
  args: { example: 'frontend', initiallySelected: false, compact: false },
} satisfies Meta<typeof Example>;

export default meta;
type Story = StoryObj<typeof meta>;

const checkNode: Story['play'] = async ({ args, canvasElement }) => {
  const { example, initiallySelected, compact } = args;
  const node = nodes[example];
  const [kind, icon] = {
    frontend: ['Application', 'lucide-app-window'],
    application: ['Application', 'lucide-app-window'],
    database: ['Data resource', 'lucide-database'],
    reference: ['Scope reference', 'lucide-link-2'],
  }[example];
  const button = within(canvasElement).getByRole('button', {
    name: kind + ' ' + node.label,
    pressed: initiallySelected,
  });
  await expect(button).toHaveAttribute('data-node-id', node.id);
  await expect(button.querySelector('svg')).toHaveClass(icon);
  const rail = button.querySelector('[data-slot="selection-indicator"]');
  if (initiallySelected) await expect(rail).toBeVisible();
  else await expect(rail).toBeNull();
  await expect(button.offsetWidth).toBe(compact ? 192 : 288);
  await expect(button.offsetHeight).toBe(compact && example === 'application' ? 92 : 72);
};

const focusNode: Story['play'] = async (context) => {
  await checkNode(context);
  await userEvent.tab();
  const button = within(context.canvasElement).getByRole('button');
  await expect(button).toHaveFocus();
  await expect(getComputedStyle(button, '::before').borderStyle).toBe('dashed');
};

export const Default: Story = { play: checkNode };
export const KeyboardFocus: Story = { play: focusNode };
export const Selected: Story = { args: { initiallySelected: true }, play: checkNode };
export const SelectedFocus: Story = { args: { initiallySelected: true }, play: focusNode };
export const Compact: Story = { args: { example: 'application', compact: true }, play: checkNode };
export const ScopeReference: Story = { args: { example: 'reference' }, play: checkNode };
export const DataResource: Story = { args: { example: 'database' }, play: checkNode };

const [operation] = board.columns[2][0].children;

function ExpandableExample() {
  return (
    <div className="h-dvh">
      <ArchitectureMap
        title="TaskBoard"
        colorScheme={useCatalogColorScheme()}
        data={{ columns: [[], [operation], []], links: [] }}
        inspectionFor={inspectionFor}
        readSource={replay}
      />
    </div>
  );
}

export const Expandable: Story = {
  parameters: { layout: 'fullscreen' },
  render: ExpandableExample,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('toolbar', { name: 'Canvas viewport' });
    const inspect = await canvas.findByRole('button', {
      name: 'Inspect source for Resolve session',
    });
    const expand = await canvas.findByRole('button', { name: 'Expand Resolve session' });
    const title = canvas.getByText('Resolve session');
    const hit = (element: HTMLElement) => {
      const box = element.getBoundingClientRect();
      return element.ownerDocument.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
    };
    await waitFor(() => expect(hit(title)).toBe(inspect));
    await expect(hit(expand)).toBe(expand);
    await expect(inspect).toHaveAttribute('aria-pressed', 'false');
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
  },
};

export const IndependentControls: Story = {
  ...Expandable,
  tags: ['!dev'],
  play: async (context) => {
    await Expandable.play?.(context);
    const canvas = within(context.canvasElement);
    const inspect = canvas.getByRole('button', { name: 'Inspect source for Resolve session' });
    const expand = canvas.getByRole('button', { name: 'Expand Resolve session' });
    await userEvent.click(inspect);
    await canvas.findByText('Verified excerpt');
    await expect(inspect).toHaveAttribute('aria-pressed', 'true');
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Escape}');
    await expect(inspect).toHaveFocus();
    const viewport = context.canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
    if (!viewport) throw Error('Missing canvas');
    const before = viewport.style.transform;
    await userEvent.keyboard('{Tab}{Enter}');
    await canvas.findByText('Initialize token');
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    await expect(viewport.style.transform).toBe(before);
    await expect(expand).toHaveFocus();
    await expect(expand).toHaveAttribute('aria-expanded', 'true');
    await expect(inspect).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await userEvent.keyboard(' ');
    await expect(expand).toHaveFocus();
    await expect(expand).toHaveAttribute('aria-expanded', 'false');

    const pane = context.canvasElement.querySelector<HTMLElement>('.react-flow__pane');
    if (!pane) throw Error('Missing canvas pane');
    await userEvent.click(inspect);
    await canvas.findByText('Verified excerpt');
    await userEvent.click(pane);
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(inspect).toHaveAttribute('aria-pressed', 'false');
    await expect(viewport.style.transform).toBe(before);
  },
};

export const Selection: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Application Frontend' });
    await userEvent.click(button);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.keyboard(' ');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.keyboard('{Enter}');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: 'Application Frontend', action: 'toggle' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'));
    await expect(button).toHaveFocus();
  },
};

export const Hosted: Story = {
  tags: ['!dev'],
  parameters: { verifyRtl: true },
  render: () => <ArchitectureNode node={nodes.frontend} selected />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button')).toBeNull();
    await expect(canvas.getByText('Frontend')).toBeVisible();
    const item = canvasElement.querySelector('[data-node-id]');
    const rail = item?.querySelector('[data-slot="selection-indicator"]');
    if (!item || !rail) throw new Error('Missing selected node or selection indicator.');
    await expect(rail.getBoundingClientRect().right).toBe(item.getBoundingClientRect().right);
  },
};
