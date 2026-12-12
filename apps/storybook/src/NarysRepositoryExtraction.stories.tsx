import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { useGlobals } from 'storybook/preview-api';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { WorkspaceCanvas } from '@narys/ui/legacy/workspace/projection-canvas/WorkspaceCanvas';
import type { WorkspaceArchitecturePair } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import { GitHubSessionControl, WorkspaceEntry } from '@narys/ui/legacy/workspace/workspace-entry';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { useCatalogColorScheme } from '../.storybook/preview-theme';
import type { ColorScheme } from '../.storybook/theme';
import { canonicalFixture, canonicalLocation } from './golden/canonical-provider';

const overview = canonicalLocation('service-capabilities', 'Bank account repository');
const saveBranch = canonicalLocation('save-branch', 'Save account');

type RepositoryCanvasArgs = {
  readonly initial: typeof overview;
  readonly showComparison?: boolean;
  readonly architecture?: WorkspaceArchitecturePair;
};

function RepositoryCanvas({
  initial,
  showComparison = false,
  architecture,
  setTheme,
}: RepositoryCanvasArgs & { readonly setTheme: (theme: ColorScheme) => void }) {
  const [provider] = useState(canonicalFixture);
  const [client] = useState(() => new QueryClient());
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [comparisonSelection, setComparisonSelection] = useState<string>();
  const theme = useCatalogColorScheme();
  return (
    <QueryClientProvider client={client}>
      <WorkspaceCanvas
        initial={initial}
        provider={provider}
        themeControl={{ value: theme, onChange: setTheme }}
        projectLabel="Bank account repository"
        sessionAction={<GitHubSessionControl signedIn onAction={() => undefined} />}
        comparison={
          showComparison
            ? {
                baseline: architecture?.baseline ?? 'fixture-baseline',
                target: architecture?.target ?? 'fixture-target',
                selected: comparisonSelection,
                open: comparisonOpen,
                onToggle: setComparisonOpen,
                onSelect: setComparisonSelection,
                ...(architecture === undefined ? {} : { architecture }),
              }
            : undefined
        }
      />
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Narys/Architecture Canvas',
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  args: { initial: overview },
  render: function Render(args) {
    const [, updateGlobals] = useGlobals();
    return <RepositoryCanvas {...args} setTheme={(theme) => updateGlobals({ theme })} />;
  },
} satisfies Meta<RepositoryCanvasArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullRepository: Story = {
  name: 'Repository overview',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const operation = await canvas.findByRole('button', { name: 'Inspect Process bank account' });
    await expect(operation).toBeVisible();
    await expect(
      canvas.getByRole('heading', { name: 'Bank account repository', level: 1 }),
    ).toBeVisible();
  },
};

export const PartialCoverage: Story = {
  args: { initial: saveBranch },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Open Await save' }));
    await expect(
      await canvas.findByRole('heading', { name: 'Await save', level: 1 }),
    ).toHaveFocus();
    const zoom = canvas.getByLabelText('Zoom level');
    const fit = zoom.textContent;
    await userEvent.click(canvas.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(zoom.textContent).not.toBe(fit));
    const zoomed = zoom.textContent;

    await userEvent.click(
      await canvas.findByRole('button', { name: 'Inspect Persist bank account' }),
    );
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await expect(await inspector.findByText('this.repository.save')).toBeVisible();
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await userEvent.click(
      await inspector.findByRole('button', { name: 'fixtures/bank-account.ts · 73' }),
    );
    const excerpt = 'await this.repository.save(account);';
    await expect(await inspector.findByText(excerpt)).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(
      await canvas.findByRole('heading', { name: 'Save account', level: 1 }),
    ).toBeVisible();
    await expect(canvas.queryByRole('complementary', { name: 'Inspector' })).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'Forward' }));
    const restored = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await expect(restored.getByRole('heading', { name: 'Persist bank account' })).toBeVisible();
    await expect(restored.getByRole('tab', { name: 'Source', selected: true })).toBeVisible();
    await waitFor(() => expect(canvas.getByLabelText('Zoom level').textContent).toBe(zoomed));
  },
};

export const MapUnavailable: Story = {
  render: () => (
    <WorkspaceEntry
      message="The workspace projection is unavailable."
      action={<GitHubSessionControl signedIn onAction={() => undefined} />}
    />
  ),
};

export const ComparisonControls: Story = {
  args: { showComparison: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Latest comparison'));
    await userEvent.click(canvas.getByRole('button', { name: /^Before$/ }));
    await expect(canvas.getByRole('button', { name: 'Active map' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: /^After$/ }));
    await userEvent.click(canvas.getByRole('button', { name: 'Active map' }));
    await expect(canvas.queryByRole('button', { name: 'Active map' })).not.toBeInTheDocument();
  },
};

export const ArchitectureComparison: Story = {
  args: {
    showComparison: true,
    architecture: {
      schemaVersion: 'narys-architecture-comparison/v1',
      policyVersion: 'narys-source-correspondence/v1',
      pairId: `pair:${'f'.repeat(64)}`,
      baseline: `urn:narys:sir:snapshot:${'1'.repeat(64)}`,
      target: `urn:narys:sir:snapshot:${'2'.repeat(64)}`,
      purpose: { kind: 'pull-request-contribution' },
      nature: 'source-revision',
      outcome: 'compared',
      baselineCoverage: {
        scopeId: `urn:narys:sir:record:${'1'.repeat(64)}`,
        completeKinds: [RecordKinds.SourceModule],
        completePredicates: [],
      },
      targetCoverage: {
        scopeId: `urn:narys:sir:record:${'2'.repeat(64)}`,
        completeKinds: [],
        completePredicates: [],
      },
      subjectCount: 6,
      relationshipCount: 3,
      changedSubjectCount: 2,
      changedRelationshipCount: 1,
      relationshipChanges: [],
      subjectChanges: [
        {
          kind: 'source-only',
          after: { id: `urn:narys:sir:record:${'a'.repeat(64)}`, label: 'Save account' },
        },
        {
          kind: 'undetermined',
          before: { id: `urn:narys:sir:record:${'b'.repeat(64)}`, label: 'Notification gateway' },
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Latest comparison'));
    const review = within(canvas.getByRole('region', { name: 'Architecture changes' }));
    await expect(review.getByText('Before has complete coverage for source module.')).toBeVisible();
    await expect(review.getByText('After coverage is unconfirmed.')).toBeVisible();
    await expect(review.getByText('Pull request contribution')).toBeVisible();
    await expect(
      review.getByText('Save account · Source changed · Behavior undetermined'),
    ).toBeVisible();
    await expect(review.getByText(/Notification gateway · undetermined/i)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: /^Before$/ }));
    await expect(canvas.getByRole('button', { name: /^Before$/, pressed: true })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: /^After$/ }));
    await expect(canvas.getByRole('button', { name: /^After$/, pressed: true })).toBeVisible();
    await expect(review.getByText('Pull request contribution')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Active map' }));
    await expect(canvas.queryByRole('button', { name: 'Active map' })).not.toBeInTheDocument();
  },
};
