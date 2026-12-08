import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { WorkspaceCanvas } from '@narys/ui/legacy/workspace/projection-canvas/WorkspaceCanvas';
import { sameBinding, scopedWire } from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import journey from './golden/scoped-backend-sql.json';
import component from './golden/scoped-next-component.json';
import authorization from './golden/scoped-authorization.json';
import eventBinding from './golden/scoped-event-binding.json';

const fixtures = {
  resolved: { label: 'Fastify files', ...journey.resolved },
  unresolved: { label: 'Flask files', ...journey.unresolved },
  component: { label: 'Next.js Status Panel', ...component },
  authorization: { label: 'Workspace setup', ...authorization },
  eventBinding: { label: 'Workspace setup form', ...eventBinding },
};

function WitnessSource({ example }: { readonly example: keyof typeof fixtures }) {
  const fixture = fixtures[example];
  const { label } = fixture;
  const { view } = fixture.projection;
  const initial = { label, request: scopedWire().request(view.request), sceneId: view.sceneId };
  const [queryClient] = useState(() => new QueryClient());
  const [provider] = useState(
    () =>
      new WorkspaceProjectionProvider('fixture-witness-source', async (input, options) => {
        options?.signal?.throwIfAborted();
        if (typeof options?.body !== 'string') return new Response(null, { status: 405 });
        const request: unknown = JSON.parse(options.body);
        const result = String(input).endsWith('/inspector')
          ? fixture.inspections.find((item) => sameBinding(request, item.request))?.response
          : sameBinding(request, view.request)
            ? fixture.projection
            : undefined;
        return result === undefined
          ? Response.json({ error: 'unavailable' }, { status: 404 })
          : Response.json(result);
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceCanvas initial={initial} provider={provider} projectLabel={label} />
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Narys/Workspace/Relationship source',
  component: WitnessSource,
  args: { example: 'resolved' },
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  tags: ['narys-catalog'],
} satisfies Meta<typeof WitnessSource>;

export default meta;

export const InspectSource: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const outline = await canvas.findByRole('region', { name: 'Map outline' });
    const relationship = outline.querySelector<HTMLButtonElement>(
      `[data-selection-id="${journey.resolved.selectionId}"]`,
    );
    if (relationship === null) throw new Error('Missing witnessed write.');
    await userEvent.click(relationship);
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await userEvent.click(await inspector.findByRole('button', { name: 'repository.mjs · 7' }));
    await expect(await inspector.findByText(/INSERT INTO files/)).toBeVisible();
  },
};

export const InspectUnresolvedWrite: StoryObj<typeof meta> = {
  args: { example: 'unresolved' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const outline = await canvas.findByRole('region', { name: 'Map outline' });
    const operation = outline.querySelector<HTMLButtonElement>(
      `[data-selection-id="${journey.unresolved.selectionId}"]`,
    );
    if (operation === null) throw new Error('Missing mounted operation.');
    await userEvent.click(operation);
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    const write = within(
      await inspector.findByRole('region', { name: 'Unresolved write to files' }),
    );
    await userEvent.click(await write.findByRole('button', { name: 'storage.py · 9' }));
    await expect(await write.findByText(/INSERT INTO files/)).toBeVisible();
  },
};

export const InspectComponentUse: StoryObj<typeof meta> = {
  args: { example: 'component' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const outline = await canvas.findByRole('region', { name: 'Map outline' });
    const relationship = outline.querySelector<HTMLButtonElement>(
      `[data-selection-id="${component.selectionId}"]`,
    );
    if (relationship === null) throw new Error('Missing witnessed component use.');
    await userEvent.click(relationship);
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await userEvent.click(await inspector.findByRole('button', { name: 'src/app/page.tsx · 4' }));
    await expect(await inspector.findByText(/<StatusPanel initialLabel="ready"/)).toBeVisible();
  },
};

export const InspectAuthorization: StoryObj<typeof meta> = {
  args: { example: 'authorization' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const outline = await canvas.findByRole('region', { name: 'Map outline' });
    const relationship = outline.querySelector<HTMLButtonElement>(
      `[data-selection-id="${authorization.selectionId}"]`,
    );
    if (relationship === null) throw new Error('Missing selected authorization case.');
    await userEvent.click(relationship);
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await expect(await inspector.findByText('Deny', { exact: true })).toBeVisible();
    await expect(inspector.getByText('configure', { exact: true })).toBeVisible();
    await expect(
      inspector.getByText('The role is not administrator', { exact: true }),
    ).toBeVisible();
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await userEvent.click(await inspector.findByRole('button', { name: /route\.ts · 7/ }));
    await expect(await inspector.findByText(/authorize\(role\)/)).toBeVisible();
  },
};

export const InspectEventBinding: StoryObj<typeof meta> = {
  args: { example: 'eventBinding' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Map outline' }));
    const outline = await canvas.findByRole('region', { name: 'Map outline' });
    const relationship = outline.querySelector<HTMLButtonElement>(
      `[data-selection-id="${eventBinding.selectionId}"]`,
    );
    if (relationship === null) throw new Error('Missing configured event handler.');
    await userEvent.click(relationship);
    const inspector = within(await canvas.findByRole('complementary', { name: 'Inspector' }));
    await userEvent.click(inspector.getByRole('tab', { name: 'Source' }));
    await userEvent.click(await inspector.findByRole('button', { name: /setup\.mjs · 3/ }));
    await expect(
      await inspector.findByText(/addEventListener\("submit", handleSetupSubmit\)/),
    ).toBeVisible();
  },
};
