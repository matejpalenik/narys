import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { nextCanvasArgs } from "./expandable-workflow-fixtures";
import { nextRuntimeLanes, nextSystemMap, uploadSystemMap } from "./runtime-boundary-fixtures";
import { layoutRuntimeLanes, layoutSystemMap } from "./runtime-boundary-layout";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Runtime boundary experiments",
  id: "narys-architecture-canvas-runtime-boundary-experiments",
  component: ExpandableWorkflowCanvas,
  args: { codeMap: true },
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ExpandableWorkflowCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RuntimeLanes: Story = {
  name: "Next.js #81088 · Browser and Server lanes",
  args: {
    ...nextCanvasArgs, title: "Prefetch across runtimes", initiallyExpanded: ["browser", "server"],
    workflow: nextRuntimeLanes, canvasLayout: layoutRuntimeLanes,
  },
};

export const SystemOverview: Story = {
  name: "Next.js #81088 · System overview",
  args: {
    ...nextCanvasArgs, title: "Prefetch system overview",
    workflow: nextSystemMap, canvasLayout: layoutSystemMap, keepOverviewOnComponentToggle: true,
  },
};

export const FourComponentSystem: Story = {
  name: "Upload service · Four-component example",
  args: {
    title: "Upload service", section: "System overview",
    summary: {
      before: "An illustrative system with a frontend, backend, database, and S3 bucket.",
      after: "An illustrative system with a frontend, backend, database, and S3 bucket.",
    },
    workflow: uploadSystemMap, canvasLayout: layoutSystemMap, keepOverviewOnComponentToggle: true,
  },
};
