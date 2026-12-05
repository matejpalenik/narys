import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { WorkspaceSurface } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-surface";
import type {
  MergeComparisonView,
  RevisionSide,
  WorkspaceMapView,
  WorkspaceProgress,
} from "../../../../../apps/narys/src/feature/architecture/view-contract";
import type { CanvasInspection } from "../../../../../apps/narys/src/feature/architecture/ui/canvas-inspection";
import { flaskPullRequest, flaskRevisions, flaskSourceUrl } from "./flask-reference";

const responsibilityClaim = "response-owner-change";
const unsettledClaim = "unsettled-behaviour";
const scope = { id: "root", parentId: null, label: "src/flask/json" };
const comparison: MergeComparisonView = {
  entry: {
    id: "flask-4692",
    revisions: flaskRevisions,
    attribution: { kind: "pull-request", number: 4692, title: "Add JSON provider interface", url: flaskPullRequest },
    roots: { before: scope.id, after: scope.id },
  },
  changes: [
    { kind: "modified", subjectId: "jsonify", claimId: responsibilityClaim },
    { kind: "removed", subjectId: "direct-construction", claimId: "jsonify-response" },
    { kind: "added", subjectId: "provider-delegation", claimId: "jsonify-response" },
  ],
  responsibilityChanges: [{
    before: { owner: "jsonify()", claimId: "jsonify-response" },
    after: { owner: "Application JSON provider", claimId: "jsonify-response" },
  }],
  affectedBehavior: [{ scopeId: scope.id, label: "Who constructs the JSON response", claimId: "jsonify-response" }],
  rationale: {
    kind: "recorded",
    summary: "Let applications choose their JSON implementation. The author cited potential speed gains for JSON-heavy APIs as a motivation.",
    source: "PR #4692",
    url: flaskPullRequest,
  },
  deployment: { kind: "unconfirmed" },
};

function mapAt(side: RevisionSide, dense: boolean, uncertain: boolean): WorkspaceMapView {
  const after = side === "after";
  const target = after ? "provider" : "response-class";
  // Synthetic symbols exercise density around the pinned reference without making Flask claims.
  const additional = dense ? Array.from({ length: after ? 74 : 35 }, (_, index) => ({
    id: "fixture-symbol-" + index, scopeId: scope.id, name: "Fixture symbol " + (index + 1),
    kind: "call" as const, evidenceClaimId: "fixture-observation",
  })) : [];
  return {
    status: "published", path: scope.label, commit: flaskRevisions[side], scopes: [scope],
    elements: [
      ...additional,
      { id: "jsonify", scopeId: scope.id, name: "jsonify()", kind: "function", evidenceClaimId: "jsonify-response" },
      { id: target, scopeId: scope.id, name: after ? "current_app.json.response" : "current_app.response_class", kind: "call", evidenceClaimId: "jsonify-response" },
    ],
    relationships: [
      { id: after ? "provider-delegation" : "direct-construction", scopeId: scope.id, sourceElementId: "jsonify", targetElementId: target, kind: "calls", evidenceClaimId: "jsonify-response" },
    ],
    observations: [
      { id: "jsonify-response", status: "supported" },
      { id: responsibilityClaim, status: "supported" },
      ...(uncertain ? [{ id: unsettledClaim, scopeId: scope.id, status: "unconfirmed" as const, subjectId: "jsonify" }] : []),
    ],
  };
}

function MergeReviewSpecimen({ progress, dense = false, retireOnOpen = false, uncertain = false }: {
  readonly progress?: WorkspaceProgress;
  readonly dense?: boolean;
  readonly retireOnOpen?: boolean;
  readonly uncertain?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [retired, setRetired] = useState(false);
  const [side, setSide] = useState<RevisionSide>();
  const [selected, setSelected] = useState<CanvasInspection>();
  const revision = side ?? (progress ? "before" : "after");
  const commit = flaskRevisions[revision];
  const after = revision === "after";
  const ownership = after && selected?.claimId === responsibilityClaim;
  const unresolved = selected?.claimId === unsettledClaim;
  const startLine = ownership ? 308 : after ? 341 : 300;
  const endLine = ownership ? 310 : after ? 341 : 303;
  const source = { path: ownership ? "src/flask/json/provider.py" : "src/flask/json/__init__.py", range: `L${startLine}-L${endLine}` };
  const ownerExcerpt = String.raw`return self._app.response_class(
    f"{self.dumps(obj, **dump_args)}\n", mimetype=mimetype
)`;
  return (
    <WorkspaceSurface
      map={mapAt(revision, dense, uncertain)} repository="pallets/flask" scopeId={scope.id}
      selectedId={selected?.id ?? null} onScope={() => undefined}
      onInspect={setSelected} onDismiss={() => setSelected(undefined)}
      progress={progress} currentRevision={progress ? flaskRevisions.before : flaskRevisions.after}
      merges={{
        open,
        entries: retired ? [] : [comparison.entry],
        onToggle: () => setOpen(!open),
        onSelect: () => { setSide("after"); if (retireOnOpen) setRetired(true); },
        onClosePanel: () => { setOpen(false); setSide(undefined); },
        onCloseDetails: () => setSide(undefined),
        selection: side ? { id: comparison.entry.id, side, comparison, loading: false, onSideChange: setSide } : undefined,
      }}
      inspection={selected ? {
        title: selected.label, revision: commit, loading: false,
        observation: {
          id: selected.claimId, scopeId: scope.id, title: unresolved ? "Unconfirmed behaviour" : "JSON response construction",
          status: unresolved ? "unconfirmed" : "supported",
          description: unresolved ? "The fixture source does not establish this behaviour." : after ? "jsonify() delegates response construction to the application’s configurable JSON provider." : "jsonify() serializes its arguments and constructs the response directly.",
          evidence: unresolved ? undefined : {
            workspaceId: "flask-fixture", scopeId: scope.id, claimId: selected.claimId, revision: commit,
            path: source.path, startLine, endLine, url: flaskSourceUrl(revision, source),
            excerpt: ownership ? ownerExcerpt : after ? "return current_app.json.response(*args, **kwargs)" : String.raw`    return current_app.response_class(
        f"{dumps(data, indent=indent, separators=separators)}\n",
        mimetype=current_app.config["JSONIFY_MIMETYPE"],
    )`,
          },
        },
      } : undefined}
    />
  );
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Operational merge review",
  id: "narys-architecture-canvas-operational-merge-review",
  component: MergeReviewSpecimen,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof MergeReviewSpecimen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FlaskComparison: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const recent = canvas.getByRole("button", { name: "Recent merges" });
    await userEvent.click(recent);
    const merge = canvas.getByRole("button", { name: /PR #4692/ });
    await userEvent.click(merge);
    const details = canvas.getByRole("complementary");
    await expect(within(details).getByText("Application JSON provider", { exact: true })).toBeVisible();
    await userEvent.click(within(details).getByRole("button", { name: /^jsonify\(\)$/ }));
    const changedOwner = canvas.getByRole("complementary");
    await userEvent.click(within(changedOwner).getByRole("button", { name: /Inspect source at/ }));
    await expect(within(changedOwner).getByRole("link")).toHaveAttribute("href", flaskSourceUrl("after", { path: "src/flask/json/provider.py", range: "L308-L310" }));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(details).getByRole("button", { name: /^Before/ }));
    await userEvent.click(within(details).getByRole("button", { name: /Inspect implementation/ }));
    const inspector = canvas.getByRole("complementary");
    await userEvent.click(within(inspector).getByRole("button", { name: /Inspect source at/ }));
    await expect(within(inspector).getByRole("link")).toHaveAttribute("href", flaskSourceUrl("before", { path: "src/flask/json/__init__.py", range: "L300-L303" }));
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Escape}");
    await expect(merge).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(recent).toHaveFocus();
  },
};

export const CheckingMerges: Story = { args: { progress: { checking: true, gaps: [] } } };
export const EarlierMergeGap: Story = {
  args: { progress: { checking: false, gaps: [{ label: "Earlier branch update", reason: "Source was temporarily unavailable." }] } },
};

export const DenseComparison: Story = {
  args: { dense: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Recent merges" }));
    await userEvent.click(canvas.getByRole("button", { name: /PR #4692/ }));
    const details = canvas.getByRole("complementary");
    const source = canvas.getByRole("button", { name: /^Inspect jsonify\(\)$/ });
    const target = canvas.getByRole("button", { name: /^Inspect current_app.json.response$/ });
    const map = canvasElement.querySelector(".narys-map");
    if (map === null) throw new Error("The shared canvas is unavailable.");
    const verifyReadable = () => {
      const bounds = map.getBoundingClientRect();
      for (const card of [source, target]) {
        const rect = card.getBoundingClientRect();
        if (rect.width < 175 || rect.top < bounds.top || rect.bottom > bounds.bottom) {
          throw new Error("The primary transfer must be readable in the default viewport.");
        }
      }
    };
    const renderFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await renderFrame();
    verifyReadable();
    await userEvent.click(canvas.getByRole("button", { name: /Fit view/ }));
    await renderFrame();
    const symbols = canvas.getAllByRole("button", { name: /^Inspect Fixture symbol/ });
    const bounds = map.getBoundingClientRect();
    if (symbols.length !== 74 || symbols.some((symbol) => {
      const rect = symbol.getBoundingClientRect();
      return rect.top < bounds.top || rect.bottom > bounds.bottom;
    })) {
      throw new Error("Fit view must frame all fixture symbols.");
    }
    await userEvent.click(within(details).getByRole("button", { name: /Explore on canvas/ }));
    await expect(source).toHaveFocus();
    await renderFrame();
    verifyReadable();
  },
};

export const RecentListChangesDuringReview: Story = {
  args: { retireOnOpen: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const recent = canvas.getByRole("button", { name: "Recent merges" });
    await userEvent.click(recent);
    const merge = canvas.getByRole("button", { name: /PR #4692/ });
    await userEvent.click(merge);
    await expect(canvas.getByRole("heading", { name: /PR #4692/ })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(merge).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(recent).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByText(/No architecture changes have been published/)).toBeVisible();
  },
};

export const AttachedUncertainty: Story = {
  args: { uncertain: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole("button", { name: /^Inspect jsonify\(\)$/ });
    const marker = canvas.getByRole("button", { name: /^Unconfirmed observation: jsonify\(\)$/ });
    await userEvent.click(marker);
    await expect(canvas.getByText(/fixture source does not establish/)).toBeVisible();
    await expect(canvas.getByRole("complementary").getAttribute("aria-labelledby")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await expect(marker).toHaveFocus();
    await userEvent.click(card);
    await expect(canvas.getByText("Supported by source")).toBeVisible();
  },
};
