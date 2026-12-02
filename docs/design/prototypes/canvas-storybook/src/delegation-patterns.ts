import { sourceAt } from "./drill-down-fixture";
import type { ExpandableFlow } from "./expandable-flow";
import { flaskProviderWithSerialization, postHogPurgeWithTransaction } from "./expandable-workflow-fixtures";
import { flaskDirectReview } from "./flask-direct-drill-down";
import { flaskRevisions } from "./flask-reference";
import type { PatternFragment, PatternNode, PatternRelationship } from "./pattern-graph";
import { postHogParts, type FlowState, type PostHogFlowDiagram } from "./posthog-purge-review";
import { workflowTreeDiagram } from "./posthog-workflow-tree";

function step(diagram: PostHogFlowDiagram | null, stepId: string, id: string, type: PatternNode["type"] = "step"): PatternNode {
  const state = diagram?.states.find(state => state.id === stepId);
  if (!state) throw new Error(`Missing pinned pattern step ${stepId}`);
  return { id, type, title: state.title, detail: state.detail, sources: state.sources };
}

function contains(owner: PatternNode, ...children: PatternNode[]): PatternRelationship[] {
  return children.map(child => ({ type: "contains", from: owner.id, to: child.id, sources: child.sources }));
}

function flowNodes(owner: PatternNode, flow: ExpandableFlow): PatternFragment {
  const types: Partial<Record<FlowState["kind"], PatternNode["type"]>> = { decision: "decision", return: "outcome", throw: "failure" };
  const nodes: PatternNode[] = [];
  const relationships: PatternRelationship[] = [];
  const prefix = (id: string) => `${owner.id}/${id}`;
  for (const state of flow.states) {
    const node: PatternNode = { id: prefix(state.id), title: state.title, detail: state.detail, sources: state.sources,
      type: state.region?.kind === "transaction" ? "transaction" : types[state.kind] ?? "step", row: state.row, column: state.column,
      exit: state.body ? `${prefix(state.id)}/${state.body.exit}` : undefined };
    nodes.push(node);
    relationships.push(...contains(owner, node));
    if (state.body) {
      const detail = flowNodes(node, state.body);
      nodes.push(...detail.nodes);
      relationships.push(...detail.relationships);
    }
  }
  for (const edge of flow.transitions) {
    const source = flow.states.find(state => state.id === edge.from);
    if (!source) throw new Error(`Missing source for ${edge.from}`);
    relationships.push({ type: "next", from: prefix(edge.from), to: prefix(edge.to), condition: edge.label, route: edge.route, sources: source.sources });
  }
  return { nodes, relationships };
}

const flaskCaller = flaskDirectReview.diagram("jsonify", "after");
const delegate = { ...step(flaskCaller, "provider", "flask/jsonify-call"), title: "Call the configured provider" };
const reply = step(flaskCaller, "return", "flask/jsonify-return", "outcome");
const jsonify: PatternNode = { ...step(flaskCaller, "entry", "flask/jsonify", "workflow"), title: "Build JSON response", exit: reply.id };
const helpers: PatternNode = { ...jsonify, type: "component", id: "flask/json-helpers", title: "Flask JSON helpers", column: 0, exit: undefined };
const [call, selection, binding] = delegate.sources;
const contract: PatternNode = { type: "contract", id: "flask/json-provider", title: "JSONProvider", column: 1,
  detail: "Flask binds app.json at construction time. The configured class supplies the response operation and defaults to DefaultJSONProvider.", sources: [binding, selection] };
const inheritance = sourceAt("pallets/flask", flaskRevisions.after, "src/flask/json/provider.py", "L125", "Default provider class",
  "class DefaultJSONProvider(JSONProvider):");
const implementation: PatternNode = { type: "component", id: "flask/default-provider", title: "DefaultJSONProvider", column: 1,
  detail: "Flask selects this implementation by default. Applications can configure another provider class.", sources: [inheritance, selection, binding] };
const response: PatternNode = { ...step(flaskDirectReview.diagram("provider", "after"), "return", "flask/provider-response", "workflow"),
  title: "Build the provider response", detail: "The default implementation prepares the value, chooses formatting and serializes it into a response." };
const defaultFlow = flowNodes(response, flaskProviderWithSerialization());

export const flaskDelegationPattern: PatternFragment = {
  nodes: [helpers, jsonify, delegate, reply, contract, implementation, response, ...defaultFlow.nodes],
  relationships: [
    ...contains(helpers, jsonify), ...contains(jsonify, delegate, reply), ...contains(implementation, response),
    ...defaultFlow.relationships,
    { type: "next", from: delegate.id, to: reply.id, sources: [call] },
    { type: "calls", from: delegate.id, to: contract.id, sources: [call, binding] },
    { type: "implements", from: implementation.id, to: contract.id, sources: [inheritance] },
  ],
};

const teamWorkflow = workflowTreeDiagram("workflow", "after");
const patch = step(teamWorkflow, "patch", "posthog/check-patch", "decision");
const schedule = step(teamWorkflow, "dispatch", "posthog/schedule-activity");
const nextPhase = step(teamWorkflow, "continue", "posthog/next-phase", "outcome");
const orchestration: PatternNode = { ...step(teamWorkflow, "start", "posthog/delete-teams", "workflow"),
  title: "Dispatch event-property deletion", column: 0, exit: nextPhase.id };
const workerDiagram = workflowTreeDiagram("activity", "after");
const worker = step(workerDiagram, "worker", "posthog/call-worker");
const finished = step(workerDiagram, "complete", "posthog/activity-complete", "outcome");
const activity: PatternNode = { ...step(workerDiagram, "start", "posthog/cleanup-activity", "workflow"),
  title: "Delete event properties activity", column: 1, exit: finished.id };
const teamsDiagram = workflowTreeDiagram("teams", "after");
if (!teamsDiagram) throw new Error("Expected the pinned PostHog worker loop.");
const teamLoop: PatternNode = { ...step(teamsDiagram, "start", "posthog/per-team-loop", "workflow"), column: 1,
  title: "Purge each team in turn", detail: teamsDiagram.summary };
const rows = [...new Set(teamsDiagram.states.map(node => node.y))].sort((a, b) => a - b);
const loopFlow = flowNodes(teamLoop, { states: teamsDiagram.states.map(node => ({ ...node,
  row: rows.indexOf(node.y), column: node.x === 240 ? 0 : 1,
})), transitions: teamsDiagram.transitions, exit: "complete" });
const perTeam = step(teamsDiagram, "purge-team", `${teamLoop.id}/purge-team`);
const purge: PatternNode = { ...perTeam, id: "posthog/purge-one-team", type: "workflow",
  title: "Purge one team’s event properties", column: 1, sources: postHogParts.after.purge.sources };
const purgeFlow = flowNodes(purge, postHogPurgeWithTransaction("component"));

export const postHogActivityPattern: PatternFragment = {
  nodes: [orchestration, patch, schedule, nextPhase, activity, worker, finished, teamLoop, ...loopFlow.nodes, purge, ...purgeFlow.nodes],
  relationships: [
    ...contains(orchestration, patch, schedule, nextPhase), ...contains(activity, worker, finished),
    ...loopFlow.relationships, ...purgeFlow.relationships,
    { type: "next", from: patch.id, to: schedule.id, condition: "Patch active", sources: patch.sources },
    { type: "next", from: patch.id, to: nextPhase.id, condition: "Skip cleanup", route: "skip", sources: [patch.sources[0], nextPhase.sources[0]] },
    { type: "next", from: schedule.id, to: nextPhase.id, condition: "Activity returns", sources: nextPhase.sources },
    { type: "next", from: worker.id, to: finished.id, condition: "Worker returns", sources: worker.sources },
    { type: "schedules", from: schedule.id, to: activity.id, condition: "Temporal patch active", sources: [schedule.sources[0], activity.sources[0]] },
    { type: "calls", from: worker.id, to: teamLoop.id, sources: worker.sources },
    { type: "calls", from: perTeam.id, to: purge.id, sources: perTeam.sources },
  ],
};
