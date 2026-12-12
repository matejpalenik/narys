import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  sameBinding,
  scopedWire,
  type ProjectionScene,
} from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import { WorkspaceCanvas } from '@narys/ui/legacy/workspace/projection-canvas/WorkspaceCanvas';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import { AssociationKinds } from '@narys/semantic-model/vocabulary';
import assessedComparison from './golden/architecture-comparison.json';
import journey from './taskboard/scoped-journey.json';

const initial = {
  label: 'TaskBoard',
  request: scopedWire().request(journey.initial),
};
const directInitial = {
  label: 'Frontend',
  request: scopedWire().request(journey.directInitial),
};

const recordId = (digit: string) => `urn:narys:sir:record:${digit.repeat(64)}`;
const serviceId = recordId('1');
const queueId = recordId('2');
const operationId = recordId('3');
const scopeId = recordId('4');
const comparisonResponse = {
  schemaVersion: 'narys-architecture-comparison/v1',
  policyVersion: 'narys-source-correspondence/v1',
  pairId: `pair:${'1'.repeat(64)}`,
  purpose: { kind: 'same-revision-correction', integrationId: 'fixture-correction' },
  nature: 'same-revision-knowledge',
  baseline: `urn:narys:sir:snapshot:${'1'.repeat(64)}`,
  target: `urn:narys:sir:snapshot:${'2'.repeat(64)}`,
  outcome: 'compared',
  baselineCoverage: { scopeId, completeKinds: [], completePredicates: ['StructuralPart'] },
  targetCoverage: { scopeId, completeKinds: [], completePredicates: ['DependsOn'] },
  subjectCount: 4,
  relationshipCount: 3,
  changedSubjectCount: 1,
  changedRelationshipCount: 3,
  subjectChanges: [
    {
      kind: 'undetermined',
      reason: 'ambiguous-correspondence',
      before: { id: recordId('5'), label: 'Task endpoint' },
    },
  ],
  relationshipChanges: [
    {
      kind: 'removed',
      before: {
        id: `urn:narys:sir:association:${'1'.repeat(64)}`,
        kind: AssociationKinds.DependsOn,
        sourceId: serviceId,
        targetId: queueId,
      },
    },
    {
      kind: 'added',
      after: {
        id: `urn:narys:sir:association:${'2'.repeat(64)}`,
        kind: AssociationKinds.StructuralPart,
        sourceId: serviceId,
        targetId: queueId,
      },
    },
    {
      kind: 'undetermined',
      reason: 'insufficient-coverage',
      after: {
        id: `urn:narys:sir:association:${'3'.repeat(64)}`,
        kind: AssociationKinds.ExposesOperation,
        sourceId: serviceId,
        targetId: operationId,
      },
    },
  ],
  relationshipLabels: {
    baseline: [
      { id: serviceId, label: 'Task service' },
      { id: queueId, label: 'Queue' },
    ],
    target: [
      { id: serviceId, label: 'Task service' },
      { id: queueId, label: 'Job queue' },
      { id: operationId, label: 'Apply task operations' },
    ],
  },
};

class TaskBoardJourneyProvider extends WorkspaceProjectionProvider {
  public override actions(scene: ProjectionScene) {
    return super
      .actions(scene)
      .filter((action) =>
        journey.projections.some(({ view }) =>
          sameBinding(view.request, action.destination.request),
        ),
      );
  }
}

function ScopedTaskBoard({
  direct = false,
  compare = false,
}: {
  readonly direct?: boolean;
  readonly compare?: false | 'legacy' | 'assessed';
}) {
  const [queryClient] = useState(() => new QueryClient());
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [selectedSnapshot, selectSnapshot] = useState<string>();
  const [provider] = useState(
    () =>
      new TaskBoardJourneyProvider('taskboard-fixture', async (input, init) => {
        init?.signal?.throwIfAborted();
        if (String(input).endsWith('/comparison?format=architecture'))
          return Response.json(compare === 'assessed' ? assessedComparison : comparisonResponse);
        if (init?.method !== 'POST' || typeof init.body !== 'string')
          return new Response(null, { status: 405 });
        const request: unknown = JSON.parse(init.body);
        const response = String(input).endsWith('/inspector')
          ? journey.inspections.find((item) => sameBinding(item.request, request))?.response
          : journey.projections.find((item) => sameBinding(item.view.request, request));
        return response === undefined
          ? Response.json({ error: 'unavailable' }, { status: 404 })
          : Response.json(response);
      }),
  );
  const comparison = useQuery(
    {
      queryKey: ['taskboard-comparison'],
      queryFn: ({ signal }) => provider.architectureComparison(signal),
      enabled: compare !== false,
    },
    queryClient,
  ).data;
  const start = direct ? directInitial : initial;
  const projection = journey.projections.find(({ view }) =>
    sameBinding(view.request, start.request),
  );
  if (projection === undefined) throw new Error('Missing initial TaskBoard fixture view.');
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceCanvas
        initial={{ ...start, sceneId: projection.view.sceneId }}
        provider={provider}
        projectLabel="TaskBoard"
        comparison={
          comparison == null
            ? undefined
            : {
                architecture: comparison,
                baseline: comparison.baseline,
                target: comparison.target,
                selected: selectedSnapshot,
                open: comparisonOpen,
                onToggle: setComparisonOpen,
                onSelect: selectSnapshot,
              }
        }
      />
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Narys/Workspace/Scoped TaskBoard',
  id: 'narys-workspace-scoped-taskboard',
  component: ScopedTaskBoard,
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  tags: ['narys-catalog'],
} satisfies Meta<typeof ScopedTaskBoard>;

export default meta;

export const ArchitectureComparison: StoryObj<typeof meta> = {
  args: { compare: 'legacy' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Latest comparison'));
    const changes = within(await canvas.findByRole('region', { name: 'Architecture changes' }));
    await expect(
      changes.getByText('Before · Task service depends on Queue · Removed'),
    ).toBeVisible();
    await expect(
      changes.getByText('After · Task service contains Job queue · Added'),
    ).toBeVisible();
    await expect(
      changes.getByText(
        'After · Task service exposes Apply task operations · Undetermined · Coverage is incomplete',
      ),
    ).toBeVisible();
    await expect(
      changes.getByText('Task endpoint · Undetermined · More than one element matches'),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Before' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'After' })).toBeVisible();
  },
};

export const AssessedRelationshipChanges: StoryObj<typeof meta> = {
  args: { compare: 'assessed' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Latest comparison'));
    const changes = within(await canvas.findByRole('region', { name: 'Architecture changes' }));
    await expect(
      changes.getByText('Before · queue.ts declares readLegacyQueue · Removed'),
    ).toBeVisible();
    await expect(changes.getByText('After · cache.ts declares readNewCache · Added')).toBeVisible();
  },
};

export const VisibleReceiver: StoryObj<typeof meta> = {
  args: { direct: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const zoom = await canvas.findByLabelText('Zoom level');
    const initialZoom = zoom.textContent ?? '';
    await userEvent.click(await canvas.findByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(zoom).not.toHaveTextContent(initialZoom));
    const returnZoom = zoom.textContent ?? '';
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const outline = canvas.getByRole('region', { name: 'Map outline' });
    const edge = outline.querySelector<HTMLButtonElement>(
      `[data-selection-id="${journey.directPatchRequestEdgeId}"]`,
    );
    if (edge === null) throw new Error('Missing witnessed PATCH relationship.');
    edge.focus();
    await userEvent.keyboard('{Enter}');
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await expect(
      await inspector.findByRole('region', { name: 'Browser request source' }),
    ).toBeVisible();
    const open = await inspector.findByRole('button', { name: 'Open receiving operation' });
    open.focus();
    await userEvent.keyboard('{Enter}');
    await expect(
      await inspector.findByRole('heading', { name: 'Apply task operations' }),
    ).toBeVisible();
    const back = canvas.getByRole('button', { name: 'Back' });
    await expect(back).toBeEnabled();
    back.focus();
    await userEvent.keyboard('{Enter}');
    await expect(
      await inspector.findByRole('region', { name: 'Browser request source' }),
    ).toBeVisible();
    await expect(zoom).toHaveTextContent(returnZoom);
  },
};

export const ArchitectureToSource: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const open = async (label: string) => {
      const outline = canvas.queryByRole('button', { name: 'Map outline' });
      if (outline) await userEvent.click(outline);
      await userEvent.click(await canvas.findByRole('button', { name: label }));
    };
    const zoomIn = await canvas.findByRole('button', { name: 'Zoom in' });
    const zoom = await canvas.findByLabelText('Zoom level');
    const initialZoom = zoom.textContent ?? '';
    await userEvent.click(zoomIn);
    await waitFor(() => expect(zoom).not.toHaveTextContent(initialZoom));
    const returnZoom = zoom.textContent ?? '';
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const request = canvas
      .getByRole('region', { name: 'Map outline' })
      .querySelector<HTMLButtonElement>(`[data-selection-id="${journey.patchRequestEdgeId}"]`);
    if (request === null) throw new Error('Missing witnessed PATCH relationship.');
    request.focus();
    await userEvent.keyboard('{Enter}');
    const requestInspector = within(
      await canvas.findByRole('complementary', { name: 'Inspector' }),
    );
    await userEvent.click(requestInspector.getByRole('tab', { name: 'Source' }));
    const sending = within(
      await requestInspector.findByRole('region', { name: 'Browser request source' }),
    );
    await userEvent.click(
      await sending.findByRole('button', { name: 'src/TaskBoard.tsx · 30:26–34:4' }),
    );
    await expect(await sending.findByText("method: 'PATCH'", { exact: false })).toBeVisible();
    const receiving = within(
      requestInspector.getByRole('region', { name: 'Receiving operation source' }),
    );
    await userEvent.click(
      await receiving.findByRole('button', {
        name: 'src/app/api/projects/[projectId]/tasks/route.ts · 61:1–73:1',
      }),
    );
    await expect(
      await receiving.findByText('export async function PATCH', { exact: false }),
    ).toBeVisible();
    const openReceiver = async () => {
      await userEvent.click(
        await within(canvas.getByRole('complementary', { name: 'Inspector' })).findByRole(
          'button',
          { name: 'Open receiving operation' },
        ),
      );
      const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
      await expect(
        await inspector.findByRole('heading', { name: 'Apply task operations' }),
      ).toBeVisible();
      return inspector;
    };
    await openReceiver();
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(await canvas.findByRole('heading', { name: 'TaskBoard' })).toBeVisible();
    await expect(zoom).toHaveTextContent(returnZoom);
    await userEvent.click(
      await (
        await openReceiver()
      ).findByRole('button', { name: 'Open Apply task operations implementation' }),
    );
    await canvas.findByRole('heading', { name: 'Apply task operations' });
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    await userEvent.click(
      await within(canvas.getByRole('region', { name: 'Map outline' })).findByRole('button', {
        name: /^PATCH\b/,
      }),
    );
    const inspector = within(canvas.getByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await userEvent.click(await inspector.findByRole('button', { name: /tasks\/route\.ts/ }));
    await expect(
      await inspector.findByText('export async function PATCH', { exact: false }),
    ).toBeVisible();
    await userEvent.click(inspector.getByRole('button', { name: 'Close inspector' }));
    await open('Open PATCH body');
    await canvas.findByRole('heading', { name: 'PATCH' });
    await open('Expand Request task operations');
    await open('Expand Await application service');
    await open('Follow Apply task operations service');
    await expect(
      await canvas.findByRole('heading', { name: 'Apply task operations service' }),
    ).toBeVisible();
    await open('Expand Process requested operations');
    await open('Expand Per-operation body');
    await open('Expand Missing task or invalid operation?');
    await open('Expand Skip invalid operation');
    await canvas.findByRole('button', { name: /^Continue with next operation\b/ });
    await open('Expand Select operation type');
    await open('Expand Register changed task');
    await canvas.findByRole('button', { name: /^Operation cases rejoin\b/ });
    await open('Expand Changes to persist?');
    await open('Expand Persist changed tasks');
    await open('Expand Await persistence');
    const members = within(canvas.getByRole('region', { name: 'Map outline' }));
    await userEvent.click(await members.findByRole('button', { name: /^Save changed tasks\b/ }));
    const save = within(canvas.getByRole('complementary', { name: 'Inspector' }));
    await expect(await save.findByText('Declared only', { exact: false })).toBeVisible();
    await userEvent.click(save.getByRole('tab', { name: 'Source' }));
    await userEvent.click(await save.findByRole('button', { name: /src\/tasks\.ts/ }));
    await expect(await save.findByText('this.repository.saveAll', { exact: false })).toBeVisible();
    await userEvent.click(save.getByRole('button', { name: 'Close inspector' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(await canvas.findByRole('heading', { name: 'PATCH' })).toBeVisible();
  },
};
