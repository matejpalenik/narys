import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { WorkflowTreeReview } from "./PostHogWorkflowTree";
import { nextCanvasArgs } from "./expandable-workflow-fixtures";
import { nextFocusedReview, nextHybridReview } from "./next-navigation-experiments";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Next.js navigation experiments",
  id: "narys-architecture-canvas-next-js-navigation-experiments",
  parameters: { controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const PrFocusAndHandoff: Story = {
  name: "PR #81088 · Focus and handoff",
  render: () => <WorkflowTreeReview review={nextFocusedReview} />,
};

export const ExpandableCanvas: Story = {
  name: "PR #81088 · Expandable canvas",
  render: () => <ExpandableWorkflowCanvas {...nextCanvasArgs} />,
};

export const StickyPathAndHandoffs: Story = {
  name: "PR #81088 · Sticky path and handoffs",
  render: () => <ExpandableWorkflowCanvas {...nextCanvasArgs} codeMap handoffNavigation />,
};

export const HybridNavigation: Story = {
  name: "PR #81088 · Hybrid navigation",
  render: () => <WorkflowTreeReview review={nextHybridReview} />,
};
