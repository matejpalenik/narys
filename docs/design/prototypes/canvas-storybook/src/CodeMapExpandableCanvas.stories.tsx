import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { flaskCanvasArgs, nextCanvasArgs, postHogCanvasArgs } from "./expandable-workflow-fixtures";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Code Map Expandable Canvas",
  component: ExpandableWorkflowCanvas,
  args: { codeMap: true },
  parameters: { controls: { disable: true } },
  render: args => <ExpandableWorkflowCanvas key={args.merge?.repository} {...args} />,
} satisfies Meta<typeof ExpandableWorkflowCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NextJs: Story = {
  name: "Next.js · PR #81088",
  args: nextCanvasArgs,
  parameters: { __id: "narys-architecture-canvas-next-js-navigation-experiments--expandable-canvas-with-code-map" },
};

export const PostHog: Story = {
  name: "PostHog · PR #115657",
  args: postHogCanvasArgs,
  parameters: { __id: "narys-architecture-canvas-expandable-canvas--post-hog-with-code-map" },
};

export const Flask: Story = {
  name: "Flask · PR #4692",
  args: flaskCanvasArgs,
  parameters: { __id: "narys-architecture-canvas-expandable-canvas--flask-with-code-map" },
};
