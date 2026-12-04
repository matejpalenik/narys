import { patternCanvas, type PatternFragment, type PatternNode, type PatternRelationship } from "./pattern-graph";
import snapshot from "./narys-repository-canvas.json";

export const narysRepositoryGraph: PatternFragment = {
  nodes: snapshot.nodes.map(({ sources: [primary, ...other], type, ...node }) => ({
    ...node, type: type as PatternNode["type"], sources: [primary, ...other],
  })),
  relationships: snapshot.relationships.map(({ sources: [primary, ...other], type, route, ...relationship }) => ({
    ...relationship, type: type as PatternRelationship["type"], route: route as PatternRelationship["route"],
    sources: [primary, ...other],
  })),
};
export const narysRepositoryCanvas = patternCanvas(narysRepositoryGraph, snapshot.repository, snapshot.revision);
export const narysRepositoryIndex = { ...narysRepositoryCanvas.repositoryIndex, paths: snapshot.paths };
export const narysRepositorySnapshot = {
  repository: snapshot.repository,
  revision: snapshot.revision,
  url: "https://github.com/" + snapshot.repository + "/tree/" + snapshot.revision,
};
