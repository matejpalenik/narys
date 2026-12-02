import type { Meta, StoryObj } from "@storybook/react-vite";
import { ZiplineAlgorithmExperiment } from "./ZiplineAlgorithmExperiment";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Runtime boundary experiments/Zipline/Algorithm navigation",
  id: "narys-architecture-canvas-runtime-boundary-experiments-zipline-algorithm-navigation",
  component: ZiplineAlgorithmExperiment,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ZiplineAlgorithmExperiment>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WorkflowCatalog: Story = { name: "Workflow catalog", args: { approach: "catalog" } };
export const InlineAlgorithms: Story = { name: "Inline algorithms", args: { approach: "inline" } };
export const OutcomeExplorer: Story = { name: "Outcome explorer", args: { approach: "outcomes" } };
