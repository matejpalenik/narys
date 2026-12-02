import type { ExpandableState } from "./expandable-flow";
import type { FlowTransition } from "./posthog-purge-review";
import type { WorkflowRelationship } from "./workflow-relationships";
import { ziplineSemanticBoard } from "./zipline-semantic-map";

export const ziplineRelationshipPositions = [
  { id: "server", x: 24, y: 100, kindLabel: "Component" },
  { id: "start-server", x: 394, y: 68, kindLabel: "Workflow" },
  { id: "auth", x: 24, y: 286, kindLabel: "Component" },
  { id: "password-signin", x: 394, y: 252, kindLabel: "Workflow" },
  { id: "save-session", x: 394, y: 404, kindLabel: "Workflow" },
  { id: "database", x: 814, y: 164, kindLabel: "Data store" },
] as const;

export const ziplineOverviewTransitions: readonly FlowTransition[] = [
  { from: "server", to: "start-server", label: "Starts", across: "right", lane: 359 },
  { from: "server", to: "auth", label: "Contains" },
  { from: "auth", to: "password-signin", label: "Handles", across: "right", lane: 359 },
  { from: "start-server", to: "database", label: "Migrates", across: "right", lane: 744, relationship: true },
  { from: "password-signin", to: "save-session", label: "Calls", relationship: true },
  { from: "save-session", to: "database", label: "Writes sessions to", across: "right", lane: 768, relationship: true },
];

export const ziplineWorkflowRelationships = [
  { id: "startup-schema", from: "start-server/db", to: "database", open: "migrate-schema",
    label: "Migrates", destination: "Metadata database" },
  { id: "signin-persistence", from: "password-signin/session", to: "save-session", open: "save-session",
    label: "Calls", destination: "Persist session and cookie" },
  { id: "session-database", from: "save-session/record", to: "database", open: "database",
    label: "Writes sessions to", destination: "Metadata database" },
] as const satisfies readonly WorkflowRelationship[];

export function relationshipWorkflow(state: ExpandableState): ExpandableState {
  if (state.id === "password-signin/session") return { ...state, kind: "call" };
  return state.body ? { ...state, body: { ...state.body, states: state.body.states.map(relationshipWorkflow) } } : state;
}

export const ziplineRelationshipFlow = {
  ...ziplineSemanticBoard.flow,
  states: ziplineSemanticBoard.flow.states.map(relationshipWorkflow),
};
