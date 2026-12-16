import { Button } from '@narys/ui/components/button';
import { RevisionComparison } from '@narys/ui/components/revision-comparison';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { comparisons, scenes } from '../../fixtures/revision-nodes.generated';

const pair = comparisons.compared;

function Example({
  comparison,
  defaultSelectedId,
}: {
  comparison: keyof typeof comparisons;
  defaultSelectedId?: string;
}) {
  return (
    <RevisionComparison
      comparison={comparisons[comparison]}
      defaultSelectedId={defaultSelectedId}
    />
  );
}

const meta = {
  title: 'Narys/Patterns/Revision Comparison',
  component: Example,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  args: { comparison: 'compared' },
  argTypes: {
    comparison: {
      control: {
        type: 'radio',
        labels: {
          compared: 'Subject results',
          identical: 'Unchanged',
          incompatible: 'Incompatible',
          limited: 'Work limit',
        },
      },
      options: Object.keys(comparisons),
    },
    defaultSelectedId: { control: false },
  },
  decorators: [
    (Story) => (
      <div className="grid min-h-screen grid-cols-1 place-items-center py-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

const check: Story['play'] = async ({ args, canvasElement }) => {
  const { defaultSelectedId } = args;
  const comparison = comparisons[args.comparison];
  const canvas = within(canvasElement);
  const region = canvas.getByRole('region', { name: 'Revision comparison' });
  for (const id of [comparison.baseline, comparison.target]) {
    await expect(region).toHaveTextContent(id.split(':').at(-1)?.slice(0, 12) + '…');
  }
  const markers = region.querySelectorAll('[data-change]');
  const status = canvas.getByRole('status');
  if (comparison.outcome !== 'compared' || !comparison.changedSubjectCount) {
    const message = {
      compared: 'No subject differences',
      incompatible: 'incompatible analysis policies',
      'work-limited': 'comparison work limit',
    };
    await expect(status).toHaveTextContent(message[comparison.outcome]);
    await expect(markers).toHaveLength(0);
    await expect(canvas.queryByRole('button', { name: 'Next' })).toBeNull();
    return;
  }
  const details = canvas.queryByRole('heading', { level: 3 });
  const later =
    defaultSelectedId === scenes.relocated.node.id ||
    defaultSelectedId === scenes['source-only'].node.id;
  await expect(status).toHaveTextContent(later ? '4–6 of 10 results' : '1–3 of 10 results');
  await expect(Array.from(markers, (el) => el.getAttribute('data-change'))).toEqual(
    later ? ['modified', 'relocated', 'source-only'] : ['added', 'removed', 'undetermined'],
  );
  if (!defaultSelectedId) {
    await expect(details).toBeNull();
    await expect(canvas.getByText('Baseline / Assessed removal')).toBeVisible();
    await expect(canvas.getByText('Target / Assessed addition')).toBeVisible();
    return;
  }
  await expect(region.querySelector('[aria-pressed=true]')).toHaveAttribute(
    'data-node-id',
    defaultSelectedId,
  );
  if (defaultSelectedId === scenes.undetermined.node.id) {
    await expect(details).toHaveTextContent('readCache');
    await expect(region).toHaveTextContent('Baseline coverage for this record type is incomplete');
  } else if (defaultSelectedId === scenes.relocated.node.id) {
    await expect(details).toHaveTextContent('heading.ts');
    await expect(region).toHaveTextContent('from title.ts to heading.ts');
  } else {
    await expect(details).toHaveTextContent('limit');
    await expect(region).toHaveTextContent('effect on runtime behavior is unknown');
  }
};

export const Overview: Story = { play: check };
export const CoverageGap: Story = {
  args: { defaultSelectedId: scenes.undetermined.node.id },
  play: check,
};
export const Relocation: Story = {
  args: { defaultSelectedId: scenes.relocated.node.id },
  play: check,
};
export const SourceOnly: Story = {
  args: { defaultSelectedId: scenes['source-only'].node.id },
  play: check,
};
export const Unchanged: Story = { args: { comparison: 'identical' }, play: check };
export const Incompatible: Story = { args: { comparison: 'incompatible' }, play: check };
export const WorkLimit: Story = { args: { comparison: 'limited' }, play: check };

export const Paging: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const next = canvas.getByRole('button', { name: 'Next' });
    const previous = canvas.getByRole('button', { name: 'Previous' });
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(canvas.getByRole('button', { name: /Removed queue\.ts/ }));
    await expect(canvasElement).toHaveTextContent('complete target inventory');
    next.focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('status')).toHaveTextContent('4–6 of 10');
    await expect(canvas.queryByRole('heading', { level: 3 })).toBeNull();
    await userEvent.keyboard(' ');
    await expect(canvas.getByRole('status')).toHaveTextContent('7–9 of 10');
    await userEvent.click(canvas.getByRole('button', { name: /enqueue/ }));
    await expect(canvasElement).toHaveTextContent(
      'Target coverage for this record type is incomplete',
    );
    await userEvent.click(next);
    await expect(next).toHaveFocus();
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('status')).toHaveTextContent('10 of 10 results');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1);
    await expect(canvas.getByText('tasks.ts')).toBeVisible();
    await userEvent.click(previous);
    await expect(canvas.getByRole('status')).toHaveTextContent('7–9 of 10');
  },
};

export const Selection: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const agent = createAgent();
    const result = await agent.act({
      steps: [{ ref: 'Source module Added cache.ts', action: 'toggle' }],
    });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(() => expect(canvasElement).toHaveTextContent('complete baseline inventory'));
    const uncertain = canvas.getByRole('button', { name: /readCache/ });
    uncertain.focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('heading', { level: 3 })).toHaveTextContent('readCache');
    await expect(canvasElement.querySelectorAll('[aria-pressed=true]')).toHaveLength(1);
    await userEvent.keyboard(' ');
    await expect(uncertain).toHaveFocus();
    await expect(uncertain).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas.queryByRole('heading', { level: 3 })).toBeNull();
    await expect(canvas.getByText('Undetermined')).toBeVisible();
  },
};

function PairSwitch() {
  const [current, setCurrent] = useState<keyof typeof comparisons>('compared');
  return (
    <div className="grid w-full min-w-0 gap-4">
      <Button onClick={() => setCurrent('incompatible')}>Replace comparison</Button>
      <RevisionComparison
        comparison={comparisons[current]}
        defaultSelectedId={scenes.relocated.node.id}
      />
    </div>
  );
}

export const ReplacePair: Story = {
  tags: ['!dev'],
  render: () => <PairSwitch />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', { name: 'Full IDs' });
    toggle.focus();
    await userEvent.keyboard(' ');
    for (const id of [pair.baseline, pair.target]) await expect(canvas.getByText(id)).toBeVisible();
    await expect(canvas.getByRole('heading', { level: 3 })).toHaveTextContent('heading.ts');
    await userEvent.click(canvas.getByRole('button', { name: 'Replace comparison' }));
    await expect(canvas.getByRole('status')).toHaveTextContent('incompatible');
    await expect(canvas.queryByText(pair.target)).toBeNull();
    await expect(canvasElement.querySelector('[data-change], h3')).toBeNull();
  },
};

export const StaleResult: Story = {
  tags: ['!dev'],
  render: () => <RevisionComparison comparison={{ ...pair, pairId: comparisons.limited.pairId }} />,
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelector('[data-node-id], [data-change], [role=region]'),
    ).toBeNull();
  },
};

export const BoundedPreview: Story = {
  tags: ['!dev'],
  render: () => (
    <RevisionComparison comparison={{ ...pair, subjects: pair.subjects.slice(0, 3) }} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('1–3 of 10 results');
    await expect(canvas.getByText('Only 3 results are available in this preview.')).toBeVisible();
    await expect(canvas.getAllByRole('listitem')).toHaveLength(3);
    await expect(canvas.queryByRole('button', { name: 'Next' })).toBeNull();
  },
};
