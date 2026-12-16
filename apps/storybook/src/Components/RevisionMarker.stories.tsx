import { ArchitectureNode } from '@narys/ui/components/architecture-node';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { scenes } from '../../fixtures/revision-nodes.generated';

type Example = keyof typeof scenes;

function ComparedNode({ example }: { example: Example }) {
  const [selected, setSelected] = useState(false);
  return (
    <ArchitectureNode {...scenes[example]} selected={selected} onSelectedChange={setSelected} />
  );
}

const meta = {
  title: 'Narys/Components/Revision Marker',
  component: ComparedNode,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  argTypes: { example: { control: 'select', options: Object.keys(scenes) } },
} satisfies Meta<typeof ComparedNode>;

export default meta;
type Story = StoryObj<typeof meta>;

const labels = {
  added: 'Added',
  removed: 'Removed',
  undetermined: 'Undetermined',
  modified: 'Modified',
  relocated: 'Relocated',
  unchanged: 'Unchanged',
  'source-only': 'Source only',
};

const checkMarker: Story['play'] = async ({ args: { example }, canvasElement }) => {
  const canvas = within(canvasElement);
  const node = canvas.getByRole('button');
  const badge = canvas.getByText(labels[example]);
  await expect(node).toHaveAccessibleName(expect.stringContaining(scenes[example].node.label));
  await expect(badge).toHaveAttribute('data-change', example);
  await expect([node.offsetWidth, node.offsetHeight, badge.offsetHeight]).toEqual([288, 76, 24]);
  const glyph = badge.querySelector('svg');
  await expect(glyph).toHaveAttribute('aria-hidden', 'true');
  await expect(glyph?.getBoundingClientRect().width).toBe(16);
  const border = getComputedStyle(badge, '::before');
  const outlined = ['added', 'removed', 'undetermined'].includes(example);
  await expect(border.borderWidth).toBe(outlined ? '1px' : '0px');
  if (example === 'undetermined') {
    await expect(border.borderStyle).toBe('dashed');
    await expect(node).toHaveAccessibleName(/does not cover enough/);
  }
};

export const Added: Story = { args: { example: 'added' }, play: checkMarker };
export const Removed: Story = { args: { example: 'removed' }, play: checkMarker };
export const Undetermined: Story = { args: { example: 'undetermined' }, play: checkMarker };
export const Modified: Story = { args: { example: 'modified' }, play: checkMarker };
export const Relocated: Story = { args: { example: 'relocated' }, play: checkMarker };
export const Unchanged: Story = { args: { example: 'unchanged' }, play: checkMarker };
export const SourceOnly: Story = { args: { example: 'source-only' }, play: checkMarker };

export const IndependentSelection: Story = {
  tags: ['!dev'],
  args: { example: 'removed' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const node = canvas.getByRole('button', { name: /Removed queue\.ts/ });
    await userEvent.tab();
    await userEvent.keyboard(' ');
    await expect(node).toHaveFocus();
    await expect(node).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.getByText('Removed')).toBeVisible();
    await userEvent.click(node);
    await expect(node).toHaveAttribute('aria-pressed', 'false');
    const result = await createAgent().act({
      steps: [{ ref: 'Source module Removed queue.ts', action: 'toggle' }],
    });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(() => expect(node).toHaveAttribute('aria-pressed', 'true'));
    await expect(canvas.getByText('Removed')).toBeVisible();
  },
};

export const MismatchedNode: Story = {
  tags: ['!dev'],
  args: { example: 'added' },
  render: () => (
    <ArchitectureNode
      node={scenes.undetermined.node}
      revision={scenes.added.revision}
      selected={false}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('readCache')).toBeVisible();
    await expect(canvasElement.querySelector('[data-change]')).toBeNull();
  },
};
