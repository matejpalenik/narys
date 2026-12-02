import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { GitHubSessionControl, WorkspaceEntry } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-entry";
import {
  WorkspaceSurface,
  type WorkspaceSurfaceProps,
} from "../../../../../apps/narys/src/feature/architecture/ui/workspace";
import type { CanvasInspection } from "../../../../../apps/narys/src/feature/architecture/ui/canvas-inspection";

const revision = "c356c6da5f25ba70bd53448ff1d1bf6ad6967fd5";
const source =
  "https://github.com/pallets/flask/blob/" + revision + "/src/flask/json/__init__.py#L300-L303";
const area = "src/flask/json";
const claimId = "jsonify-response";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Private starting map",
  id: "narys-architecture-canvas-private-starting-map",
  component: WorkspaceSurface,
  parameters: { layout: "fullscreen" },
  render: (args) => <PrivateWorkspaceSpecimen {...args} />,
} satisfies Meta<typeof WorkspaceSurface>;
export default meta;

type Story = StoryObj<typeof meta>;

function SignedOutSpecimen() {
  return <WorkspaceEntry message="Sign in with GitHub to open your private architecture workspace."
    action={<GitHubSessionControl onAction={() => undefined} />} />;
}

function PrivateWorkspaceSpecimen(props: WorkspaceSurfaceProps) {
  const [selection, setSelection] = useState<CanvasInspection>();
  const [signedIn, setSignedIn] = useState(true);
  const inspected = selection
    ? {
      title: selection.label,
      revision,
      loading: false,
      observation: {
        id: claimId,
        scopeId: "root",
        title: "JSON response construction",
        description: "jsonify() calls the application response class and passes the serialized value from dumps().",
        status: "supported" as const,
        evidence: {
          workspaceId: "flask-fixture",
          scopeId: "root",
          claimId,
          revision,
          path: "src/flask/json/__init__.py",
          startLine: 300,
          endLine: 303,
          excerpt: "    return current_app.response_class(\n        f\"{dumps(data, indent=indent, separators=separators)}\\n\",\n        mimetype=current_app.config[\"JSONIFY_MIMETYPE\"],\n    )",
          url: source,
        },
      },
    }
    : undefined;
  return signedIn ? (
    <WorkspaceSurface
      {...props}
      sessionAction={<GitHubSessionControl signedIn onAction={() => setSignedIn(false)} />}
      selectedId={selection?.id ?? null}
      onInspect={setSelection}
      onDismiss={() => setSelection(undefined)}
      inspection={inspected}
    />
  ) : <SignedOutSpecimen />;
}

const shared = { repository: "pallets/flask", scopeId: "root", selectedId: null, onScope: () => undefined, onInspect: () => undefined, onDismiss: () => undefined };

export const SignedOut: Story = {
  args: { ...shared, map: { status: "unavailable" } },
  render: () => <SignedOutSpecimen />,
};

export const Setup: Story = {
  args: { ...shared, map: { status: "unavailable" }, setup: { busy: false, message: undefined, onSubmit: () => undefined } },
};

export const Building: Story = {
  args: { ...shared, map: { status: "building", path: area, commit: revision } },
};

export const StartingMap: Story = {
  args: {
    ...shared,
    map: {
      status: "published",
      path: area,
      commit: revision,
      scopes: [{ id: "root", label: area, parentId: null }],
      elements: [
        { id: "jsonify", scopeId: "root", name: "jsonify()", kind: "function", evidenceClaimId: claimId },
        { id: "response-class", scopeId: "root", name: "current_app.response_class", kind: "call", evidenceClaimId: claimId },
      ],
      relationships: [
        { id: "response-call", scopeId: "root", sourceElementId: "jsonify", targetElementId: "response-class", kind: "calls", evidenceClaimId: claimId },
      ],
      observations: [{ id: claimId, status: "supported" }],
    },
  },
};

export const AccessUnavailable: Story = {
  args: { ...shared, repository: undefined, map: { status: "unavailable" } },
};
