import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import type { ScopedContributionEntry } from '@narys/projection/scoped-model';
import { RelationshipContributions } from '@narys/ui/legacy/workspace/projection-canvas/RelationshipContributions';

const entries = ['Find requested tasks', 'Store approved updates'].map(
  (sourceLabel): ScopedContributionEntry => ({
    id: sourceLabel,
    sourceLabel,
    targetLabel: 'Task repository',
    contribution: {
      sourceId: sourceLabel,
      targetId: 'repository',
      modality: 'declared-target',
      scopeRelation: 'outgoing',
      witness: {
        kind: 'binding',
        callSiteId: sourceLabel,
        writtenReferenceId: 'reference',
        bindingIds: ['binding'],
        level: 'declared',
      },
      supportBases: ['deterministic'],
      contextIds: [],
      qualifierIds: sourceLabel.startsWith('Store') ? ['guard'] : [],
    },
  }),
);

function ContributionsExample() {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string>();
  return (
    <section aria-label="Relationship contributions" className="max-w-sm p-4">
      <RelationshipContributions
        page={{
          offset,
          limit: 1,
          totalKnown: entries.length,
          entries: entries.slice(offset, offset + 1),
          ...(offset + 1 < entries.length ? { nextOffset: offset + 1 } : {}),
        }}
        {...(selected === undefined ? {} : { selected })}
        loading={false}
        onPage={setOffset}
        onSelect={setSelected}
      />
    </section>
  );
}

const meta = {
  title: 'Narys/Workspace/Relationship contributions',
  id: 'narys-workspace-relationship-contributions',
  component: ContributionsExample,
  tags: ['narys-catalog'],
} satisfies Meta<typeof ContributionsExample>;

export default meta;

export const Paged: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Contributions 1–1 of 2');
    await userEvent.click(canvas.getByRole('button', { name: 'Next page' }));
    await expect(canvas.getByRole('status')).toHaveTextContent('Contributions 2–2 of 2');
    const selected = canvas.getByRole('button', { name: /Store approved updates/ });
    await userEvent.click(selected);
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    await expect(selected).toHaveTextContent('Declared target');
    await expect(selected).toHaveTextContent('Qualified');
  },
};
