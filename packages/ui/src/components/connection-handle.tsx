'use client';

import { Handle, Position } from '@xyflow/react';
import { cn } from '#lib/utils';

export type ConnectionHandleProps = {
  readonly id?: string;
  readonly type: 'source' | 'target';
  readonly position: Position;
  readonly offsetX?: number;
  readonly offsetY?: number;
};

const offsets = {
  [Position.Right]: '-right-1!',
  [Position.Left]: '-left-1!',
  [Position.Bottom]: '-bottom-1!',
  [Position.Top]: '-top-1!',
};

export function ConnectionHandle({ offsetX, offsetY, ...props }: ConnectionHandleProps) {
  const internal = offsetX !== undefined && offsetY !== undefined;
  return (
    <Handle
      {...props}
      style={{ left: offsetX, top: offsetY }}
      aria-hidden="true"
      isConnectable={false}
      isConnectableStart={false}
      isConnectableEnd={false}
      className={cn(
        'size-2! rounded-full! border! border-[color:var(--muted-foreground)]! bg-background!',
        internal
          ? 'right-auto! bottom-auto! -translate-x-1/2 -translate-y-1/2 transform-none!'
          : offsets[props.position],
      )}
    />
  );
}
