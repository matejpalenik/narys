'use client';

import type { PrimaryNode } from '@narys/projection/model';
import { ArchitectureNodeFrame } from '#components/architecture-node-frame';
import { cn } from '#lib/utils';

type ArchitectureGroupProps = {
  readonly node: PrimaryNode;
  readonly labelRef?: React.Ref<HTMLSpanElement>;
  readonly selected: boolean;
  readonly className?: string;
};

// React Flow positions the members as separate nodes relative to this boundary.
export function ArchitectureGroup({ node, selected, className, labelRef }: ArchitectureGroupProps) {
  if (node.mode !== 'expanded') return null;
  return (
    <ArchitectureNodeFrame
      nodeId={node.id}
      selected={selected}
      data-architecture-group=""
      className={cn('h-full w-full min-w-56 gap-3 bg-muted p-4 text-foreground', className)}
    >
      <span
        ref={labelRef}
        className="w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]"
        dir="auto"
      >
        {node.label}
      </span>
    </ArchitectureNodeFrame>
  );
}
