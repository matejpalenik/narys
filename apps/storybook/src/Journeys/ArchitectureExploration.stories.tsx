import {
  ArchitectureExplorer,
  type ExplorationStep,
} from '@narys/ui/components/architecture-explorer';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import type { ComponentProps } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import { steps, inspections, evidence } from '../../fixtures/taskboard/exploration.generated';
import { responses } from '../../fixtures/taskboard/inspection.generated';
import { highlights, invocationResolution } from '../../fixtures/taskboard/source.generated';
import { fixtureLink, reference } from '../../fixtures/taskboard/source-link';

type Read = ComponentProps<typeof ArchitectureExplorer>['readSource'];
const replay: Read = async (request, signal) => {
  signal.throwIfAborted();
  if (request === inspections.handler.request) return evidence.handler;
  if (request === inspections.invocation.request) return evidence.invocation;
  throw new Error('Unrecorded exploration request');
};

const route: readonly ExplorationStep[] = steps.map((step) => {
  if (step.sceneId === inspections.handler.request.sceneId)
    return { ...step, inspection: { target: inspections.handler, highlights: highlights.handler } };
  if (step.sceneId === inspections.invocation.request.sceneId)
    return {
      ...step,
      inspection: {
        target: inspections.invocation,
        highlights: highlights.invocation,
        invocationResolution,
      },
    };
  return step;
});
const locations = {
  overview: steps[0].sceneId,
  handler: inspections.handler.request.sceneId,
  service: steps[5].sceneId,
  save: inspections.invocation.request.sceneId,
};
type Start = keyof typeof locations;
function Example({ start, read = replay }: { start: Start; read?: Read }) {
  return (
    <div className="h-dvh min-h-180 w-full min-w-0 min-[864px]:min-h-108">
      <ArchitectureExplorer
        key={start}
        rootLabel="TaskBoard"
        steps={route}
        initialSceneId={locations[start]}
        initialInspectionOpen={start === 'handler' || start === 'save'}
        readSource={read}
        resolveGitHubLink={fixtureLink}
        colorScheme={useCatalogColorScheme()}
      />
    </div>
  );
}
const meta = {
  title: 'Narys/Journeys/Architecture Exploration',
  component: Example,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  args: { start: 'overview' },
  argTypes: {
    start: {
      control: {
        type: 'radio',
        labels: {
          overview: 'TaskBoard',
          handler: 'PATCH handler',
          service: 'Service call',
          save: 'Save changed tasks',
        },
      },
      options: Object.keys(locations),
    },
    read: { control: false },
  },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TaskUpdate: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const step = route.find((step) => step.sceneId === locations[args.start]);
    if (!step) throw Error('Missing start scene');
    await canvas.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(canvasElement.querySelector('[data-selected=true]')).toHaveAttribute(
      'data-node-id',
      step.focusId,
    );
    await expect(canvasElement.querySelectorAll('[data-node-id]')).toHaveLength(step.nodes.length);
    await expect(canvasElement.querySelectorAll('.react-flow__edge')).toHaveLength(
      step.edges.length,
    );
    if (step.action)
      await expect(canvas.getByRole('button', { name: step.action.label })).toBeVisible();
    if (step.inspection) await expect(await canvas.findByText('Verified excerpt')).toBeVisible();
  },
};

export const DrillDown: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = (name: string) => canvas.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    const inspector = () => canvas.findByRole('region', { name: 'Inspector' });
    await canvas.findByRole('toolbar');
    await expect(canvas.getByText('Configured request')).toBeVisible();
    await expect(canvas.getByText('Dependency')).toBeVisible();
    const result = await createAgent().act({
      steps: [{ ref: 'Open Backend operations', action: 'press' }],
    });
    await expect(result.ok, result.error?.message).toBe(true);
    await press('Open Apply task operations implementation');
    await press('Inspect source for PATCH');
    await waitFor(async () =>
      expect((await inspector()).querySelector('code')?.textContent).toBe(
        evidence.handler.data.excerpt,
      ),
    );
    await press('Open PATCH body');
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await press('Expand Request task operations');
    await press('Expand Await application service');
    await expect(canvasElement.querySelectorAll('[data-architecture-group]')).toHaveLength(2);
    await press('Follow Apply task operations service');
    await press('Expand Changes to persist?');
    await press('Expand Persist changed tasks');
    await press('Expand Await persistence');
    await expect(canvasElement.querySelectorAll('[data-architecture-group]')).toHaveLength(3);
    await press('Inspect source for Save changed tasks');
    const panel = await inspector();
    await waitFor(() =>
      expect(panel.querySelector('code')?.textContent).toBe(evidence.invocation.data.excerpt),
    );
    await expect(within(panel).getByRole('link')).toHaveAttribute('href', reference);
    await expect(panel).toHaveTextContent('whether the call ran');
    await press('TaskBoard');
    await expect(await button('Open Backend operations')).toBeVisible();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Back' })).toBeNull();
  },
};

export const ReturnToSelection: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const zoom = await canvas.findByRole('status', { name: 'Zoom level' });
    const transform = () =>
      canvasElement.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    const before = zoom.textContent;
    await userEvent.click(canvas.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(zoom.textContent).not.toEqual(before));
    const camera = transform();
    const open = canvas.getByRole('button', { name: 'Open Backend operations' });
    open.focus();
    await userEvent.keyboard('{Enter}');
    const back = await canvas.findByRole('button', { name: 'Back' });
    back.focus();
    await userEvent.keyboard(' ');
    await canvas.findByRole('button', { name: 'Open Backend operations' });
    await waitFor(() => expect(transform()).toEqual(camera));
    await expect(canvasElement.querySelector('[data-selected=true]')).toHaveAttribute(
      'data-node-id',
      steps[0].focusId,
    );
  },
};

export const EarlierScene: Story = {
  tags: ['!dev'],
  args: { start: 'save' },
  render: (args) => <Example {...args} read={async () => responses.invocation} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load the source.');
    await expect(canvasElement.querySelector('code')).toBeNull();
    await expect(canvas.queryByText('Verified excerpt')).toBeNull();
  },
};

export const CollapseBranch: Story = {
  tags: ['!dev'],
  args: { start: 'service' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('toolbar');
    const parent = canvas.getByRole('group', { name: 'Request task operations' });
    parent.focus();
    await userEvent.keyboard('{Enter}');
    const collapse = await canvas.findByRole('button', {
      name: 'Collapse Request task operations',
    });
    await userEvent.click(collapse);
    await expect(canvasElement.querySelector('[data-architecture-group]')).toBeNull();
    await expect(canvas.queryByText('Await application service')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Expand Request task operations' }));
    await expect(await canvas.findByText('Await application service')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Expand Await application service' }),
    ).toBeVisible();
  },
};

export const CloseSource: Story = {
  tags: ['!dev'],
  args: { start: 'handler' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const close = await canvas.findByRole('button', { name: 'Close inspector' });
    close.focus();
    await userEvent.keyboard('{Escape}');
    const trigger = await canvas.findByRole('button', { name: 'Inspect source for PATCH' });
    await expect(trigger).toHaveFocus();
    await expect(canvasElement.querySelector('code')).toBeNull();
    await userEvent.click(await canvas.findByRole('button', { name: 'Zoom in' }));
    const level = () => canvas.getByRole('status', { name: 'Zoom level' });
    await waitFor(() => expect(level()).toHaveTextContent('120%'));
    await userEvent.click(trigger);
    await canvas.findByText('Verified excerpt');
    await waitFor(() => expect(level()).toHaveTextContent('100%'));
    await userEvent.click(canvas.getByRole('button', { name: 'Close inspector' }));
    await waitFor(() => expect(level()).toHaveTextContent('120%'));
  },
};
