import {
  architectureFlowOptions,
  ArchitectureViewportControls,
  type ArchitectureFlowNode,
} from '@narys/ui/components/architecture-flow';
import { ContextualInspection } from '@narys/ui/components/contextual-inspection';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { ReactFlow, type FitViewOptions, type OnNodesChange } from '@xyflow/react';
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import {
  earlierTransfer,
  responses,
  targets,
  transferHighlights,
} from '../../fixtures/taskboard/inspection.generated';
import {
  highlights,
  invocationResolution,
  sources,
} from '../../fixtures/taskboard/source.generated';
import { fixtureLink, reference } from '../../fixtures/taskboard/source-link';

type Read = ComponentProps<typeof ContextualInspection>['readSource'];
type Props = {
  selected: keyof typeof targets;
  open: boolean;
  outcome: 'ready' | 'pending' | 'unavailable' | 'retry';
};

const narrow = '(width < 832px)';
function subscribe(onChange: () => void) {
  const media = window.matchMedia(narrow);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

const side: FitViewOptions = {
  maxZoom: 1,
  padding: { left: '16px', top: '16px', right: '528px', bottom: '72px' },
};
const stacked: FitViewOptions = {
  maxZoom: 1,
  padding: { x: '16px', top: '16px', bottom: '488px' },
};
const nodes = Object.values(targets).map(({ node }, index): ArchitectureFlowNode => ({
  id: node.id,
  type: 'architecture',
  ariaLabel: node.label,
  position: { x: 0, y: index * 96 },
  initialWidth: 288,
  initialHeight: 72,
  data: { node, handles: [] },
}));

function replay(outcome: Props['outcome']): Read {
  let failed = false;
  return async (request, signal) => {
    if (request === targets.transfer.request) return responses.transfer;
    if (request !== targets.invocation.request) throw new Error('Unrecorded inspection');
    if (outcome === 'unavailable') return { ...responses.invocation, data: sources.unavailable };
    if (outcome === 'pending') {
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    if (outcome === 'retry' && !failed) {
      failed = true;
      throw new Error('Interrupted read');
    }
    return responses.invocation;
  };
}

function Example({ selected, open: initialOpen, outcome, read }: Props & { read?: Read }) {
  const vertical = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(narrow).matches,
    () => false,
  );
  const fitOptions = vertical ? stacked : side;
  const id = useId();
  // Let React Flow finish its first resize pass before adding the floating UI.
  // Storybook measures the body whenever a child mounts in the preview.
  const [activeLayout, setActiveLayout] = useState<FitViewOptions>();
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setActiveLayout(fitOptions));
    });
    return () => cancelAnimationFrame(frame);
  }, [fitOptions]);
  const [open, setOpen] = useState(initialOpen);
  const [selection, setSelection] = useState<string | null>(targets[selected].node.id);
  const target = Object.values(targets).find(({ node }) => node.id === selection) ?? null;
  const readSource = useMemo(() => read ?? replay(outcome), [read, outcome]);
  const colorScheme = useCatalogColorScheme();
  const placements = useMemo(
    () => nodes.map((node) => ({ ...node, selected: node.id === selection })),
    [selection],
  );
  const onNodesChange = useCallback<OnNodesChange<ArchitectureFlowNode>>((changes) => {
    const updates = changes.getByType('select');
    if (!updates.length) return;
    const next = updates.find((update) => update.selected)?.id ?? null;
    setSelection(next);
    if (next === null) setOpen(false);
  }, []);
  return (
    <div className="grid min-h-screen grid-cols-1 place-items-center">
      <div className="relative h-168 w-full max-w-216 overflow-hidden rounded-sm after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:border-border min-[832px]:h-112">
        <ReactFlow<ArchitectureFlowNode>
          key={String(vertical)}
          id={id}
          {...architectureFlowOptions}
          forceColorMode={colorScheme}
          nodes={placements}
          onNodesChange={onNodesChange}
          nodesDraggable={false}
          multiSelectionKeyCode={null}
          selectionKeyCode={null}
          fitView
          fitViewOptions={fitOptions}
        >
          {activeLayout === fitOptions && <ArchitectureViewportControls fitOptions={fitOptions} />}
        </ReactFlow>
        <div
          data-compact={!open && vertical}
          className="pointer-events-none absolute inset-x-0 top-52 bottom-18 z-10 mx-auto flex max-w-md items-start justify-end *:pointer-events-auto data-[compact=true]:pe-4 min-[832px]:inset-y-4 min-[832px]:right-4 min-[832px]:left-auto min-[832px]:w-md"
        >
          {activeLayout && (
            <ContextualInspection
              target={target}
              open={open}
              onOpenChange={setOpen}
              readSource={readSource}
              highlights={
                target === targets.invocation ? highlights.invocation : transferHighlights
              }
              invocationResolution={
                target === targets.invocation ? invocationResolution : undefined
              }
              resolveGitHubLink={fixtureLink}
            />
          )}
        </div>
      </div>
    </div>
  );
}

const meta = {
  title: 'Narys/Patterns/Contextual Inspection',
  component: Example,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  args: { selected: 'invocation', open: true, outcome: 'ready' },
  argTypes: {
    selected: { control: 'select', options: Object.keys(targets) },
    open: { control: 'boolean' },
    outcome: { control: false },
    read: { control: false },
  },
  render: (args) => <Example key={args.selected + args.open + args.outcome} {...args} />,
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

async function checkCanvas(element: HTMLElement) {
  const canvas = within(element);
  const zoom = await canvas.findByRole('status', { name: 'Zoom level' });
  const toolbar = canvas.getByRole('toolbar', { name: 'Canvas viewport' });
  const call = canvas.getByRole('group', { name: targets.invocation.node.label });
  const transfer = canvas.getByRole('group', { name: targets.transfer.node.label });
  return { canvas, zoom, toolbar, call, transfer };
}

const checkInspection: Story['play'] = async ({ args, canvasElement }) => {
  const { canvas, toolbar, call, transfer } = await checkCanvas(canvasElement);
  const target = targets[args.selected];
  await expect(canvasElement.querySelector('[data-selected=true]')).toHaveAttribute(
    'data-node-id',
    target.node.id,
  );
  if (!args.open) {
    await expect(
      canvas.getByRole('button', { name: 'Inspect source for ' + target.node.label }),
    ).toBeVisible();
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    return;
  }
  const inspector = await canvas.findByRole('region', { name: 'Inspector' });
  await expect(within(inspector).getByText(target.node.label)).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Close inspector' })).toBeVisible();
  if (args.outcome === 'ready') {
    await waitFor(() =>
      expect(inspector.querySelector('code')?.textContent).toBe(
        responses[args.selected].data.excerpt,
      ),
    );
    if (args.selected === 'invocation') {
      await expect(within(inspector).getByRole('link')).toHaveAttribute('href', reference);
      await expect(inspector).toHaveTextContent('whether the call ran');
    } else await expect(within(inspector).queryByRole('link')).toBeNull();
  } else {
    const text = {
      unavailable: 'Unavailable',
      pending: 'Loading source…',
      retry: 'Could not load the source.',
    };
    await expect(await within(inspector).findByText(text[args.outcome])).toBeVisible();
    await expect(inspector.querySelector('code, a')).toBeNull();
  }
  await waitFor(async () => {
    const panel = inspector.getBoundingClientRect();
    for (const item of [call, transfer, toolbar]) {
      const box = item.getBoundingClientRect();
      await expect(
        box.right <= panel.left || box.bottom <= panel.top || box.top >= panel.bottom,
      ).toBe(true);
    }
  });
};

export const Invocation: Story = { play: checkInspection };
export const Selected: Story = { args: { open: false }, play: checkInspection };
export const Transfer: Story = { args: { selected: 'transfer' }, play: checkInspection };
export const Loading: Story = { args: { outcome: 'pending' }, play: checkInspection };
export const Unavailable: Story = { args: { outcome: 'unavailable' }, play: checkInspection };
export const Retry: Story = { args: { outcome: 'retry' }, play: checkInspection };

export const Keyboard: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, zoom } = await checkCanvas(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(zoom).toHaveTextContent('120%'));
    const viewport = canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
    const transform = viewport?.style.transform;
    const details = await canvas.findByRole('button', { name: 'Source details' });
    details.focus();
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByText(sources.invocation.location.fileSha256)).toBeVisible();
    await userEvent.keyboard('{Escape}');
    const trigger = canvas.getByRole('button', { name: 'Inspect source for Save changed tasks' });
    await expect(trigger).toHaveFocus();
    await expect(canvasElement.querySelector('code, dd')).toBeNull();
    await expect(viewport?.style.transform).toBe(transform);
    await expect(canvasElement.querySelector('[data-selected=true]')).toHaveAttribute(
      'data-node-id',
      targets.invocation.node.id,
    );
    await userEvent.keyboard(' ');
    await expect(await canvas.findByText('Line 88')).toBeVisible();
    const agent = createAgent();
    await expect(agent.snapshot().map(({ label }) => label)).toContain('Close inspector');
    const result = await agent.act({ steps: [{ ref: 'Close inspector', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
    await expect(zoom).toHaveTextContent('120%');
  },
};

export const SwitchSelection: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const { canvas, call, transfer } = await checkCanvas(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Source details' }));
    await expect(await canvas.findByText(sources.invocation.location.fileSha256)).toBeVisible();
    await userEvent.click(transfer);
    await expect(await canvas.findByText('Line 71')).toBeVisible();
    await expect(canvasElement.querySelector('code')?.textContent).toBe(
      responses.transfer.data.excerpt,
    );
    await expect(canvas.queryByText('Line 88')).toBeNull();
    await expect(canvas.queryByRole('link', { name: /GitHub/ })).toBeNull();
    await expect(canvasElement.querySelector('dd')).toBeNull();
    call.focus();
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByText('Line 88')).toBeVisible();
    await expect(canvas.queryByText('Line 71')).toBeNull();
    const pane = canvasElement.querySelector<HTMLElement>('.react-flow__pane');
    if (!pane) throw new Error('Missing canvas');
    await userEvent.click(pane);
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(canvasElement.querySelector('[data-selected=true], code')).toBeNull();
  },
};

export const RetryRead: Story = {
  tags: ['!dev'],
  args: { outcome: 'retry' },
  play: async ({ canvasElement }) => {
    const { canvas } = await checkCanvas(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Retry' }));
    await expect(await canvas.findByText('Line 88')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Close inspector' })).toHaveFocus();
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

export const PriorScene: Story = {
  tags: ['!dev'],
  args: { selected: 'transfer', read: async () => earlierTransfer },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Could not load the source.');
    await expect(canvasElement.querySelector('code, dd')).toBeNull();
    await expect(canvas.queryByText('Verified excerpt')).toBeNull();
  },
};

export const InspectOnDemand: Story = {
  tags: ['!dev'],
  play: async ({ mount, args, canvasElement }) => {
    const signals: AbortSignal[] = [];
    const pending = replay('pending');
    const read: Read = (request, signal) => {
      signals.push(signal);
      return pending(request, signal);
    };
    const canvas = await mount(<Example {...args} open={false} read={read} />);
    const inspect = await canvas.findByRole('button', { name: /Inspect source for/ });
    await expect(signals).toHaveLength(0);
    await userEvent.click(inspect);
    await expect(await canvas.findByText('Loading source…')).toBeVisible();
    const first = signals.at(-1);
    await expect(first?.aborted).toBe(false);
    await userEvent.click(canvas.getByRole('button', { name: 'Close inspector' }));
    await expect(first?.aborted).toBe(true);
    await expect(canvas.queryByRole('alert')).toBeNull();
    await userEvent.click(inspect);
    await expect(await canvas.findByText('Loading source…')).toBeVisible();
    const second = signals.at(-1);
    await expect(second?.aborted).toBe(false);
    const pane = canvasElement.querySelector<HTMLElement>('.react-flow__pane');
    if (!pane) throw new Error('Missing canvas');
    await userEvent.click(pane);
    await expect(canvas.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(second?.aborted).toBe(true);
  },
};

export const LateResponse: Story = {
  tags: ['!dev'],
  play: async ({ mount, args }) => {
    let release: (() => void) | undefined;
    let pending: AbortSignal | undefined;
    const read: Read = async (request, signal) => {
      if (request === targets.transfer.request) return responses.transfer;
      pending = signal;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return responses.invocation;
    };
    const canvas = await mount(<Example {...args} read={read} />);
    await expect(await canvas.findByText('Loading source…')).toBeVisible();
    await userEvent.click(canvas.getByRole('group', { name: targets.transfer.node.label }));
    await expect(await canvas.findByText('Line 71')).toBeVisible();
    await expect(pending?.aborted).toBe(true);
    if (!release) throw new Error('Missing pending read');
    release();
    await new Promise(requestAnimationFrame);
    await expect(canvas.queryByText('Line 88')).toBeNull();
    await expect(canvas.queryByRole('link', { name: /GitHub/ })).toBeNull();
    await expect(canvas.getByText('Line 71')).toBeVisible();
  },
};
