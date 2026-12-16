'use client';

import type { Node, PrimaryNode } from '@narys/projection/model';
import { ReactFlow, type OnNodesChange } from '@xyflow/react';
import { useCallback, useId, useMemo, useState } from 'react';
import { architectureFlowOptions, type ArchitectureFlowNode } from '#components/architecture-flow';
import type { NodeControls } from '#components/architecture-node';
import { groupMeasureKey, layoutArchitectureGroup } from '#lib/architecture-group-layout';

type GroupViewProps = {
  readonly nodes: readonly PrimaryNode[];
  readonly width: number;
  readonly expansionFor?: (id: string) => NodeControls['expansion'];
  readonly selectedId: string | null;
  readonly onSelectedChange: (id: string | null) => void;
};

// A single membership view. The containing screen supplies the projected scope.
export function ArchitectureGroupView({
  nodes,
  width,
  selectedId,
  expansionFor,
  onSelectedChange,
}: GroupViewProps) {
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const measure = useCallback((node: Node, height: number) => {
    const key = groupMeasureKey(node);
    if (height <= 0) return;
    setHeights((current) =>
      current.get(key) === height ? current : new Map(current).set(key, height),
    );
  }, []);
  const layout = useMemo(
    () => layoutArchitectureGroup(nodes, width, heights, expansionFor),
    [nodes, width, heights, expansionFor],
  );
  const placements = useMemo(
    () =>
      layout.placements.map((placement) => ({
        ...placement,
        data: placement.data.controls ? placement.data : { ...placement.data, measure },
        selected: placement.id === selectedId,
      })),
    [layout, selectedId, measure],
  );
  const onNodesChange = useCallback<OnNodesChange<ArchitectureFlowNode>>(
    (changes) => {
      const selections = changes.getByType('select');
      if (selections.length)
        onSelectedChange(selections.find((change) => change.selected)?.id ?? null);
    },
    [onSelectedChange],
  );

  return (
    <div style={{ width: width + 32, height: layout.height + 24 }}>
      <ReactFlow<ArchitectureFlowNode>
        id={useId()}
        {...architectureFlowOptions}
        nodes={placements}
        onNodesChange={onNodesChange}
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
  );
}
