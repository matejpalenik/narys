import type { Meta, StoryObj } from "@storybook/react-vite";
import { flaskDelegationPattern, postHogActivityPattern } from "./delegation-patterns";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { flaskRevisions } from "./flask-reference";
import { patternCanvas, type PatternFragment } from "./pattern-graph";
import { postHogMerge } from "./posthog-purge-review";
import { ziplineMigrationPattern, ziplineSessionLifecycle, ziplineSessionPattern } from "./zipline-patterns";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import "./zipline-workflow-relationships.css";

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Design patterns",
  id: "narys-architecture-canvas-design-patterns",
  component: ExpandableWorkflowCanvas,
  args: { codeMap: true, preserveViewportOnToggle: true, movableNodes: true },
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ExpandableWorkflowCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

function canvasArgs(title: string, summary: string, graph: PatternFragment, repository: string, revision: string): Story["args"] {
  return {
    title, section: "Design patterns", summary: { before: summary, after: summary },
    snapshot: { repository, revision, url: `https://github.com/${repository}/tree/${revision}` },
    ...patternCanvas(graph, repository, revision),
  };
}

export const SchemaMigration: Story = {
  name: "Schema migration",
  args: canvasArgs("Schema migration", "Open the baseline migration and follow the SQL that creates UserSession.",
    ziplineMigrationPattern, ziplineSnapshot.repository, ziplineSnapshot.revision),
};

export const SessionPersistence: Story = {
  name: "Session persistence",
  args: canvasArgs("Session persistence", "Open session persistence to see when Zipline writes UserSession and saves the cookie.",
    ziplineSessionPattern, ziplineSnapshot.repository, ziplineSnapshot.revision),
};

export const ZiplineComposition: Story = {
  name: "Zipline · Session lifecycle",
  args: canvasArgs("Zipline · Session lifecycle", "Follow schema creation and runtime writes to the same UserSession table.",
    ziplineSessionLifecycle, ziplineSnapshot.repository, ziplineSnapshot.revision),
};

export const ProviderDelegation: Story = {
  name: "Provider delegation",
  args: canvasArgs("Provider delegation", "Follow jsonify() to the JSONProvider contract and inspect Flask’s default implementation.",
    flaskDelegationPattern, "pallets/flask", flaskRevisions.after),
};

export const BackgroundActivity: Story = {
  name: "Background activity",
  args: canvasArgs("Background activity", "Follow PostHog’s patch gate through the Temporal activity, worker and database transaction.",
    postHogActivityPattern, postHogMerge.repository, postHogMerge.commits.after),
};
