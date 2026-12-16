import { type ArchitectureEdge, architectureEdge } from '@narys/ui/components/architecture-edge';
import {
  type ArchitectureFlowNode,
  architectureFlowOptions,
} from '@narys/ui/components/architecture-flow';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { Position, ReactFlow, type OnSelectionChangeFunc } from '@xyflow/react';
import { useCallback, useId, useState, useSyncExternalStore } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import { connections } from '../../fixtures/taskboard/connections.generated';

type Example = keyof typeof connections;
type Props = { example: Example; selected?: boolean };
const narrow = '(width < 984px)';

// Seed the first frame with the dimensions of these single-line specimens.
// React Flow measures the actual DOM handles on subsequent layout changes.
const layouts = {
  across: {
    source: { x: 16, y: 48, port: { position: Position.Right, x: 288, y: 32 } },
    target: { x: 680, y: 48, port: { position: Position.Left, x: -8, y: 32 } },
  },
  stacked: {
    source: { x: 16, y: 24, port: { position: Position.Bottom, x: 140, y: 72 } },
    target: { x: 16, y: 232, port: { position: Position.Top, x: 140, y: -8 } },
  },
};

function subscribe(onChange: () => void) {
  const media = window.matchMedia(narrow);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function Connection({ example, selected = false }: Props) {
  const vertical = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(narrow).matches,
    () => false,
  );
  const connection = connections[example];
  const edge = architectureEdge({ ...connection, dense: example === 'exception' });
  const [selection, setSelection] = useState<string | undefined>(selected ? edge.id : undefined);
  const onSelectionChange = useCallback<OnSelectionChangeFunc>(({ nodes, edges }) => {
    setSelection(edges[0]?.id ?? nodes[0]?.id);
  }, []);
  const nodes = (['source', 'target'] as const).map((type): ArchitectureFlowNode => {
    const node = connection[type];
    const id = type === 'source' ? edge.sourceHandle : edge.targetHandle;
    const { x, y, port } = (vertical ? layouts.stacked : layouts.across)[type];
    const anchor = { type, position: port.position, ...(id && { id }) };
    return {
      id: node.id,
      type: 'architecture',
      ariaLabel: node.label,
      selected: selection === node.id,
      position: { x, y },
      initialWidth: 288,
      initialHeight: 72,
      handles: [{ ...anchor, x: port.x, y: port.y, width: 8, height: 8 }],
      data: { node, handles: [anchor] },
    };
  });
  return (
    <div className="grid min-h-screen place-items-center">
      <div className={vertical ? 'h-88 w-80' : 'h-44 w-246'}>
        <ReactFlow<ArchitectureFlowNode, ArchitectureEdge>
          key={String(vertical)}
          id={useId()}
          {...architectureFlowOptions}
          forceColorMode={useCatalogColorScheme()}
          defaultNodes={nodes}
          defaultEdges={[{ ...edge, selected: selection === edge.id }]}
          onSelectionChange={onSelectionChange}
          nodesDraggable={false}
          multiSelectionKeyCode={null}
          selectionKeyCode={null}
          panOnDrag={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
        />
      </div>
    </div>
  );
}

const meta = {
  title: 'Narys/Components/Architecture Edge',
  component: Connection,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  argTypes: { example: { control: 'select', options: Object.keys(connections) } },
  render: (args) => <Connection key={args.example + String(args.selected)} {...args} />,
} satisfies Meta<typeof Connection>;
export default meta;
type Story = StoryObj<typeof meta>;

const expected = {
  dependency: ['Dependency', '2 4'],
  capability: ['Capability', 'none'],
  request: ['Configured request', '8 4'],
  implementation: ['Implementation', '8 4 2 4'],
  invocation: ['Potential invocations · 6 call sites', '8 4'],
  continuation: ['Continue', 'none'],
  exception: ['Exception', '8 4'],
} as const;

const checkConnection: Story['play'] = async ({ args: { example, selected }, canvasElement }) => {
  const canvas = within(canvasElement);
  const { source, target, edge } = connections[example];
  const [label, pattern] = expected[example];
  const group = await canvas.findByRole('group', {
    name: `${label} from ${source.label} to ${target.label}`,
  });
  // Measure after React Flow's ResizeObserver has positioned both handles.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const path = group.querySelector<SVGPathElement>('.react-flow__edge-path');
  const matrix = path?.getScreenCTM();
  if (!path || !matrix) throw new Error('Missing directed path');
  await expect(path).toHaveAttribute('stroke-dasharray', pattern);
  await expect(path).toHaveAttribute('marker-end', expect.stringContaining('type=arrow'));
  await expect(path).toHaveStyle({ strokeWidth: selected ? '2px' : '1px' });
  await expect(group.querySelector('.react-flow__edge-interaction')).toHaveAttribute(
    'stroke-width',
    '12',
  );
  const anchors = canvasElement.querySelectorAll<HTMLElement>('.react-flow__handle');
  await expect(anchors).toHaveLength(2);
  for (const handle of anchors) {
    await expect(handle).toHaveStyle({ width: '8px', height: '8px', pointerEvents: 'none' });
    await expect(handle).not.toHaveClass('connectable');
    const port = handle.classList.contains('source') ? 'sourcePortId' : 'targetPortId';
    await expect(handle.dataset.handleid).toBe(
      edge.kind === 'control-flow' ? edge[port] : undefined,
    );
    const box = handle.getBoundingClientRect();
    const point = path
      .getPointAtLength(port === 'sourcePortId' ? 0 : path.getTotalLength())
      .matrixTransform(matrix);
    const side = handle.dataset.handlepos;
    await expect(point.x).toBeCloseTo(
      side === 'right' ? box.right : side === 'left' ? box.left : box.x + 4,
    );
    await expect(point.y).toBeCloseTo(
      side === 'bottom' ? box.bottom : side === 'top' ? box.top : box.y + 4,
    );
  }
  if (example === 'exception' && !selected) await expect(canvas.queryByText(label)).toBeNull();
  else {
    const badge = await canvas.findByText(label);
    await expect(badge).toBeVisible();
    const { x, y, width, height } = badge.getBoundingClientRect();
    await expect(badge.ownerDocument.elementFromPoint(x + width / 2, y + height / 2)).toBe(badge);
  }
};

export const Dependency: Story = { args: { example: 'dependency' }, play: checkConnection };
export const Selected: Story = {
  args: { example: 'dependency', selected: true },
  play: checkConnection,
};
export const Capability: Story = { args: { example: 'capability' }, play: checkConnection };
export const ConfiguredRequest: Story = { args: { example: 'request' }, play: checkConnection };
export const Implementation: Story = { args: { example: 'implementation' }, play: checkConnection };
export const Aggregate: Story = { args: { example: 'invocation' }, play: checkConnection };
export const ContinueFlow: Story = { args: { example: 'continuation' }, play: checkConnection };
export const DenseException: Story = { args: { example: 'exception' }, play: checkConnection };

export const InspectConnection: Story = {
  tags: ['!dev'],
  args: { example: 'exception' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const edge = await canvas.findByRole('group', {
      name: 'Exception from Evaluation to ControlPoint',
    });
    const path = edge.querySelector('.react-flow__edge-path');
    // React Flow owns selection. Hosted nodes must not expose a second SDK toggle.
    const controls = createAgent()
      .snapshot()
      .filter((entry) => !entry.offPage);
    await expect(controls.map((entry) => entry.component)).not.toContain('toggle');
    await expect(canvas.queryByRole('button')).toBeNull();
    await userEvent.tab();
    await expect(edge).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByText('Exception')).toBeVisible();
    await expect(path).toHaveStyle({ strokeWidth: '2px' });
    await userEvent.keyboard('{Delete}{Escape}');
    await waitFor(() => expect(canvas.queryByText('Exception')).toBeNull());
    await expect(path).toHaveStyle({ strokeWidth: '1px' });
    const hit = edge.querySelector('.react-flow__edge-interaction');
    if (!hit) throw new Error('Missing edge interaction path');
    await userEvent.click(hit);
    await expect(await canvas.findByText('Exception')).toBeVisible();
  },
};
