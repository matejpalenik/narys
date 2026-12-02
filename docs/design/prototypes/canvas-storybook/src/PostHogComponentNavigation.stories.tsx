import type { Meta, StoryObj } from "@storybook/react-vite";
import { PostHogComponentNavigation } from "./PostHogComponentNavigation";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/PostHog component navigation",
  id: "narys-architecture-canvas-posthog-component-navigation",
  component: PostHogComponentNavigation,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof PostHogComponentNavigation>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SourceNameFirst: Story = {
  name: "A · Source name first",
  args: { presentation: "source-first" },
};

export const ReadableNameWithSource: Story = {
  name: "B · Readable name with source identity",
  args: { presentation: "readable-first" },
};

export const ComponentListAndCanvas: Story = {
  name: "C · Component list beside the canvas",
  args: { presentation: "inventory" },
};
