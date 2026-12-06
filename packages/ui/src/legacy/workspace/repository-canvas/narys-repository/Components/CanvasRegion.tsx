import { memo } from 'react';
import type { NodeProps } from '@xyflow/react';
import type { TransactionBox } from './flow-types';

export const CanvasRegion = memo(function CanvasRegion({ data }: NodeProps<TransactionBox>) {
  return <CanvasRegionFrame {...data} />;
});

export function CanvasRegionFrame(data: TransactionBox['data']) {
  return (
    <div
      className="posthog-transaction"
      data-flow-region={data.kind}
      data-region-emphasis={data.emphasis}
      data-header-attached={data.headerAttached || undefined}
      aria-current={data.emphasis === 'active' || undefined}
    >
      {!data.headerAttached && data.label}
    </div>
  );
}
