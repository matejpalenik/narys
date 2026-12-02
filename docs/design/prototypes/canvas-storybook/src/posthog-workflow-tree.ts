import { pin, postHogCodeFlows, postHogParts, type FlowState, type PostHogFlowDiagram } from "./posthog-purge-review";
import type { RevisionSide } from "./RevisionSwitch";

const workflowPath = "posthog/temporal/delete_teams/workflows.py";
const activityPath = "posthog/temporal/delete_teams/activities.py";
const teamPath = "posthog/models/team/util.py";

export interface WorkflowTreeNode {
  readonly id: string;
  readonly title: string;
  readonly compactTitle?: string;
  readonly symbol?: string;
  readonly afterOnly?: true;
  readonly children?: readonly WorkflowTreeNode[];
}

type DispatchMode = "await" | "best-effort" | "bulk" | "legacy";
type ContextActivity = {
  readonly id: string; readonly title: string; readonly symbol: string;
  readonly mode: DispatchMode; readonly line: Readonly<Record<RevisionSide, number>>;
};
const contextActivities = [
  { id: "recordings", title: "Queue recording deletion", symbol: "queue_recording_deletions_activity", mode: "best-effort", line: { before: 94, after: 95 } },
  { id: "small-tables", title: "Delete small-table data", symbol: "delete_misc_small_tables_activity", mode: "bulk", line: { before: 108, after: 109 } },
  { id: "cohorts", title: "Delete cohort members", symbol: "delete_cohort_members_activity", mode: "bulk", line: { before: 108, after: 109 } },
  { id: "groups", title: "Delete groups", symbol: "delete_groups_activity", mode: "bulk", line: { before: 108, after: 109 } },
  { id: "persons", title: "Delete team persons", symbol: "delete_team_persons_activity", mode: "bulk", line: { before: 108, after: 109 } },
  { id: "batch-exports", title: "Delete batch exports", symbol: "delete_batch_exports_activity", mode: "await", line: { before: 117, after: 129 } },
  { id: "data-modeling", title: "Delete data-modeling schedules", symbol: "delete_data_modeling_schedules_activity", mode: "best-effort", line: { before: 127, after: 139 } },
  { id: "loop-schedules", title: "Delete legacy loop schedules", symbol: "delete_loop_trigger_schedules_activity", mode: "legacy", line: { before: 144, after: 156 } },
  { id: "clickhouse", title: "Queue ClickHouse deletion", symbol: "enqueue_clickhouse_deletion_activity", mode: "await", line: { before: 165, after: 177 } },
] as const satisfies readonly ContextActivity[];

export const workflowTree: WorkflowTreeNode = {
  id: "workflow", title: "Team deletion workflow", compactTitle: "Delete teams", symbol: "DeleteTeamsDataWorkflow",
  children: [
    {
      id: "activity", title: "Event-property deletion activity", compactTitle: "Delete event properties",
      symbol: "delete_event_properties_activity", afterOnly: true,
      children: [{
        id: "teams", title: "Per-team purge loop", symbol: "_delete_event_properties_for_teams", afterOnly: true,
        children: [{ id: "purge", title: "Event-property purge function", compactTitle: "Purge event properties",
          symbol: "delete_event_properties_for_team", afterOnly: true }],
      }],
    },
    {
      id: "team-activity", title: "Team-record deletion activity", compactTitle: "Delete team records", symbol: "delete_team_records_activity",
      children: [{ id: "team-records", title: "Team-record deletion function", compactTitle: "Cascade team deletion", symbol: "delete_team_records" }],
    },
    { id: "context", title: "Other workflow actions", children: contextActivities },
  ],
};

export const directWorkflowTree: WorkflowTreeNode = {
  ...workflowTree,
  children: workflowTree.children?.flatMap(node => node.id === "activity" ? node.children ?? [] : [node]),
};

export function workflowTreePath(id: string, branch: WorkflowTreeNode = workflowTree): readonly WorkflowTreeNode[] {
  if (branch.id === id) return [branch];
  for (const item of branch.children ?? []) {
    const path = workflowTreePath(id, item);
    if (path.length) return [branch, ...path];
  }
  return [];
}

const compact = { x: 223, y: -10, width: 334, height: 297 };

function workflowDispatch(spec: ContextActivity, side: RevisionSide): PostHogFlowDiagram {
  const start = spec.line[side];
  const isBulk = spec.mode === "bulk";
  const legacy = spec.mode === "legacy";
  const guarded = spec.mode === "best-effort" || legacy;
  const dispatch = pin(side, workflowPath, start, start + 2, "Await the activity",
    `await temporalio.workflow.execute_activity(\n    ${isBulk ? "activity" : spec.symbol},\n    team_inputs,`);
  const entry = isBulk ? pin(side, workflowPath, side === "after" ? 64 : 63, side === "after" ? 69 : 68,
    "Activities run in tuple order",
    "BULKY_POSTGRES_ACTIVITIES = (\n    delete_misc_small_tables_activity,\n    delete_cohort_members_activity,\n    delete_groups_activity,\n    delete_team_persons_activity,\n)") : dispatch;
  const gate = legacy ? pin(side, workflowPath, start - 4, start - 2, "The legacy replay gate",
    'if temporalio.workflow.patched("delete-loop-trigger-schedules") and not temporalio.workflow.patched(\n    "skip-loop-trigger-schedules"\n):') : null;
  const callY = legacy ? 196 : 99;
  const states: FlowState[] = [
    { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: isBulk ? "The workflow iterates through the bulk activities in tuple order." : "This view is scoped to the workflow call site.", sources: [entry] },
    { id: "await", kind: "call", x: 240, y: callY, title: spec.title, detail: isBulk ? "The workflow awaits this activity with the team input before advancing the loop." : "The workflow awaits this activity with the team input.", sources: isBulk ? [entry, dispatch] : [dispatch] },
    { id: "continue", kind: "continue", x: 240, y: callY + 109, title: isBulk ? "Advance to the next activity" : "Continue workflow", detail: isBulk ? "On a normal return the workflow advances to the next tuple entry, or exits the loop at the end." : "On a normal return the workflow proceeds past this call.", sources: [dispatch] },
  ];
  const transitions: PostHogFlowDiagram["transitions"][number][] = [
    { from: "start", to: gate ? "gate" : "await" },
    { from: "await", to: "continue", label: "Returns" },
  ];
  if (gate) {
    states.push(
      { id: "gate", kind: "decision", x: 240, y: 91, title: "Replay should run legacy cleanup?", detail: "The original patch must be active and the later skip patch must be inactive.", sources: [gate] },
      { id: "skip", kind: "continue", x: 640, y: 91, title: "Skip legacy cleanup", detail: "When the patch condition is false, the workflow continues without awaiting this activity.", sources: [gate] },
    );
    transitions.push({ from: "gate", to: "await", label: "Yes" }, { from: "gate", to: "skip", label: "No", route: "side" });
  }
  if (guarded) {
    const handler = pin(side, workflowPath, start + 7, start + 7, "Catch the activity failure", "except temporalio.exceptions.ActivityError:");
    const warning = pin(side, workflowPath, start + 9, start + 9, "Warn and continue",
      `"${spec.symbol} failed; continuing team deletion without it",`);
    states.push({ id: "warn", kind: "continue", x: 640, y: callY, title: "Log a warning and continue", detail: "After an ActivityError, the workflow logs the failure and carries on.", sources: [handler, warning] });
    transitions.push({ from: "await", to: "warn", label: "ActivityError", route: "side" });
  }
  return {
    title: spec.title,
    summary: isBulk ? "This action runs inside the workflow’s ordered PostgreSQL cleanup loop." : "This diagram shows how the workflow dispatches this action.",
    bounds: guarded ? { x: 222, y: -10, width: 736, height: callY + 196 } : compact,
    states,
    transitions,
  };
}

function afterTeamActivity(): PostHogFlowDiagram {
  const declaration = pin("after", activityPath, 110, 113, "Team-record activity and worker",
    "@temporalio.activity.defn\nasync def delete_team_records_activity(inputs: TeamDataActivityInputs) -> None:\n    async with Heartbeater():\n        from posthog.models.team.util import delete_team_records");
  const worker = pin("after", activityPath, 115, 117, "Await the deletion worker and catch RecursionError",
    "try:\n    await database_sync_to_async_pool(delete_team_records)(inputs.team_ids)\nexcept RecursionError:");
  const error = pin("after", activityPath, 124, 130, "The recursion failure may not be retried",
    'raise ApplicationError(\n    f"Recursion limit exceeded deleting team records for {inputs.team_ids}; a cascaded "\n    "row most likely holds a deeply-nested JSON value that json.loads cannot decode. "\n    "Repair that row before retrying.",\n    type="RecursionError",\n    non_retryable=True,\n) from None');
  return {
    title: "Run team-record deletion",
    summary: "The Team-record activity still runs after the merge and handles a RecursionError from the deletion worker.",
    bounds: { x: 223, y: -10, width: 722, height: 300 },
    states: [
      { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The Temporal activity receives the team IDs and starts a heartbeat context.", sources: [declaration] },
      { id: "worker", kind: "call", x: 240, y: 91, title: "Await the team-record worker", detail: "The activity awaits synchronous Team deletion through the worker pool.", opens: "purge", sources: [worker] },
      { id: "complete", kind: "return", x: 240, y: 223, title: "Return normally", detail: "The activity ends after the worker returns normally.", sources: [worker] },
      { id: "recursion", kind: "throw", x: 620, y: 91, title: "Raise non-retryable error", detail: "A RecursionError is translated into a non-retryable ApplicationError.", sources: [worker, error] },
    ],
    transitions: [{ from: "start", to: "worker" }, { from: "worker", to: "complete", label: "Returns" },
      { from: "worker", to: "recursion", label: "RecursionError", route: "side" }],
  };
}

function teamDeletion(side: RevisionSide): PostHogFlowDiagram {
  const start = side === "after" ? 351 : 337;
  const declaration = pin(side, teamPath, start, start, "Team-record deletion entry", "def delete_team_records(team_ids: list[int]) -> None:");
  const locks = pin(side, teamPath, start + 10, start + 12, "Lock the Team rows inside an atomic block",
    "with transaction.atomic():\n    # nosemgrep: hot-parent-row-select-for-update -- Team deletion must block concurrent child inserts.\n    teams = list(Team.objects.select_for_update().filter(id__in=team_ids))");
  const queue = pin(side, teamPath, start + 13, start + 14, "Queue training deletion per Team row",
    'for team in teams:\n    queue_training_deletion(team.pk, "team")');
  const remove = pin(side, teamPath, start + 15, start + 15, "Delete the Team rows using the ORM",
    "Team.objects.filter(id__in=team_ids).delete()");
  const relation = pin(side, "products/event_definitions/backend/models/event_property.py", 8, 8,
    "EventProperty cascades on Team deletion",
    'team = models.ForeignKey("posthog.Team", on_delete=models.CASCADE, db_index=False, related_name="+")');
  return {
    title: "Delete Team rows in a transaction",
    summary: side === "after" ? "The Team delete still cascades to remaining event properties." : "Before the merge, the Team cascade handled event-property deletion.",
    bounds: { x: 10, y: -10, width: 687, height: 588 },
    transaction: { x: 217, y: 81, width: 346, height: 392 },
    states: [
      { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The function receives a list of team IDs.", sources: [declaration] },
      { id: "lock", kind: "database", x: 240, y: 102, title: "Lock matching Team rows", detail: "Hold the row locks while the transaction queues training cleanup and deletes Team records.", sources: [locks] },
      { id: "next", kind: "decision", x: 240, y: 199, title: "Another locked Team row?", detail: "The loop visits each selected row before the ORM delete.", sources: [queue] },
      { id: "queue", kind: "call", x: 240, y: 300, title: "Queue training deletion", detail: "Call the training cleanup helper once for the current Team row.", sources: [queue] },
      { id: "delete", kind: "database", x: 240, y: 406, title: "Delete Team rows", detail: "Django deletes the matching teams. The cascade covers remaining EventProperty rows.", sources: [remove, relation] },
      { id: "complete", kind: "return", x: 240, y: 507, title: "Return normally", detail: "On success, the transaction closes after the ORM delete.", sources: [locks, remove] },
    ],
    transitions: [{ from: "start", to: "lock" }, { from: "lock", to: "next" }, { from: "next", to: "queue", label: "Yes" },
      { from: "queue", to: "next", label: "Next Team row", route: "loop" },
      { from: "next", to: "delete", label: "No · loop done", route: "skip" }, { from: "delete", to: "complete" }],
  };
}

const diagrams: Readonly<Record<string, Readonly<Record<RevisionSide, PostHogFlowDiagram | null>>>> = {
  workflow: { before: workflowSlice("before"), after: workflowSlice("after") },
  activity: { before: null, after: postHogCodeFlows.activity.after },
  teams: postHogCodeFlows.teams,
  purge: { before: null, after: postHogCodeFlows.purge.after },
  "team-activity": { before: postHogCodeFlows.activity.before, after: afterTeamActivity() },
  "team-records": { before: teamDeletion("before"), after: teamDeletion("after") },
};

function workflowSlice(side: RevisionSide): PostHogFlowDiagram | null {
  const diagram = postHogCodeFlows.workflow[side];
  return diagram && {
    ...diagram,
    states: diagram.states.map(state => state.kind === "entry"
      ? { ...state, sources: [postHogParts[side].workflow.sources[0], ...state.sources] }
      : state),
  };
}

export function workflowTreeDiagram(id: string, side: RevisionSide, direct = false): PostHogFlowDiagram | null {
  const context = contextActivities.find(item => item.id === id);
  const diagram = context ? workflowDispatch(context, side) : diagrams[id]?.[side] ?? null;
  if (!diagram || !direct || id !== "workflow" || side !== "after") return diagram;
  return {
    ...diagram,
    states: diagram.states.map(state => state.id === "dispatch" ? {
      ...state,
      kindLabel: "Via Temporal activity",
      opens: "teams",
      detail: "The workflow awaits delete_event_properties_activity. The activity opens a heartbeat context and runs the per-team loop in a worker thread, passing the team IDs and Temporal’s cancellation check.",
      sources: [...state.sources, ...postHogParts.after.activity.sources.slice(0, 2)],
    } : state),
  };
}

export function workflowTreeCallTarget(id: string, side: RevisionSide, state: FlowState): string | undefined {
  if (id === "workflow" && state.id === "continue") return side === "before" ? "clickhouse" : "batch-exports";
  if (!state.opens) return;
  if (id === "workflow" && side === "before") return "team-activity";
  if (id === "team-activity") return "team-records";
  return state.opens;
}

