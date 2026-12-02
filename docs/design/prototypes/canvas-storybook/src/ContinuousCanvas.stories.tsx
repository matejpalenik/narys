import type { Meta, StoryObj } from "@storybook/react-vite";
import { ContinuousCanvas } from "./ContinuousCanvas";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Continuous canvas",
  id: "narys-architecture-canvas-continuous-canvas",
  component: ContinuousCanvas,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ContinuousCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NextPrefetch: Story = {
  name: "PR #81088 · Next.js prefetch zoom",
};
