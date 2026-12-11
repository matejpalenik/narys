import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { WorkspaceCanvas } from '@narys/ui/legacy/workspace/projection-canvas/WorkspaceCanvas';
import { sameBinding, scopedWire } from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import journey from './golden/scoped-workflow.json';

const home = journey.projections[0]?.view;
if (!home) throw new Error('Missing fixture architecture.');
const initial = {
  label: 'Storage commands',
  request: scopedWire().request(journey.initial),
  sceneId: home.sceneId,
};

function QualifiedWorkflow() {
  const [queryClient] = useState(() => new QueryClient());
  const [provider] = useState(
    () =>
      new WorkspaceProjectionProvider('fixture-workflow', async (input, options) => {
        options?.signal?.throwIfAborted();
        if (typeof options?.body !== 'string') return new Response(null, { status: 405 });
        const request: unknown = JSON.parse(options.body);
        const result = String(input).endsWith('/inspector')
          ? journey.inspections.find((item) => sameBinding(request, item.request))?.response
          : journey.projections.find((item) => sameBinding(request, item.view.request));
        return result === undefined
          ? Response.json({ error: 'unavailable' }, { status: 404 })
          : Response.json(result);
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceCanvas initial={initial} provider={provider} projectLabel="Storage commands" />
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Narys/Workspace/Qualified workflow',
  component: QualifiedWorkflow,
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  tags: ['narys-catalog'],
} satisfies Meta<typeof QualifiedWorkflow>;

export default meta;

export const TransitionSource: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    async function outline() {
      await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
      return await canvas.findByRole('region', { name: 'Map outline' });
    }

    const architecture = await outline();
    await userEvent.click(
      await within(architecture).findByRole('button', { name: 'Open Storage commands workflows' }),
    );
    const workflows = await outline();
    const definition = workflows.querySelector<HTMLButtonElement>(
      `[data-selection-id="${journey.definitionId}"]`,
    );
    if (definition === null) throw new Error('Missing workflow definition.');
    await userEvent.click(definition);
    const open = await canvas.findByRole('complementary', { name: 'Inspector' });
    await userEvent.click(within(open).getByRole('button', { name: 'Open Write workflows' }));
    const workflow = await outline();
    const relationship = workflow.querySelector<HTMLButtonElement>(
      `[data-selection-id="${journey.transitionEdgeId}"]`,
    );
    if (relationship === null) throw new Error('Missing witnessed workflow transition.');
    await userEvent.click(relationship);
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    const transition = within(
      await inspector.findByRole('region', { name: 'Transition evidence' }),
    );
    await userEvent.click(await transition.findByRole('button', { name: /^queue\.ts · 7$/ }));
    await expect(await transition.findByText(/this\.deps\.storage\.save/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await waitFor(() =>
      expect(
        within(canvas.getByRole('complementary', { name: 'Inspector' })).getByRole('heading', {
          name: 'Write',
        }),
      ).toBeVisible(),
    );
  },
};
