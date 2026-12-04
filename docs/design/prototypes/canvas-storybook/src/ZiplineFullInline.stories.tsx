import type { Meta, StoryObj } from "@storybook/react-vite";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { layoutSystemMap } from "./runtime-boundary-layout";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import { ziplineSemanticBoard } from "./zipline-semantic-map";

const summary = "Open a component to see its workflows, decisions, and effects. Use Files or the source inspector to verify the behavior.";
const workflow = () => ziplineSemanticBoard.flow;

function ZiplineFullInlineCanvas() {
  return <ExpandableWorkflowCanvas snapshot={ziplineSnapshot} title="Zipline architecture" section="Repository overview"
    summary={{ before: summary, after: summary }} workflow={workflow} canvasLayout={layoutSystemMap}
    repositoryIndex={ziplineSemanticBoard.repositoryIndex} sourceNavigation={ziplineSemanticBoard.navigation} codeMap preserveViewportOnToggle />;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Runtime boundary experiments/Zipline/Algorithm navigation",
  id: "narys-architecture-canvas-runtime-boundary-experiments-zipline-algorithm-navigation",
  component: ZiplineFullInlineCanvas,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ZiplineFullInlineCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullInlineSource: Story = { name: "Full repository · Semantic workflows" };
