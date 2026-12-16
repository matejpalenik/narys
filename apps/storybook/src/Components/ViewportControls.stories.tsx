import {
  ArchitectureViewportControls,
  architectureFitOptions,
  architectureFlowOptions,
  type ArchitectureFlowNode,
} from '@narys/ui/components/architecture-flow';
import { layoutArchitectureGroup } from '@narys/ui/lib/architecture-group-layout';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { getViewportForBounds, ReactFlow, type Viewport } from '@xyflow/react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import { groups } from '../../fixtures/taskboard/groups.generated';

type Props = {
  initialZoom: number;
  example: 'expanded' | 'nested' | 'empty' | 'outline';
};

const expanded = layoutArchitectureGroup(groups.expanded.nodes, 288, new Map()).placements;
const invocation = groups.nested.nodes[2];
const nested = layoutArchitectureGroup(groups.nested.nodes, 288, new Map()).placements.map(
  (node) => ({ ...node, selected: node.id === invocation.id }),
);
const scenes = { expanded, nested, outline: expanded, empty: [] };

function Canvas({ initialZoom, example }: Props) {
  const nodes = scenes[example];
  const id = useId();
  const colorScheme = useCatalogColorScheme();
  const frame = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport>();
  useLayoutEffect(() => {
    const pane = frame.current;
    if (!pane) return;
    // The projected root encloses all its descendants, including their insets.
    const root = nodes[0];
    if (!root) {
      setViewport({ x: 0, y: 0, zoom: initialZoom });
      return;
    }
    if (!root.width || !root.height) throw new Error('Missing root dimensions');
    setViewport(
      getViewportForBounds(
        { ...root.position, width: root.width, height: root.height },
        pane.clientWidth,
        pane.clientHeight,
        initialZoom,
        initialZoom,
        architectureFitOptions.padding,
      ),
    );
  }, [nodes, initialZoom]);

  return (
    <div className="grid min-h-screen place-items-center">
      <div
        ref={frame}
        className="relative h-[min(100svh,27rem)] min-h-72 w-full max-w-160 overflow-hidden rounded-sm after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:border-border"
      >
        {viewport && (
          <ReactFlow<ArchitectureFlowNode>
            id={id}
            {...architectureFlowOptions}
            forceColorMode={colorScheme}
            defaultNodes={nodes}
            nodesDraggable={false}
            multiSelectionKeyCode={null}
            selectionKeyCode={null}
            defaultViewport={viewport}
          >
            <ArchitectureViewportControls outlineOpen={example === 'outline'} />
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

const meta = {
  title: 'Narys/Components/Viewport Controls',
  component: Canvas,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  args: { initialZoom: 1, example: 'expanded' },
  argTypes: { initialZoom: { control: false }, example: { control: false } },
  render: (args) => <Canvas key={args.example + args.initialZoom} {...args} />,
} satisfies Meta<typeof Canvas>;
export default meta;
type Story = StoryObj<typeof meta>;

async function controls(canvasElement: HTMLElement) {
  const toolbar = await within(canvasElement).findByRole('toolbar', { name: 'Canvas viewport' });
  const canvas = within(toolbar);
  return {
    toolbar,
    level: canvas.getByRole('status', { name: 'Zoom level' }),
    minus: canvas.getByRole('button', { name: 'Zoom out' }),
    plus: canvas.getByRole('button', { name: 'Zoom in' }),
    fit: canvas.getByRole('button', { name: 'Fit canvas' }),
  };
}

const checkToolbar: Story['play'] = async ({ args, canvasElement }) => {
  const { toolbar, minus, plus, fit, level } = await controls(canvasElement);
  await waitFor(async () => {
    await expect(level).toHaveTextContent(Math.round(args.initialZoom * 100) + '%');
    await expect(toolbar.offsetWidth).toBe(169);
    await expect(toolbar.offsetHeight).toBe(40);
  });
  await expect(level.offsetWidth).toBe(48);
  for (const button of [minus, plus, fit]) {
    await expect([button.offsetWidth, button.offsetHeight]).toEqual([32, 32]);
    await expect(button).toHaveAttribute('data-variant', 'ghost');
    await expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  }
  await expect([minus, plus, fit].filter((button) => button.tabIndex === 0)).toHaveLength(1);
  if (args.initialZoom !== 1) {
    const limited = args.initialZoom < 1 ? minus : plus;
    await expect(limited).toHaveAttribute('aria-disabled', 'true');
  }
};

export const Default: Story = { play: checkToolbar };
export const MinimumZoom: Story = { args: { initialZoom: 0.5 }, play: checkToolbar };
export const MaximumZoom: Story = { args: { initialZoom: 2 }, play: checkToolbar };
export const KeyboardFocus: Story = {
  play: async (context) => {
    await checkToolbar(context);
    const { minus, plus, fit, level } = await controls(context.canvasElement);
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await expect(minus).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(plus).toHaveFocus();
    await userEvent.keyboard('{End}');
    await expect(fit).toHaveFocus();
    await expect(level).toHaveTextContent('100%');
  },
};
export const NestedGroup: Story = {
  args: { example: 'nested' },
  play: async (context) => {
    await checkToolbar(context);
    await expect(context.canvasElement.querySelector('[data-selected=true]')).toHaveAttribute(
      'data-node-id',
      invocation.id,
    );
  },
};

export const Navigate: Story = {
  tags: ['!dev'],
  args: { example: 'nested' },
  play: async ({ canvasElement }) => {
    const { toolbar, minus, plus, fit, level } = await controls(canvasElement);
    const agent = createAgent();
    await expect(agent.snapshot().map(({ label }) => label)).toEqual(
      expect.arrayContaining(['Zoom out', 'Zoom in', 'Fit canvas']),
    );
    const root = canvasElement.querySelector('[data-architecture-group]');
    const pane = canvasElement.querySelector('.react-flow');
    if (!root || !pane) throw new Error('Missing projected group or canvas');
    const result = await agent.act({ steps: [{ ref: 'Zoom in', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(async () => {
      await expect(level).toHaveTextContent('120%');
      await expect(root.getBoundingClientRect().width).toBeCloseTo(288 * 1.2);
    });
    await userEvent.click(plus);
    await expect(level).toHaveTextContent('144%');
    await userEvent.keyboard('{Home}');
    await expect(minus).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(level).toHaveTextContent('120%');
    await userEvent.keyboard('{ArrowLeft}');
    await expect(fit).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => {
      const bounds = root.getBoundingClientRect();
      const frame = pane.getBoundingClientRect();
      await expect(bounds.left).toBeGreaterThanOrEqual(frame.left + 15);
      await expect(bounds.right).toBeLessThanOrEqual(frame.right - 15);
      await expect(bounds.top).toBeGreaterThanOrEqual(frame.top + 15);
      await expect(bounds.bottom).toBeLessThanOrEqual(toolbar.getBoundingClientRect().top - 15);
      await expect(level).not.toHaveTextContent('120%');
    });
    await expect(fit).toHaveFocus();
    await expect(canvasElement.querySelector('[data-selected=true]')).toHaveAttribute(
      'data-node-id',
      invocation.id,
    );
  },
};

export const ZoomLimits: Story = {
  tags: ['!dev'],
  args: { initialZoom: 0.5 },
  parameters: { verifyRtl: true },
  play: async ({ canvasElement }) => {
    const { minus, plus, level } = await controls(canvasElement);
    await userEvent.click(minus);
    await expect(level).toHaveTextContent('50%');
    await userEvent.keyboard('{ArrowLeft}');
    await expect(plus).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(level).toHaveTextContent('60%');
    await expect(minus).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter>7/}');
    await expect(plus).toHaveFocus();
    await expect(plus).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(plus);
    await expect(level).toHaveTextContent('200%');
    await userEvent.click(minus);
    await expect(level).toHaveTextContent('167%');
    await expect(plus).not.toHaveAttribute('aria-disabled', 'true');
  },
};

const hidden: Story['play'] = async ({ canvasElement }) => {
  await expect(canvasElement.querySelector('.react-flow')).toBeInTheDocument();
  await expect(within(canvasElement).queryByRole('toolbar')).toBeNull();
};

export const Empty: Story = { tags: ['!dev'], args: { example: 'empty' }, play: hidden };
export const Outline: Story = { tags: ['!dev'], args: { example: 'outline' }, play: hidden };
