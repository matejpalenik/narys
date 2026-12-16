'use client';

import { Item } from '#components/item';
import { cn } from '#lib/utils';

type FrameProps = React.ComponentProps<typeof Item> & {
  nodeId: string;
  selected: boolean;
};

export function ArchitectureNodeFrame({
  nodeId,
  selected,
  className,
  children,
  ...props
}: FrameProps) {
  return (
    <Item
      {...props}
      data-node-id={nodeId}
      data-selected={selected}
      className={cn(
        'relative flex-col flex-nowrap items-start rounded-sm border-0 text-start font-sans',
        'before:pointer-events-none before:absolute before:inset-0 before:rounded-[inherit] before:border before:border-border',
        'data-[selected=true]:before:border-card-foreground focus-visible:ring-0 focus-visible:before:border-2 focus-visible:before:border-dashed focus-visible:before:border-card-foreground',
        '[:focus-visible>&]:before:border-2 [:focus-visible>&]:before:border-dashed [:focus-visible>&]:before:border-card-foreground',
        className,
      )}
    >
      {children}
      {selected && (
        <span
          data-slot="selection-indicator"
          aria-hidden="true"
          className="pointer-events-none absolute start-0 top-1/2 h-6 w-1 -translate-y-1/2 bg-action"
        />
      )}
    </Item>
  );
}
