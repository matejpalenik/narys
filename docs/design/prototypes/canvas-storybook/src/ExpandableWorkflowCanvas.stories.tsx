import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { flaskCanvasArgs, flaskExpandableFlow, postHogCanvasArgs, postHogExpandableFlow } from "./expandable-workflow-fixtures";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Expandable canvas",
  id: "narys-architecture-canvas-expandable-canvas",
  component: ExpandableWorkflowCanvas,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ExpandableWorkflowCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PostHog: Story = {
  name: "PostHog #115657",
  args: { ...postHogCanvasArgs, initiallyExpanded: ["transaction"] },
};

export const Flask: Story = {
  name: "Flask #4692",
  args: flaskCanvasArgs,
};

export const PostHogStickyPathAndHandoffs: Story = {
  name: "PostHog #115657 · Sticky path and handoffs",
  args: {
    ...postHogCanvasArgs, codeMap: true, handoffNavigation: true, initiallyExpanded: ["delete-teams"],
    workflow: side => postHogExpandableFlow(side, "handoffs"),
  },
};

export const FlaskStickyPathAndHandoffs: Story = {
  name: "Flask #4692 · Sticky path and handoffs",
  args: {
    ...flaskCanvasArgs, codeMap: true, handoffNavigation: true, initiallyExpanded: ["flask-jsonify"],
    workflow: side => flaskExpandableFlow(side, "handoffs"),
  },
};
