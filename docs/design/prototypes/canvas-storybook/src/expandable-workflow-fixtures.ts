import type { ComponentProps } from "react";
import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import type { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { flaskDirectReview } from "./flask-direct-drill-down";
import { nextDirectReview } from "./next-direct-drill-down";
import { nextExpandableFlow } from "./next-expandable-flow";
import { flowComparison, postHogMerge, type FlowTransition, type PostHogFlowDiagram } from "./posthog-purge-review";
import { workflowTreeDiagram } from "./posthog-workflow-tree";
import type { RevisionSide } from "./RevisionSwitch";

function step(diagram: PostHogFlowDiagram | null, id: string, changes: Partial<ExpandableState> = {}): ExpandableState {
  const state = diagram?.states.find(item => item.id === id);
  if (!state) throw new Error(`Missing expandable workflow step ${id}`);
  const { x: _x, y: _y, opens: _opens, ...details } = state;
  return { ...details, ...changes };
}

export function postHogPurgeWithTransaction(view: "component" | "call"): ExpandableFlow {
  const purge = flowComparison.after;
  const read = step(purge, "read");
  const remove = step(purge, "delete");
  const interrupted = step(purge, "interrupted");
  const completed = step(purge, "complete");
  const transaction: ExpandableFlow = {
    states: [
      read,
      step(purge, "rows"),
      remove,
      { id: "close-transaction", kind: "continue", title: "Leave the transaction",
        detail: "Both normal paths leave the atomic block before checking the page size.",
        sources: [read.sources[0], remove.sources[1], completed.sources[0]] },
    ],
    transitions: [
      { from: "read", to: "rows" },
      { from: "rows", to: "delete", label: "Yes" },
      { from: "rows", to: "close-transaction", label: "No · skip delete", route: "skip" },
      { from: "delete", to: "close-transaction" },
    ],
    exit: "close-transaction",
  };
  const batch: ExpandableFlow = {
    states: [
      step(purge, "init"),
      step(purge, "cancel"),
      { ...read, id: "transaction", title: "Read and delete one page",
        detail: "Read the next page and, when it has rows, delete those rows using the same transaction and cursor.",
        sources: [read.sources[0], remove.sources[1]],
        region: { kind: "transaction", label: "One database transaction" }, body: transaction },
      step(purge, "short"),
      step(purge, "advance"),
    ],
    transitions: [
      { from: "init", to: "cancel" },
      { from: "cancel", to: "transaction", label: "No" },
      { from: "transaction", to: "short" },
      { from: "short", to: "advance", label: "No · full page" },
      { from: "advance", to: "cancel", label: "Next batch", route: "loop" },
    ],
    exit: "complete",
  };
  if (view === "component") return {
    ...batch,
    states: [...batch.states, { ...interrupted, row: 1, column: 1 }, { ...completed, row: 3, column: 1 }],
    transitions: [...batch.transitions,
      { from: "cancel", to: "interrupted", label: "Yes", route: "side" },
      { from: "short", to: "complete", label: "Yes", route: "side" },
    ],
  };
  return {
    states: [...batch.states, { ...completed, id: "purge-result", title: "Return the purge result",
      detail: "False means cancellation stopped the scan. True means the scan reached a short page.", sources: [interrupted.sources[0], completed.sources[0]] }],
    transitions: [...batch.transitions,
      { from: "cancel", to: "purge-result", label: "Yes · return False", route: "skip" },
      { from: "short", to: "purge-result", label: "Yes · return True", route: "skip" },
    ],
    exit: "purge-result",
  };
}

export function postHogExpandableFlow(side: RevisionSide, view: "overview" | "handoffs" = "overview"): ExpandableFlow {
  const workflow = workflowTreeDiagram("workflow", side, true);
  const start = step(workflow, "start", { id: "delete-teams", kind: "subflow", kindLabel: "Temporal workflow", title: "Delete teams" });
  if (side === "before") {
    const cascade: ExpandableFlow = {
      states: [
        step(flowComparison.before, "cascade"),
        step(flowComparison.before, "complete", { id: "cascade-complete" }),
      ],
      transitions: [{ from: "cascade", to: "cascade-complete" }],
      exit: "cascade-complete",
    };
    const body: ExpandableFlow = {
      states: [
        step(workflow, "dispatch", { id: "team-record-dispatch", title: "Delete team records", body: cascade }),
        step(workflow, "continue"),
      ],
      transitions: [{ from: "team-record-dispatch", to: "continue" }],
      exit: "continue",
    };
    return { states: [{ ...start, detail: "The relevant workflow stage removes event properties through the Team delete cascade.", body }], transitions: [], exit: start.id };
  }

  const purgeTeam = postHogPurgeWithTransaction("call");
  const teams = workflowTreeDiagram("teams", side);
  const perTeam: ExpandableFlow = {
    states: [
      step(teams, "next"),
      step(teams, "purge-team", { title: "Purge event properties", body: purgeTeam }),
      step(teams, "result", { row: 2 }),
      step(teams, "stopped", { row: 2, column: 1 }),
      step(teams, "complete", { id: "teams-complete" }),
    ],
    transitions: [
      { from: "next", to: "purge-team", label: "Yes" },
      { from: "next", to: "teams-complete", label: "No · all teams processed", route: "skip" },
      { from: "purge-team", to: "result" },
      { from: "result", to: "stopped", label: "Yes", route: "side" },
      { from: "result", to: "next", label: "No · next team", route: "loop" },
    ],
    exit: "teams-complete",
  };
  const dispatch = step(workflow, "dispatch", { id: "per-team-purge", kind: "loop", title: "Per-team purge loop", body: perTeam });
  const worker = view === "handoffs" ? step(workflowTreeDiagram("activity", side), "worker", {
    id: "temporal-worker", kindLabel: "Temporal activity",
  }) : undefined;
  const workerHandoff: FlowTransition[] = worker ? [{
    from: worker.id, to: dispatch.id, label: "Thread pool · Temporal → Worker",
    handoff: { id: "temporal-worker", action: "Follow Temporal worker handoff" },
  }] : [];
  const body: ExpandableFlow = {
    states: [
      step(workflow, "patch"),
      ...(worker ? [worker] : []),
      dispatch,
      step(workflow, "continue", { title: "Delete batch exports" }),
    ],
    transitions: [
      { from: "patch", to: worker?.id ?? dispatch.id, label: "Yes" },
      ...workerHandoff,
      { from: "patch", to: "continue", label: "No · skip cleanup", route: "skip" },
      { from: "per-team-purge", to: "continue" },
    ],
    exit: "continue",
  };
  return { states: [{ ...start, detail: "Follow team deletion from the Temporal patch gate through event-property cleanup.", body }], transitions: [], exit: start.id };
}

function flaskFlow(id: string, side: RevisionSide, children: Readonly<Record<string, ExpandableFlow>> = {}): ExpandableFlow {
  const diagram = flaskDirectReview.diagram(id, side);
  if (!diagram) throw new Error(`Missing Flask ${side} diagram for ${id}`);
  const states = diagram.states.filter(state => state.kind !== "entry");
  const rows = [...new Set(states.map(state => state.y))].sort((a, b) => a - b);
  const mainColumn = Math.min(...states.map(state => state.x));
  const prefix = (stateId: string) => `flask-${id}-${stateId}`;
  return {
    states: states.map(state => step(diagram, state.id, {
      id: prefix(state.id),
      title: id === "provider" && state.id === "return" ? "Construct JSON response" : state.title,
      row: rows.indexOf(state.y),
      column: state.x === mainColumn ? undefined : 1,
      body: children[state.id],
    })),
    transitions: diagram.transitions.filter(edge => edge.from !== "entry").map(edge => ({ ...edge, from: prefix(edge.from), to: prefix(edge.to) })),
    exit: prefix("return"),
  };
}

export function flaskProviderWithSerialization(): ExpandableFlow {
  return flaskFlow("provider", "after", { serialize: flaskFlow("serialize", "after") });
}

export function flaskExpandableFlow(side: RevisionSide, view: "overview" | "handoffs" = "overview"): ExpandableFlow {
  const diagram = flaskDirectReview.diagram("jsonify", side);
  const body = flaskFlow("jsonify", side, side === "before" ? {} : {
    provider: flaskProviderWithSerialization(),
  });
  const caller = view === "handoffs" && side === "after"
    ? step(diagram, "provider", { id: "flask-jsonify-delegate", title: "Delegate to app.json.response", kindLabel: "jsonify()" })
    : undefined;
  const flow: ExpandableFlow = caller ? {
    ...body,
    states: [caller, ...body.states.map((state, index) => ({ ...state, row: (state.row ?? index) + 1 }))],
    transitions: [{
      from: caller.id, to: "flask-jsonify-provider", label: "jsonify() → JSON provider",
      handoff: { id: "json-provider", action: "Follow handoff to the JSON provider" },
    }, ...body.transitions],
  } : body;
  const entry = step(diagram, "entry", { id: "flask-jsonify", kind: "subflow", kindLabel: "jsonify()",
    title: "Build JSON response", detail: diagram?.summary ?? "", body: flow });
  return { states: [entry], transitions: [], exit: entry.id };
}

type CanvasArgs = ComponentProps<typeof ExpandableWorkflowCanvas>;

export const nextCanvasArgs = {
  merge: nextDirectReview.merge,
  title: "Prefetch a route",
  section: "Prefetch lifecycle",
  summary: {
    before: "This Full prefetch path records the response as complete.",
    after: "Runtime prefetch can leave data for a later navigation request.",
  },
  workflow: nextExpandableFlow,
} satisfies CanvasArgs;

export const postHogCanvasArgs = {
  merge: postHogMerge,
  title: "Delete teams",
  section: "Team deletion workflow",
  summary: {
    after: "Follow the patch-gated cleanup from the team loop to a single database transaction.",
    before: "Event properties are removed by the Team deletion cascade.",
  },
  workflow: postHogExpandableFlow,
} satisfies CanvasArgs;

export const flaskCanvasArgs = {
  merge: flaskDirectReview.merge,
  title: "Build JSON response",
  section: "JSON response",
  summary: {
    after: "Follow jsonify() into the application’s default JSON provider.",
    before: "jsonify() validates, formats, and constructs the response directly.",
  },
  workflow: flaskExpandableFlow,
} satisfies CanvasArgs;
