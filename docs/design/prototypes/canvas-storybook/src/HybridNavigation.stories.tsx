import type { Meta, StoryObj } from "@storybook/react-vite";
import { postHogDirectReview, WorkflowTreeReview, type DrillDownReview } from "./PostHogWorkflowTree";
import { flaskProviderWithSerialization, postHogPurgeWithTransaction } from "./expandable-workflow-fixtures";
import { flaskDirectReview } from "./flask-direct-drill-down";

const postHogReview: DrillDownReview = {
  ...postHogDirectReview,
  inlineFlow: (id, side) => id === "purge" && side === "after" ? postHogPurgeWithTransaction("component") : undefined,
};

const flaskReview: DrillDownReview = {
  ...flaskDirectReview,
  handoff: { scope: "jsonify", step: "provider", action: "Follow handoff to the JSON provider" },
  inlineFlow: (id, side) => id === "provider" && side === "after" ? flaskProviderWithSerialization() : undefined,
  target: (id, side, state) => id === "provider" ? undefined : flaskDirectReview.target(id, side, state),
};

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Hybrid navigation",
  id: "narys-architecture-canvas-hybrid-navigation",
  component: WorkflowTreeReview,
  parameters: { controls: { disable: true } },
  render: args => <WorkflowTreeReview key={args.review.merge.repository} {...args} />,
} satisfies Meta<typeof WorkflowTreeReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PostHog: Story = {
  name: "PostHog · PR #115657",
  args: { review: postHogReview },
};

export const Flask: Story = {
  name: "Flask · PR #4692",
  args: { review: flaskReview },
};
