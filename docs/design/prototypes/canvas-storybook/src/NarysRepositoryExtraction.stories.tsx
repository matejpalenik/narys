import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./ExpandableWorkflowCanvas";
import { patternCanvas, type PatternFragment, type PatternNode, type PatternRelationship } from "./pattern-graph";
import { RepositoryOnboardingPreview } from "./RepositoryOnboardingPreview";
import snapshot from "./narys-repository-canvas.json";
import "./zipline-workflow-relationships.css";

const graph: PatternFragment = {
  nodes: snapshot.nodes.map(({ sources: [primary, ...other], type, ...node }) => ({
    ...node, type: type as PatternNode["type"], sources: [primary, ...other],
  })),
  relationships: snapshot.relationships.map(({ sources: [primary, ...other], type, route, ...relationship }) => ({
    ...relationship, type: type as PatternRelationship["type"], route: route as PatternRelationship["route"],
    sources: [primary, ...other],
  })),
};
const canvas = patternCanvas(graph, snapshot.repository, snapshot.revision);
const repositoryIndex = { ...canvas.repositoryIndex, paths: snapshot.paths };
const sourceNavigation = {
  ...canvas.sourceNavigation,
  fileIds: new Map([...canvas.sourceNavigation.fileIds, ...Object.entries(snapshot.fileTargets)]),
};
const sourceSnapshot = {
  repository: snapshot.repository,
  revision: snapshot.revision,
  url: "https://github.com/" + snapshot.repository + "/tree/" + snapshot.revision,
};
function NarysRepositoryExtraction() {
  return <ExpandableWorkflowCanvas {...canvas} title="Narys repository" section="Ontology-guided extraction"
    snapshot={sourceSnapshot} repositoryIndex={repositoryIndex} sourceNavigation={sourceNavigation}
    hideHeading codeMap nodeFocus fitOverview preserveViewportOnToggle movableNodes />;
}

const meta = {
  title: "Narys/Architecture canvas/Ontology-guided extraction/Narys",
  component: NarysRepositoryExtraction,
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta<typeof NarysRepositoryExtraction>;

export default meta;
export const FullRepository: StoryObj<typeof meta> = { name: "Full repository" };

const onboarding = { snapshot: sourceSnapshot, branch: "main", repositoryIndex };

export const RepositoryOnboarding: StoryObj<typeof meta> = {
  name: "Repository onboarding",
  render: () => <RepositoryOnboardingPreview {...onboarding} initialPhase="confirm" />,
};

export const IndexingRepository: StoryObj<typeof meta> = {
  name: "Indexing repository",
  render: () => <RepositoryOnboardingPreview {...onboarding} initialPhase="indexing" />,
};

export const ReturnToPinnedFiles: StoryObj<typeof meta> = {
  name: "Return to pinned Files",
  render: () => <RepositoryOnboardingPreview {...onboarding} initialPhase="files" />,
};
