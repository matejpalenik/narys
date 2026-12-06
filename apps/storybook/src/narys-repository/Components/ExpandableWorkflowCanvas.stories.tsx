import type { Meta, StoryObj } from "@storybook/react-vite";
import { server, snapshot, workflow } from "../component-fixtures";
import { ExpandableWorkflowCanvas } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/ExpandableWorkflowCanvas";

const serverWorkflow = {
  states: workflow.states.filter(state => state.id === server.id),
  transitions: [],
  exit: server.id,
};

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Expandable Workflow Canvas",
  component: ExpandableWorkflowCanvas,
  args: {
    title: "Narys web server", section: "Workflow", snapshot, codeMap: true,
    hideHeading: true, nodeFocus: true, workflow: () => serverWorkflow,
  },
} satisfies Meta<typeof ExpandableWorkflowCanvas>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};
export const Expanded: Story = { args: { initiallyExpanded: [server.id] } };
