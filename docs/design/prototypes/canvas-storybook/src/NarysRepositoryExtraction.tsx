import { useRepositoryIntl } from "./narys-repository/repository-intl";
import { ExpandableWorkflowCanvas, type WorkflowCanvasPresentation } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { narysRepositoryCanvas, narysRepositoryIndex, narysRepositorySnapshot } from "./narys-repository-fixture";
import { RepositoryDesignContext, type RepositoryDesignDirection } from "./repository-design-direction";
import { fileTargets } from "./narys-component-fixture.json";
import "./zipline-workflow-relationships.css";

const sourceNavigation = {
  ...narysRepositoryCanvas.sourceNavigation,
  fileIds: new Map([...narysRepositoryCanvas.sourceNavigation.fileIds, ...Object.entries(fileTargets)]),
};
const layoutWithStableGroupWidths: typeof narysRepositoryCanvas.canvasLayout = (flow, expanded, title) =>
  narysRepositoryCanvas.canvasLayout(flow, expanded, title, true);

export function NarysRepositoryExtraction({ direction, presentation, dragFromCard }: {
  readonly direction?: RepositoryDesignDirection;
  readonly presentation?: WorkflowCanvasPresentation;
  readonly dragFromCard?: boolean;
}) {
  const { t } = useRepositoryIntl();
  return <RepositoryDesignContext.Provider value={direction}>
    <ExpandableWorkflowCanvas {...narysRepositoryCanvas} title={t("canvasRepository")} section="Ontology-guided extraction"
      snapshot={narysRepositorySnapshot} repositoryIndex={narysRepositoryIndex} sourceNavigation={sourceNavigation}
      canvasLayout={dragFromCard ? layoutWithStableGroupWidths : narysRepositoryCanvas.canvasLayout}
      presentation={presentation} hideHeading codeMap nodeFocus fitOverview={direction === undefined}
      preserveViewportOnToggle movableNodes dragFromCard={dragFromCard} />
  </RepositoryDesignContext.Provider>;
}
