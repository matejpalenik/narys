import { narysRepositoryCanvas, narysRepositoryIndex, narysRepositorySnapshot } from "../narys-repository-fixture";

export const workflow = narysRepositoryCanvas.workflow();
export const overview = narysRepositoryCanvas.canvasLayout(workflow, new Set(), "Narys repository");
export const navigation = narysRepositoryCanvas.sourceNavigation;
export const snapshot = narysRepositorySnapshot;
export const repository = narysRepositoryIndex;
export const server = overview.diagram.states.find(({ id }) => id === "server")!;
export const sqlite = overview.diagram.states.find(({ id }) => id === "sqlite")!;
export const provider = overview.diagram.states.find(({ id }) => id === "models")!;
export const serverLinks = navigation.links.get(server.id) ?? [];
export const serverPath = "apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts";
