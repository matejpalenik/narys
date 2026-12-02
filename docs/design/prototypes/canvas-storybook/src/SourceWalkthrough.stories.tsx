import type { Meta, StoryObj } from "@storybook/react-vite";
import { nextPrefetchWalkthrough } from "./next-prefetch-walkthrough";
import { ScenarioMap } from "./ScenarioMap";
import { flaskWalkthrough, workerWalkthrough, type SourceWalkthrough } from "./source-walkthroughs";
import { Workspace } from "./Workspace";

function Walkthrough({ fixture }: { readonly fixture: SourceWalkthrough }) {
  return <Workspace model={fixture.workspace} direction="light" look="carbon" schematic startWithChange={false} handoff={fixture.handoff}
    renderFlow={(id, panelVisible, inspection) => {
      const diagram = fixture.diagrams[id];
      return diagram ? <ScenarioMap diagram={diagram} panelVisible={panelVisible} inspection={inspection} /> : null;
    }} />;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Source walkthrough",
  id: "narys-architecture-canvas-source-walkthrough",
  component: Walkthrough,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof Walkthrough>;
export default meta;

type Story = StoryObj<typeof meta>;

export const WorkerDispatch: Story = {
  name: "PR #5 · Analysis worker dispatch",
  args: { fixture: workerWalkthrough },
};

export const FlaskProvider: Story = {
  name: "PR #4692 · Flask provider handoff",
  args: { fixture: flaskWalkthrough },
};

export const NextPrefetch: Story = {
  name: "PR #81088 · Next.js prefetch handoff",
  args: { fixture: nextPrefetchWalkthrough },
};
