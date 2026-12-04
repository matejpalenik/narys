import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { layoutSystemMap } from "./runtime-boundary-layout";
import type { WorkflowRelationships } from "./workflow-relationships";
import { ZiplineRelationshipOverview } from "./ZiplineRelationshipOverview";
import { ziplineSemanticBoard } from "./zipline-semantic-map";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import { ziplineRelationshipFlow, ziplineWorkflowRelationships } from "./zipline-workflow-relationships";

const workflow = () => ziplineRelationshipFlow;
const inline: WorkflowRelationships = { mode: "inline", items: ziplineWorkflowRelationships };
const arrows: WorkflowRelationships = { mode: "arrows", items: ziplineWorkflowRelationships };
function RelationshipExperiment({ approach }: { readonly approach: "inline" | "arrows" | "overview" }) {
  if (approach === "overview") return <ZiplineRelationshipOverview />;
  const summary = approach === "inline"
    ? "Open Zipline server in the Code map. Expand startup or sign-in to follow a named reference."
    : "Open Zipline server in the Code map. Expand startup or sign-in to see dashed arrows to related components.";
  return <ExpandableWorkflowCanvas snapshot={ziplineSnapshot} title="Zipline architecture" section="Repository overview"
    summary={{ before: summary, after: summary }} workflow={workflow} canvasLayout={layoutSystemMap}
    repositoryIndex={ziplineSemanticBoard.repositoryIndex} sourceNavigation={ziplineSemanticBoard.navigation}
    codeMap preserveViewportOnToggle relationships={approach === "inline" ? inline : arrows} />;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Runtime boundary experiments/Zipline/Workflow relationships",
  id: "narys-architecture-canvas-runtime-boundary-experiments-zipline-workflow-relationships",
  component: RelationshipExperiment,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof RelationshipExperiment>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InlineReferences: Story = { name: "Inline references", args: { approach: "inline" } };
export const RelationshipArrows: Story = { name: "Relationship arrows", args: { approach: "arrows" } };
export const FloatingWorkflows: Story = { name: "Relationship graph · Floating workflows", args: { approach: "overview" } };
