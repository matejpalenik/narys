import type { ComponentProps } from 'react';
import { useRepositoryIntl } from "../workspace/repository-canvas/narys-repository/repository-intl";
import { ExpandableWorkflowCanvas, type WorkflowCanvasPresentation } from "../workspace/repository-canvas/narys-repository/Components/ExpandableWorkflowCanvas";
import { RepositoryDesignContext, type RepositoryDesignDirection } from "../workspace/repository-canvas/repository-design-direction";
import "../workspace/repository-canvas/zipline-workflow-relationships.css";

type WorkflowCanvasProps = ComponentProps<typeof ExpandableWorkflowCanvas>;

export function NarysRepositoryExtraction({ canvas, layoutWithStableGroupWidths, direction, presentation, dragFromCard }: {
  readonly canvas: Omit<WorkflowCanvasProps, 'title' | 'section'>;
  readonly layoutWithStableGroupWidths?: WorkflowCanvasProps['canvasLayout'];
  readonly direction?: RepositoryDesignDirection;
  readonly presentation?: WorkflowCanvasPresentation;
  readonly dragFromCard?: boolean;
}) {
  const { t } = useRepositoryIntl();
  return <RepositoryDesignContext.Provider value={direction}>
    <ExpandableWorkflowCanvas {...canvas} title={t("canvasRepository")} section="Ontology-guided extraction"
      canvasLayout={dragFromCard ? layoutWithStableGroupWidths ?? canvas.canvasLayout : canvas.canvasLayout}
      presentation={presentation} hideHeading codeMap nodeFocus fitOverview={direction === undefined}
      preserveViewportOnToggle movableNodes dragFromCard={dragFromCard} />
  </RepositoryDesignContext.Provider>;
}
