import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { EvidencePanel } from "@narys/ui/legacy/workspace/evidence-panel";
import { server, snapshot } from "../component-fixtures";
import { InspectorComponentPreview } from "@narys/ui/legacy/catalog/component-preview";
import { withCanvasTheme } from "../component-preview";
import { CanvasSourceEvidence } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasSourceEvidence";

const meta = {
  tags: ["narys-catalog"],
  title: "Narys/Components/Source Evidence",
  component: CanvasSourceEvidence,
  decorators: [withCanvasTheme],
  args: { revision: snapshot.revision, evidence: { kind: "available", excerpts: server.sources, expanded: true } },
  render: args => <InspectorComponentPreview><EvidencePanel title={server.title}>
    <CanvasSourceEvidence {...args} />
  </EvidencePanel></InspectorComponentPreview>,
} satisfies Meta<typeof CanvasSourceEvidence>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Expanded: Story = {};
export const Collapsed: Story = {
  args: { evidence: { kind: "available", excerpts: server.sources } },
  play: async ({ canvasElement, globals }) => {
    if (globals.locale !== "en") return;
    const canvas = within(canvasElement);
    const disclosure = canvas.getByRole("button", { name: /Inspect source at/ });
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(disclosure);
    await expect(canvas.getByRole("link", { name: /workspace-runtime.ts/ })).toBeVisible();
    await userEvent.click(disclosure);
    disclosure.blur();
  },
};
export const Unavailable: Story = {
  args: { evidence: { kind: "unavailable", reason: "The pinned file is temporarily unavailable." } },
};
export const WithoutSourceLink: Story = {
  args: { evidence: { kind: "available", expanded: true, excerpts: [{ ...server.sources[0], href: undefined }] } },
};
