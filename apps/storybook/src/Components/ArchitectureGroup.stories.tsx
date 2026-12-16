import type { PrimaryNode } from '@narys/projection/model';
import { ArchitectureGroupView } from '@narys/ui/components/architecture-group-view';
import { layoutArchitectureGroup } from '@narys/ui/lib/architecture-group-layout';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { useState, useSyncExternalStore } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { groups } from '../../fixtures/taskboard/groups.generated';

type Example = keyof typeof groups;
type Props = {
  example: Example;
  selected?: string;
  interactive?: boolean;
};

function subscribe(onResize: () => void) {
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}

function GroupExample({ example, selected, interactive }: Props) {
  const [current, setCurrent] = useState(example);
  const [selection, setSelection] = useState(selected ?? null);
  const width = useSyncExternalStore(
    subscribe,
    () => window.innerWidth,
    () => 384,
  );
  const { nodes, actions } = groups[current];
  return (
    <div
      className={
        interactive
          ? 'grid min-h-screen grid-cols-[min(100%,24rem)] grid-rows-[20rem] content-center justify-center'
          : 'grid min-h-screen content-center justify-items-center'
      }
    >
      <ArchitectureGroupView
        nodes={nodes}
        width={Math.min(current === 'collapsed' ? 288 : 352, width - 32)}
        selectedId={selection}
        onSelectedChange={setSelection}
        expansionFor={
          interactive
            ? (id) => {
                const action = actions.find(({ nodeId }) => nodeId === id);
                if (!action) return;
                return {
                  expanded: nodes.some((node) => node.id === id && node.mode === 'expanded'),
                  onExpandedChange: () => {
                    const next = groups[action.destination];
                    if (selection && !next.nodes.some((member) => member.id === selection))
                      setSelection(id);
                    setCurrent(action.destination);
                  },
                };
              }
            : undefined
        }
      />
    </div>
  );
}

const meta = {
  title: 'Narys/Components/Architecture Group',
  component: GroupExample,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    example: { control: false },
    interactive: { control: false },
    selected: { control: false },
  },
  render: (args) => (
    <GroupExample key={args.example + args.selected + String(args.interactive)} {...args} />
  ),
} satisfies Meta<typeof GroupExample>;

export default meta;
type Story = StoryObj<typeof meta>;

const [request, awaiting] = groups.expanded.nodes;
const invocation = groups.nested.nodes[2];

function surface(canvas: HTMLElement, node: PrimaryNode) {
  const item = canvas.querySelector<HTMLElement>(`[data-node-id="${node.id}"]`);
  if (!item) throw new Error(`Missing placement for ${node.label}`);
  return item;
}

const checkGroup: Story['play'] = async ({ args, canvasElement }) => {
  const nodes: readonly PrimaryNode[] = groups[args.example].nodes;
  const canvas = within(canvasElement);
  await canvas.findByRole('group', { name: nodes[0].label });
  await expect(canvasElement.querySelectorAll('.react-flow__node')).toHaveLength(nodes.length);
  await expect(canvasElement.querySelectorAll('.react-flow__edge')).toHaveLength(0);
  await expect(canvasElement.querySelectorAll('[data-architecture-group]')).toHaveLength(
    nodes.filter((node) => node.mode === 'expanded').length,
  );
  await waitFor(async () => {
    for (const node of nodes) {
      const item = surface(canvasElement, node);
      await expect(item).toHaveAttribute('data-selected', String(node.id === args.selected));
      const bounds = item.getBoundingClientRect();
      const members = nodes.filter((child) => child.parentNodeId === node.id);
      if (!members.length) continue;
      const title = canvas.getByText(node.label).getBoundingClientRect();
      await expect(title.top - bounds.top).toBeCloseTo(16);
      let bottom = title.bottom;
      for (const child of members) {
        const box = surface(canvasElement, child).getBoundingClientRect();
        await expect(box.left - bounds.left).toBeCloseTo(16);
        await expect(bounds.right - box.right).toBeCloseTo(16);
        await expect(box.top - bottom).toBeCloseTo(12);
        bottom = box.bottom;
      }
      await expect(bounds.bottom - bottom).toBeCloseTo(16);
    }
  });
};

export const Expanded: Story = { args: { example: 'expanded' }, play: checkGroup };
export const ParentSelected: Story = {
  args: { example: 'expanded', selected: request.id },
  play: checkGroup,
};
export const ChildSelected: Story = {
  args: { example: 'expanded', selected: awaiting.id },
  play: checkGroup,
};
export const Nested: Story = { args: { example: 'nested' }, play: checkGroup };
export const Siblings: Story = { args: { example: 'siblings' }, play: checkGroup };
export const InlineExpansion: Story = {
  args: { example: 'collapsed', interactive: true },
  play: checkGroup,
};

export const Navigate: Story = {
  tags: ['!dev'],
  args: { example: 'collapsed', interactive: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const agent = createAgent();
    const open = 'Expand Request task operations';
    const disclosure = await canvas.findByRole('button', { name: open });
    await expect(surface(canvasElement, request)).toContainElement(disclosure);
    const root = surface(canvasElement, request);
    const rightInset = () => root.offsetWidth - disclosure.offsetLeft - disclosure.offsetWidth;
    await expect(rightInset()).toBe(2);
    await expect(agent.snapshot().map(({ label }) => label)).toContain(open);
    const origin = root.getBoundingClientRect();
    const result = await agent.act({ steps: [{ ref: open, action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    const expand = await canvas.findByRole('button', { name: 'Expand Await application service' });
    await expect(root.getBoundingClientRect().left).toBeCloseTo(origin.left);
    await expect(root.getBoundingClientRect().top).toBeCloseTo(origin.top);
    await expect(rightInset()).toBe(2);
    await expect(surface(canvasElement, request)).toHaveAttribute('data-selected', 'false');
    await userEvent.click(canvas.getByText(request.label));
    await expect(surface(canvasElement, request)).toHaveAttribute('data-selected', 'true');
    await userEvent.click(expand);
    await expect(surface(canvasElement, request)).toHaveAttribute('data-selected', 'true');
    await expect(await canvas.findByText(invocation.label)).toBeVisible();
    await expect(expand).toHaveFocus();
    await expect(expand).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(canvas.getByText(invocation.label));
    await expect(surface(canvasElement, invocation)).toHaveAttribute('data-selected', 'true');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Collapse Await application service' }),
    );
    await expect(canvas.queryByText(invocation.label)).toBeNull();
    await expect(surface(canvasElement, awaiting)).toHaveAttribute('data-selected', 'true');
    await userEvent.click(canvas.getByRole('button', { name: 'Collapse Request task operations' }));
    await expect(canvas.queryByText(awaiting.label)).toBeNull();
    await expect(surface(canvasElement, request)).toHaveAttribute('data-selected', 'true');
    await expect(canvas.getByRole('button', { name: open })).toHaveFocus();
  },
};

export const IndependentSelection: Story = {
  tags: ['!dev'],
  args: { example: 'expanded' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const parent = await canvas.findByRole('group', { name: request.label });
    const child = canvas.getByRole('group', { name: awaiting.label + ' in ' + request.label });
    await userEvent.tab();
    await expect(parent).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(surface(canvasElement, request)).toHaveAttribute('data-selected', 'true');
    await userEvent.tab();
    await expect(child).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(surface(canvasElement, request)).toHaveAttribute('data-selected', 'false');
    await expect(surface(canvasElement, awaiting)).toHaveAttribute('data-selected', 'true');
    await userEvent.keyboard('{Delete}{Escape}');
    await expect(surface(canvasElement, awaiting)).toHaveAttribute('data-selected', 'false');
  },
};

export const Membership: Story = {
  tags: ['!dev'],
  args: { example: 'nested' },
  // Two insets per level leave the invocation at its 192 px minimum width.
  render: () => (
    <ArchitectureGroupView
      nodes={groups.nested.nodes}
      width={256}
      selectedId={null}
      onSelectedChange={() => {}}
    />
  ),
  play: async (context) => {
    await checkGroup(context);
    await expect(surface(context.canvasElement, invocation).offsetHeight).toBeGreaterThan(72);
    const layout = (nodes: readonly PrimaryNode[]) =>
      layoutArchitectureGroup(nodes, 352, new Map());
    const reversed = layout([...groups.nested.nodes].reverse()).placements;
    await expect(reversed.map((member) => member.parentId)).toEqual([
      undefined,
      request.id,
      awaiting.id,
    ]);
    await expect(() => layout([request, invocation])).toThrow('Disconnected group placement');
    await expect(() => layout([groups.collapsed.nodes[0], awaiting])).toThrow(
      'Group parent is not expanded',
    );
    await expect(() => layout([request, awaiting, awaiting])).toThrow('Duplicate group placement');
  },
};
