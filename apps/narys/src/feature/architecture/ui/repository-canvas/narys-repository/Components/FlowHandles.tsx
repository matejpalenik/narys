import { Handle, Position } from '@xyflow/react';

export function FlowHandles({
  childPreviews = false,
}: {
  readonly childPreviews?: boolean | undefined;
}) {
  const headerCenter = childPreviews ? { top: 28 } : undefined;
  return (
    <>
      <Handle type="target" position={Position.Top} id="top" isConnectable={false} />
      <Handle
        type="target"
        position={Position.Left}
        id="left-in"
        style={headerCenter}
        isConnectable={false}
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right-in"
        style={{ top: childPreviews ? 15 : '26%' }}
        isConnectable={false}
      />
      <Handle type="source" position={Position.Bottom} id="bottom" isConnectable={false} />
      <Handle type="target" position={Position.Bottom} id="bottom-in" isConnectable={false} />
      <Handle type="source" position={Position.Top} id="top-out" isConnectable={false} />
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        style={headerCenter}
        isConnectable={false}
      />
      <Handle
        type="source"
        position={Position.Left}
        id="left"
        style={headerCenter}
        isConnectable={false}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="cross-right"
        style={{ top: '30%' }}
        isConnectable={false}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="cross-left-in"
        style={{ top: '30%' }}
        isConnectable={false}
      />
      <Handle
        type="source"
        position={Position.Left}
        id="cross-left"
        style={{ top: '72%' }}
        isConnectable={false}
      />
      <Handle
        type="target"
        position={Position.Right}
        id="cross-right-in"
        style={{ top: '72%' }}
        isConnectable={false}
      />
    </>
  );
}
