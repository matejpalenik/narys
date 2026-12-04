import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import {
  layoutZiplineInlineRelationshipGraph,
  ziplineInlineRelationshipFiles,
  ziplineInlineRelationshipFlow,
  ziplineInlineRelationshipNavigation,
} from "./zipline-inline-relationship-graph";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import { ziplineSchemaEffects } from "./zipline-schema-graph";
import { ziplineWorkflowRelationships } from "./zipline-workflow-relationships";
import "./zipline-workflow-relationships.css";

const summary = "Expand a workflow to see its steps. Follow named references to related workflows or database tables.";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Relationship graph",
  component: ExpandableWorkflowCanvas,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ExpandableWorkflowCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ExpandableWorkflows: Story = {
  name: "Expandable workflows",
  args: {
    snapshot: ziplineSnapshot,
    title: "Workflow relationships",
    section: "Repository overview",
    summary: { before: summary, after: summary },
    workflow: () => ziplineInlineRelationshipFlow,
    canvasLayout: layoutZiplineInlineRelationshipGraph,
    repositoryIndex: ziplineInlineRelationshipFiles,
    sourceNavigation: ziplineInlineRelationshipNavigation,
    codeMap: true,
    preserveViewportOnToggle: true,
    movableNodes: true,
    relationships: { mode: "inline-toggle", items: [...ziplineWorkflowRelationships, ...ziplineSchemaEffects] },
  },
  parameters: { __id: "narys-architecture-canvas-runtime-boundary-experiments-zipline-workflow-relationships--expandable-workflows" },
};
