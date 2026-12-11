import type { FlowCard } from '@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/flow-types';
import { narysRepositoryCanvas, narysRepositoryIndex, narysRepositorySnapshot } from "../narys-repository-fixture";
import { fileTargets } from '../narys-component-fixture.json';

export const workflow = narysRepositoryCanvas.workflow();
export const overview = narysRepositoryCanvas.canvasLayout(workflow, new Set(), "Narys repository");
export const navigation = narysRepositoryCanvas.sourceNavigation;
export const snapshot = narysRepositorySnapshot;
export const repository = narysRepositoryIndex;
export const repositoryCanvasExample = {
  ...narysRepositoryCanvas,
  snapshot,
  repositoryIndex: repository,
  sourceNavigation: {
    ...navigation,
    fileIds: new Map([...navigation.fileIds, ...Object.entries(fileTargets)]),
  },
};
export const layoutWithStableGroupWidths: typeof narysRepositoryCanvas.canvasLayout = (flow, expanded, title) =>
  narysRepositoryCanvas.canvasLayout(flow, expanded, title, true);
export const server = overview.diagram.states.find(({ id }) => id === "server")!;
export const sqlite = overview.diagram.states.find(({ id }) => id === "sqlite")!;
export const provider = overview.diagram.states.find(({ id }) => id === "models")!;
export const serverLinks = navigation.links.get(server.id) ?? [];
export const serverPath = "apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts";

export const previewNodes: FlowCard[] = [
  { id: server.id, type: "state", width: 300, height: 56, position: { x: 0, y: 0 }, style: { pointerEvents: "auto" },
    data: { state: server, selected: false, located: false, focused: false, onSelect: () => {} } },
  { id: sqlite.id, type: "state", width: 300, height: 56, position: { x: 380, y: 115 }, style: { pointerEvents: "auto" },
    data: { state: sqlite, selected: false, located: false, focused: false, onSelect: () => {} } },
];
