import type { Meta, StoryObj } from "@storybook/react-vite";
import { PostHogPurgeReview } from "./PostHogPurgeReview";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Components and control flow",
  id: "narys-architecture-canvas-components-and-control-flow",
  component: PostHogPurgeReview,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof PostHogPurgeReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PostHogEventPropertyPurge: Story = {
  name: "PostHog #115657 · Event-property deletion",
};
