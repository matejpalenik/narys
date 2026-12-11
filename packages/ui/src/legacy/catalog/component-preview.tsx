import type { ReactNode } from 'react';
import '../workspace/repository-canvas/posthog-purge-review.css';
import '../workspace/repository-canvas/expandable-workflow.css';
import '../workspace/repository-canvas/repository-file-index.css';
import '../workspace/repository-canvas/zipline-workflow-relationships.css';

export function CanvasTheme({ children }: { readonly children: ReactNode }) {
  return (
    <div className="narys posthog-review" data-direction="light" data-look="carbon" data-schematic>
      {children}
    </div>
  );
}

export function InspectorComponentPreview({ children }: { readonly children: ReactNode }) {
  return (
    <div className="stage" style={{ width: 'min(100%, 432px)', alignSelf: 'center' }}>
      {children}
    </div>
  );
}
