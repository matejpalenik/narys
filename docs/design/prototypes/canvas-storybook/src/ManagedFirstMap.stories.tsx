import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { RepositoryFirstMap } from '../../../../../apps/narys/src/feature/architecture/ui/repository-first-map';
import type { RepositoryAnalysisView } from '../../../../../apps/narys/src/feature/architecture/view-contract';
import {
  expandableFirstMapFixture,
  firstMapFixture,
  firstMapReportedGap,
  firstMapVerificationGap,
} from '../../../../../apps/narys/tests/fixtures/first-map';

import '../../../../../apps/narys/src/feature/architecture/ui/architecture-design.css';
import '../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css';

const repositoryId = 'matejpalenik/narys';
const commit = '03a86bc08f0f47f14d0761df2368fad945c8606b';
const sourceUrl = `https://github.com/${repositoryId}`;
const fixture = firstMapFixture({ workspaceId: 'story', repositoryId, commit });
const publicationId = 'example-publication';
const browserFixtureCommit = 'c356c6da5f25ba70bd53448ff1d1bf6ad6967fd5';

function FirstMapState({
  available,
  invalidPolicy = false,
  expandable = false,
  usageBlocked = false,
}: {
  readonly available: boolean;
  readonly invalidPolicy?: boolean;
  readonly expandable?: boolean;
  readonly usageBlocked?: boolean;
}) {
  const displayedRepository = expandable ? 'pallets/flask' : repositoryId;
  const displayedCommit = expandable ? browserFixtureCommit : commit;
  const selected = expandable
    ? expandableFirstMapFixture({
        workspaceId: 'story',
        repositoryId: displayedRepository,
        commit: displayedCommit,
      })
    : fixture;
  const analysis: RepositoryAnalysisView = {
    branch: 'main',
    commit: displayedCommit,
    sourceUrl: expandable ? `https://github.com/${displayedRepository}` : sourceUrl,
    filesReady: true,
    coverage: [],
    status: 'checked',
    firstMap: {
      status: available ? 'partial' : 'unavailable',
      publicationId: available ? publicationId : null,
      scopes: invalidPolicy
        ? [
            {
              id: 'policy-narys',
              label: 'narys.toml',
              phase: 'index',
              status: 'failed',
              reason: 'configuration-invalid',
            },
          ]
        : available && !expandable
          ? [
              ...selected.scopes,
              {
                ...firstMapReportedGap,
                reportedReason: true,
              },
              { ...firstMapVerificationGap, reportedReason: true },
            ]
          : selected.scopes.map((scope) =>
              usageBlocked && scope.reason === 'managed-turn-failed'
                ? { ...scope, reason: 'managed-usage-blocked' }
                : scope,
            ),
    },
  };
  return (
    <RepositoryFirstMap
      repository={displayedRepository}
      branch="main"
      analysis={analysis}
      summary={
        available
          ? {
              status: 'published',
              commit: displayedCommit,
              scopes: selected.map.scopes,
              projectionRoot: selected.map.projectionRoot,
            }
          : { status: 'unavailable' }
      }
      readComponents={(_publication, _revision, scopeId) =>
        Promise.resolve({
          status: 'published',
          ...selected.map,
          elements: expandable
            ? selected.map.elements.filter((item) => item.scopeId === scopeId)
            : selected.map.elements,
          relationships: expandable
            ? selected.map.relationships.filter((item) => item.scopeId === scopeId)
            : selected.map.relationships,
        })
      }
      readComponentSearch={(_publication, _revision, search) =>
        Promise.resolve({
          publicationId,
          commit: displayedCommit,
          items: selected.map.elements
            .filter(({ name }) => name.toLowerCase().includes(search.toLowerCase()))
            .map(({ id, name, scopeId }) => ({
              elementId: id,
              label: name,
              path: scopeId === 'root' ? [{ scopeId }] : [{ scopeId: 'root' }, { scopeId }],
            })),
        })
      }
      readObservation={(_publication, _revision, selection) =>
        Promise.resolve(selected.map.observations.find((item) => item.id === selection.claimId))
      }
      readFiles={() =>
        Promise.resolve({
          entries: [
            {
              id: 'c35c910f-396d-4446-bfac-3ac343040874',
              path: 'README.md',
              sourcePath: 'README.md',
              mode: '100644',
            },
          ],
          nextCursor: null,
        })
      }
    />
  );
}

const meta = {
  title: 'Narys/Architecture canvas/Managed first map',
  component: FirstMapState,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof FirstMapState>;
export default meta;
type Story = StoryObj<typeof meta>;
export const PartialCoverage: Story = {
  args: { available: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Partial coverage' }));
    await expect(canvas.getByText(firstMapReportedGap.reason)).toBeVisible();
    const verification = canvas.getByText(firstMapVerificationGap.reason);
    await expect(verification).toBeVisible();
    await expect(verification.closest('dd')).toHaveTextContent('Evidence verification');
  },
};
export const Unavailable: Story = { args: { available: false } };
export const ProviderUsageBlocked: Story = {
  args: { available: false, usageBlocked: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'View failure details' }));
    await expect(canvas.getByText('Managed provider limit reached')).toBeVisible();
    await expect(canvas.getByText('Check project usage or billing in OpenAI.')).toBeVisible();
  },
};

export const ExpandableComponents: Story = {
  args: { available: true, expandable: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const zoom = canvas.getByRole('button', { name: 'Zoom in' });
    const viewport = canvasElement.querySelector('.react-flow__viewport');
    const initial = viewport?.getAttribute('style');
    await userEvent.click(zoom);
    await waitFor(() => expect(viewport?.getAttribute('style')).not.toBe(initial));
    const transform = viewport?.getAttribute('style');
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Expand Workspace application' }),
    );
    await expect(
      await canvas.findByRole('button', { name: 'Inspect Dispatch due work' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /inspect calls from dispatch due work/i }),
    ).toBeVisible();
    await expect(viewport?.getAttribute('style')).toBe(transform);
    const sidebar = await canvas.findByRole('button', {
      name: 'Toggle Workspace application in Code map',
    });
    await expect(sidebar).toHaveAttribute('aria-expanded', 'true');
    sidebar.focus();
    await userEvent.keyboard('{Enter}');
    await expect(
      await canvas.findByRole('button', { name: 'Expand Workspace application' }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(
      canvas.queryByRole('button', { name: /inspect calls from dispatch due work/i }),
    ).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Inspect Dispatch due work' })).toBeNull();
    await expect(viewport?.getAttribute('style')).toBe(transform);
    const focus = await canvas.findByRole('button', { name: 'Focus Workspace application' });
    await userEvent.click(focus);
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await expect(
      canvas.getByRole('button', { name: 'Focus GitHub' }).closest('.react-flow__node'),
    ).toHaveClass('repository-component-dimmed');
    await expect(
      canvas.getByRole('button', { name: 'Locate Workspace application on canvas' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.type(
      canvas.getByRole('searchbox', { name: 'Find a component' }),
      'Claim the next',
    );
    await userEvent.click(await canvas.findByRole('button', { name: /^Claim the next job$/ }));
    await expect(
      await canvas.findByRole('button', { name: 'Focus Claim the next job' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(canvas.getByRole('button', { name: 'Return to overview' }));
    await userEvent.click(
      await canvas.findByRole('button', { name: /inspect calls from workspace application/i }),
    );
    await userEvent.click(await canvas.findByRole('button', { name: /inspect source at/i }));
    await expect(canvas.getByText('return worker.runDueWork();')).toBeVisible();
    await expect(canvas.getByText('runDueWork() { return this.jobs.claim(); }')).toBeVisible();
  },
};

export const InvalidOnboardingPolicy: Story = {
  args: { available: false, invalidPolicy: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByRole('button', { name: 'View failure details' });
    await userEvent.click(trigger);
    await expect(canvas.getByText('narys.toml', { exact: true })).toBeVisible();
    await expect(canvas.getByText('Invalid configuration', { exact: true })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();
    await expect(await canvas.findByText('README.md')).toBeVisible();
  },
};

export const InspectVerifiedRelationship: Story = {
  args: { available: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /inspect calls from/i }));
    await userEvent.click(await canvas.findByRole('button', { name: /inspect source at/i }));
    await expect(canvas.getByText('return worker.runDueWork();')).toBeVisible();
    await expect(canvas.getByText('runDueWork() { return this.jobs.claim(); }')).toBeVisible();
  },
};

export const ReturnToPublishedMap: Story = {
  args: { available: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('button', { name: 'Workspaces' }).focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('heading', { name: 'Workspaces' })).toHaveFocus();
    canvas.getByRole('button', { name: /Open workspace for/ }).focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('main', { name: 'Repository architecture' })).toHaveFocus();
  },
};
