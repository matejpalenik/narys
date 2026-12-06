import type { Meta, StoryObj } from "@storybook/react-vite";
import { createAgent } from "@ui-sdk/react/agent";
import { expect, userEvent, within } from "storybook/test";
import { EvidenceDisclosure, EvidencePanel, EvidenceStatus } from "@narys/ui/legacy/workspace/evidence-panel";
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

export const WorkspaceDisclosure: Story = {
  tags: ["!dev"],
  args: { evidence: { kind: "available", excerpts: server.sources } },
  render: ({ evidence, revision }) => (
    <InspectorComponentPreview>
      <EvidencePanel title={server.title}>
        <EvidenceStatus kind="supported">Verified evidence</EvidenceStatus>
        <EvidenceDisclosure evidence={evidence} revision={revision ?? snapshot.revision} />
      </EvidencePanel>
    </InspectorComponentPreview>
  ),
  play: async ({ args, canvas, userEvent }) => {
    const disclosure = canvas.getByRole("button", { name: /Inspect source at/ });
    await expect(canvas.getByText("Verified evidence")).toBeVisible();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await userEvent.tab();
    await expect(disclosure).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    const source = canvas.getByRole("link", { name: /workspace-runtime\.ts/ });
    await expect(source).toHaveAttribute("target", "_blank");
    await userEvent.keyboard(" ");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");

    const result = await createAgent().act({
      steps: [{
        ref: `Inspect source at ${args.revision ?? snapshot.revision}`,
        action: "setOpen",
        args: [true],
      }],
    });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(await canvas.findByRole("link", { name: /workspace-runtime\.ts/ })).toBeVisible();
    await userEvent.keyboard(" ");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    disclosure.blur();
  },
};
