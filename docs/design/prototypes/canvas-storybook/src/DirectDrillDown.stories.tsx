import type { Meta, StoryObj } from "@storybook/react-vite";
import { postHogDirectReview, WorkflowTreeReview } from "./PostHogWorkflowTree";
import { flaskDirectReview } from "./flask-direct-drill-down";
import { nextDirectReview } from "./next-direct-drill-down";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Direct drill-down",
  id: "narys-architecture-canvas-direct-drill-down",
  component: WorkflowTreeReview,
  args: { presentation: "direct", review: postHogDirectReview },
  parameters: { controls: { disable: true } },
  render: args => <WorkflowTreeReview key={args.review.merge.repository} {...args} />,
} satisfies Meta<typeof WorkflowTreeReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DirectDrillDown: Story = {
  name: "PostHog · PR #115657",
  parameters: { __id: "narys-architecture-canvas-posthog-workflow-tree--direct-drill-down" },
};

export const NextJs: Story = {
  name: "Next.js · PR #81088",
  args: { review: nextDirectReview },
};

export const Flask: Story = {
  name: "Flask · PR #4692",
  args: { review: flaskDirectReview },
};
