'use client';

import type { Node } from '@narys/projection/model';
import {
  Panel,
  useNodesStore,
  useOptionsStore,
  useReactFlow,
  useViewportStore,
  useUpdateNodeInternals,
  type FitViewOptions,
  type Node as FlowNode,
  type NodeProps,
  type ReactFlowProps,
} from '@xyflow/react';
import '@xyflow/react/style.css';
import { memo, useCallback, useEffect } from 'react';
import { ArchitectureEdge } from '#components/architecture-edge';
import { ArchitectureGroup } from '#components/architecture-group';
import { ArchitectureNode, type NodeControls } from '#components/architecture-node';
import { ConnectionHandle, type ConnectionHandleProps } from '#components/connection-handle';
import { ViewportControls } from '#components/viewport-controls';

export type ArchitectureFlowNode = FlowNode<
  {
    node: Node;
    handles: readonly ConnectionHandleProps[];
    fillWidth?: boolean;
    controls?: NodeControls;
    measure?: (node: Node, height: number) => void;
  },
  'architecture'
>;

export const ArchitectureFlowNode = memo(function ArchitectureFlowNode({
  data,
  parentId,
  selected,
}: NodeProps<ArchitectureFlowNode>) {
  const { node, measure } = data;
  const refresh = useUpdateNodeInternals();
  useEffect(() => {
    if (data.controls) refresh(node.id);
  }, [node.id, data.controls, data.handles, refresh]);
  const measureRef = useCallback(
    (element: HTMLElement | null) => {
      if (!element || !measure) return;
      // Reflow ancestors after this resize notification, including when a web font wraps a label.
      let frame = 0;
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => measure(node, element.offsetHeight));
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    },
    [node, measure],
  );
  return (
    <>
      {!data.controls && node.identity === 'primary' && node.mode === 'expanded' ? (
        <ArchitectureGroup node={node} selected={selected} labelRef={measureRef} />
      ) : (
        <ArchitectureNode
          ref={measureRef}
          {...(data.controls && { controls: data.controls })}
          node={node}
          selected={selected}
          className={parentId || measure || data.fillWidth ? 'w-full' : ''}
        />
      )}
      {data.handles.map((handle) => (
        <ConnectionHandle key={handle.id ?? handle.type} {...handle} />
      ))}
    </>
  );
});

// Leave 16 px above and below the 40 px toolbar when fitting the graph.
export const architectureFitOptions = {
  padding: { x: '16px', top: '16px', bottom: '72px' },
} satisfies FitViewOptions;

export function ArchitectureViewportControls({
  outlineOpen = false,
  fitOptions = architectureFitOptions,
}: {
  outlineOpen?: boolean;
  fitOptions?: FitViewOptions;
}) {
  const populated = useNodesStore((state) => state.nodes.some((node) => !node.hidden));
  const zoom = useViewportStore((state) => state.transform[2]);
  const minZoom = useOptionsStore((state) => state.minZoom);
  const maxZoom = useOptionsStore((state) => state.maxZoom);
  // The initial fit would overwrite the first zoom. User-initiated fits keep focus.
  const initialFit = useOptionsStore((state) => state.fitViewQueued && !state.fitViewResolver);
  const { zoomIn, zoomOut, fitView, viewportInitialized } = useReactFlow();
  if (outlineOpen || !populated || !viewportInitialized || initialFit) return null;

  return (
    <Panel position="bottom-left" className="nopan nowheel m-4! rtl:[direction:rtl]">
      <ViewportControls
        zoom={zoom}
        minZoom={minZoom}
        maxZoom={maxZoom}
        onZoomOut={() => void zoomOut()}
        onZoomIn={() => void zoomIn()}
        onFit={() => void fitView(fitOptions)}
      />
    </Panel>
  );
}

/** Leave positions and viewport policy to the host. */
export const architectureFlowOptions = {
  nodeTypes: { architecture: ArchitectureFlowNode },
  edgeTypes: { architecture: ArchitectureEdge },
  nodesConnectable: false,
  edgesReconnectable: false,
  deleteKeyCode: null,
  // Selecting a boundary must not raise it above the members it encloses.
  elevateNodesOnSelect: false,
  // An elevated SVG would paint the selected path over its HTML label.
  elevateEdgesOnSelect: false,
  className: String.raw`bg-background! [--xy-attribution-background-color:var(--background)] [&_.react-flow\_\_attribution_a]:text-muted-foreground!`,
} satisfies ReactFlowProps<ArchitectureFlowNode, ArchitectureEdge>;
