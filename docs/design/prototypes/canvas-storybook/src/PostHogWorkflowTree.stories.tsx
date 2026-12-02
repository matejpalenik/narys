import type { Meta, StoryObj } from "@storybook/react-vite";
import { PostHogWorkflowTree } from "./PostHogWorkflowTree";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/PostHog workflow tree",
  id: "narys-architecture-canvas-posthog-workflow-tree",
  component: PostHogWorkflowTree,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof PostHogWorkflowTree>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComponentTreeAndCodeFlow: Story = {
  name: "C · Workflow tree and code flow",
};

export const CompactTreeAndChildCards: Story = {
  name: "C · Compact tree and child cards",
  args: { presentation: "compact" },
};

export const FocusedControlFlow: Story = {
  name: "C · Focused control flow",
  args: { presentation: "focused" },
};

