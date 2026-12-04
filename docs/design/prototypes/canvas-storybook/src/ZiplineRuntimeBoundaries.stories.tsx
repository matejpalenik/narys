import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { layoutRuntimeLanes, layoutSystemMap } from "./runtime-boundary-layout";
import { ziplineRepositoryIndex, ziplineRepositoryMap } from "./zipline-repository-map";
import { ziplineRuntimeLanes, ziplineSnapshot, ziplineSystemMap } from "./zipline-runtime-fixture";

const scope = "Zipline v4.8.4 · One small-file upload with PostgreSQL and S3 configured.";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Runtime boundary experiments/Zipline",
  id: "narys-architecture-canvas-runtime-boundary-experiments-zipline",
  component: ExpandableWorkflowCanvas,
  args: {
    snapshot: ziplineSnapshot,
    title: "Upload a file",
    section: "Upload a file",
    summary: { before: scope, after: scope },
    codeMap: true,
  },
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ExpandableWorkflowCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SystemOverview: Story = {
  name: "Component overview",
  args: { workflow: ziplineSystemMap, canvasLayout: layoutSystemMap, keepOverviewOnComponentToggle: true },
};

export const RuntimeLanes: Story = {
  name: "Runtime lanes",
  args: {
    workflow: ziplineRuntimeLanes,
    canvasLayout: layoutRuntimeLanes,
    initiallyExpanded: ["browser", "api", "postgres", "s3"],
  },
};

const repositoryScope = `Zipline v4.8.4 · Explore the components or find one of ${ziplineRepositoryIndex.paths.length} tracked files in the Code map.`;

export const FullRepository: Story = {
  name: "Full repository",
  args: {
    title: "Zipline architecture",
    section: "Repository overview",
    summary: { before: repositoryScope, after: repositoryScope },
    workflow: ziplineRepositoryMap,
    canvasLayout: layoutSystemMap,
    repositoryIndex: ziplineRepositoryIndex,
    keepOverviewOnComponentToggle: true,
  },
};
