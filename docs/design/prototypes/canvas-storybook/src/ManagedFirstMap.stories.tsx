import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { RepositoryFirstMap } from '../../../../../apps/narys/src/feature/architecture/ui/repository-first-map';
import type { RepositoryAnalysisView } from '../../../../../apps/narys/src/feature/architecture/view-contract';
import { firstMapFixture } from '../../../../../apps/narys/tests/fixtures/first-map';

import '../../../../../apps/narys/src/feature/architecture/ui/architecture-design.css';
import '../../../../../apps/narys/src/feature/architecture/ui/repository-onboarding.css';

const repositoryId = 'matejpalenik/narys';
const commit = '03a86bc08f0f47f14d0761df2368fad945c8606b';
const sourceUrl = `https://github.com/${repositoryId}`;
const fixture = firstMapFixture({ workspaceId: 'story', repositoryId, commit });
const publicationId = 'example-publication';

function FirstMapState({
  available,
  invalidPolicy = false,
}: {
  readonly available: boolean;
  readonly invalidPolicy?: boolean;
}) {
  const analysis: RepositoryAnalysisView = {
    branch: 'main',
    commit,
    sourceUrl,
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
        : fixture.scopes,
    },
  };
  return (
    <RepositoryFirstMap
      repository={repositoryId}
      branch="main"
      analysis={analysis}
      summary={
        available
          ? { status: 'published', commit, scopes: fixture.map.scopes }
          : { status: 'unavailable' }
      }
      readComponents={() => Promise.resolve({ status: 'published', ...fixture.map })}
      readObservation={(_publication, _revision, selection) =>
        Promise.resolve(fixture.map.observations.find((item) => item.id === selection.claimId))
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
export const PartialCoverage: Story = { args: { available: true } };
export const Unavailable: Story = { args: { available: false } };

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
