import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { FirstMapCoverage, FirstMapUnavailable as UnavailableState } from "./FirstMapCoverage";
import { RepositoryOnboardingPreview } from "./RepositoryOnboardingPreview";
import { narysRepositoryGraph, narysRepositoryIndex, narysRepositorySnapshot } from "./narys-repository-fixture";
import { patternCanvas } from "./pattern-graph";
import "./zipline-workflow-relationships.css";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Ontology-guided extraction/Narys",
  id: "narys-architecture-canvas-ontology-guided-extraction-narys",
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const onboarding = {
  snapshot: narysRepositorySnapshot,
  branch: "main",
  repositoryIndex: narysRepositoryIndex,
};

export const RepositoryOnboarding: Story = {
  name: "Repository onboarding",
  render: () => <RepositoryOnboardingPreview {...onboarding} initialPhase="confirm" />,
};

export const IndexingRepository: Story = {
  name: "Indexing repository",
  render: () => <RepositoryOnboardingPreview {...onboarding} initialPhase="indexing" />,
};

export const ReturnToPinnedFiles: Story = {
  name: "Return to pinned Files",
  render: () => <RepositoryOnboardingPreview {...onboarding} initialPhase="files" />,
};

const checkedNodeIds = new Set([
  "browser", "browser-setup", "choose-path", "send-setup",
  "server", "setup", "validate", "reject", "configure", "authorize", "pin", "persist",
  "sqlite", "setup-tx", "write-workspace", "write-grant", "write-job",
]);
const { repository, revision } = narysRepositorySnapshot;
const partialCanvas = patternCanvas({
  nodes: narysRepositoryGraph.nodes.filter(node => checkedNodeIds.has(node.id)),
  relationships: narysRepositoryGraph.relationships.filter(edge => checkedNodeIds.has(edge.from) && checkedNodeIds.has(edge.to)),
}, repository, revision);
const firstMap = {
  title: "Narys repository", section: "Ontology-guided extraction", snapshot: narysRepositorySnapshot,
  repositoryIndex: { ...narysRepositoryIndex, areas: {} }, hideHeading: true, codeMap: true,
};
const emptyWorkflow = () => ({ states: [], transitions: [], exit: "" });

export const FirstMapPartialCoverage: Story = {
  name: "First map · Partial coverage",
  render: () => <ExpandableWorkflowCanvas {...partialCanvas} {...firstMap}
    projectActions={<FirstMapCoverage revision={revision} />}
    nodeFocus fitOverview preserveViewportOnToggle movableNodes />,
};

export const FirstMapUnavailable: Story = {
  name: "First map · Unavailable",
  render: () => <ExpandableWorkflowCanvas {...firstMap} workflow={emptyWorkflow}
    projectActions={<FirstMapCoverage revision={revision} unavailable />}
    emptyState={<UnavailableState revision={revision} />} />,
};
