import type { SourceExcerpt } from "./presentation";
import type { RevisionSide } from "@narys/ui/legacy/workspace/repository-canvas/RevisionSwitch";

export const postHogMerge = {
  id: 115657, repository: "PostHog/posthog", branch: "master",
  url: "https://github.com/PostHog/posthog/pull/115657",
  commits: {
    before: "855263bc7846a3f94fb4f55ed23213915efdd039",
    after: "b177f55cc7715a5248a55a989a2032b16d49754b",
  },
} as const;

const workflow = "posthog/temporal/delete_teams/workflows.py";
const activity = "posthog/temporal/delete_teams/activities.py";
const team = "posthog/models/team/util.py";
const purge = "products/event_definitions/backend/logic/event_property_purge.py";

export function pin(side: RevisionSide, path: string, start: number, end: number, label: string, code: string): SourceExcerpt {
  const range = start === end ? `L${start}` : `L${start}-L${end}`;
  return { path, range, label, code, href: `https://github.com/${postHogMerge.repository}/blob/${postHogMerge.commits[side]}/${path}#${range}` };
}

const beforeCascade = pin("before", team, 347, 352, "Team deletion uses the Django cascade",
  "with transaction.atomic():\n    # nosemgrep: hot-parent-row-select-for-update -- Team deletion must block concurrent child inserts.\n    teams = list(Team.objects.select_for_update().filter(id__in=team_ids))\n    for team in teams:\n        queue_training_deletion(team.pk, \"team\")\n    Team.objects.filter(id__in=team_ids).delete()");
const beforeRelation = pin("before", "products/event_definitions/backend/models/event_property.py", 8, 8,
  "EventProperty cascades on Team deletion",
  'team = models.ForeignKey("posthog.Team", on_delete=models.CASCADE, db_index=False, related_name="+")');
const beforeWorkflow = pin("before", workflow, 158, 164, "Workflow schedules team-record deletion",
  "await temporalio.workflow.execute_activity(\n    delete_team_records_activity,\n    team_inputs,\n    start_to_close_timeout=LIGHT_ACTIVITY_TIMEOUT,\n    heartbeat_timeout=LIGHT_HEARTBEAT_TIMEOUT,\n    retry_policy=DELETE_RETRY_POLICY,\n)");
const beforeActivity = pin("before", activity, 104, 105, "Activity invokes the team deletion helper",
  "try:\n    await database_sync_to_async_pool(delete_team_records)(inputs.team_ids)");
const scheduled = pin("after", workflow, 119, 126, "Patch-gated workflow activity",
  'if temporalio.workflow.patched("delete-event-properties"):\n    await temporalio.workflow.execute_activity(\n        delete_event_properties_activity,\n        team_inputs,\n        start_to_close_timeout=HEAVY_ACTIVITY_TIMEOUT,\n        heartbeat_timeout=HEAVY_HEARTBEAT_TIMEOUT,\n        retry_policy=DELETE_RETRY_POLICY,\n    )');
const activityCallback = pin("after", activity, 46, 48, "Activity supplies the cancellation callback",
  "await database_sync_to_async_pool(_delete_event_properties_for_teams)(\n    inputs.team_ids, should_stop=temporalio.activity.is_cancelled\n)");
const wrapper = pin("after", team, 168, 170, "A false result stops the team wrapper",
  'for team_id in team_ids:\n    if not delete_event_properties_for_team(team_id, should_stop=should_stop, batch_size=batch_size):\n        raise TeamPurgeStopped(f"The event property purge of team {team_id} stopped before it finished")');
const signature = pin("after", purge, 11, 13, "Function inputs and default batch size",
  "def delete_event_properties_for_team(\n    team_id: int, should_stop: Callable[[], bool] | None = None, batch_size: int = 10000\n) -> bool:");
const routeDatabase = pin("after", purge, 19, 20, "Resolve the write database from the model",
  "table = EventProperty._meta.db_table\nalias = router.db_for_write(EventProperty)");
const initialize = pin("after", purge, 30, 31, "Initialize the keyset cursor and enter the loop",
  'last_property, last_id = "", 0\nwhile True:');
const stopped = pin("after", purge, 32, 33, "Check cancellation before opening the transaction",
  "if should_stop is not None and should_stop():\n    return False");
const selectSql = pin("after", purge, 22, 25, "The SQL reads keys beyond the previous cursor",
  "select_batch = (\n    f'SELECT id, property, ctid::text FROM \"{table}\" WHERE team_id = %s AND (property, id) > (%s, %s) '\n    \"ORDER BY property, id LIMIT %s\"\n)");
const batch = pin("after", purge, 34, 36, "Read a page through the routed transaction and cursor",
  "with transaction.atomic(using=alias), connections[alias].cursor() as cursor:\n    cursor.execute(select_batch, [team_id, last_property, last_id, batch_size])\n    rows = cursor.fetchall()");
const deleteSql = pin("after", purge, 28, 28, "Database delete statement",
  'delete_batch = f\'DELETE FROM "{table}" WHERE ctid = ANY(%s::tid[]) AND id = ANY(%s) AND team_id = %s\'');
const deleteRows = pin("after", purge, 37, 38, "Delete only when the page contains rows",
  "if rows:\n    cursor.execute(delete_batch, [[row[2] for row in rows], [row[0] for row in rows], team_id])");
const shortPage = pin("after", purge, 39, 40, "A short page ends the batch loop",
  "if len(rows) < batch_size:\n    return True");
const advance = pin("after", purge, 41, 42, "Advance the cursor and wait before the next iteration",
  "last_id, last_property = rows[-1][0], rows[-1][1]\ntime.sleep(0.1)");

export type Explanation = {
  readonly title: string;
  readonly detail: string;
  readonly sources: readonly SourceExcerpt[];
};

export const postHogPartGroups = [
  { id: "workflow", title: "Workflow orchestration", parts: ["workflow"] },
  { id: "cleanup", title: "Deletion implementation", parts: ["activity", "purge"] },
  { id: "database", title: "Database integration", parts: ["database"] },
] as const;

export type PostHogPartId = typeof postHogPartGroups[number]["parts"][number];
type Part = Explanation & { readonly symbol: string; readonly caption: string };

const workflowDeclaration = '@temporalio.workflow.defn(name="delete-teams-data")\nclass DeleteTeamsDataWorkflow(PostHogWorkflow):';

export const postHogParts: Record<RevisionSide, Record<PostHogPartId, Part>> = {
  before: {
    workflow: {
      title: "Team deletion workflow", symbol: "DeleteTeamsDataWorkflow", caption: "Coordinates deletion for a set of teams.",
      detail: "The workflow passes the selected teams to the team-record deletion activity. Event properties are removed during that activity’s Team row cascade.",
      sources: [pin("before", workflow, 71, 72, "Team deletion workflow declaration", workflowDeclaration), beforeWorkflow],
    },
    activity: {
      title: "Team-record deletion activity", symbol: "delete_team_records_activity", caption: "Runs team-record deletion in a worker thread.",
      detail: "The Temporal activity accepts team IDs, runs with a heartbeater, and invokes the synchronous team-record deletion helper through the pool.",
      sources: [pin("before", activity, 99, 102, "Team-record activity declaration",
        "@temporalio.activity.defn\nasync def delete_team_records_activity(inputs: TeamDataActivityInputs) -> None:\n    async with Heartbeater():\n        from posthog.models.team.util import delete_team_records"), beforeActivity],
    },
    purge: {
      title: "Team-record deletion function", symbol: "delete_team_records", caption: "Removes event properties through the Team cascade.",
      detail: "The function locks the Team rows inside a transaction and deletes them. EventProperty’s foreign key marks its rows for cascade deletion.",
      sources: [pin("before", team, 337, 337, "Team-record deletion declaration", "def delete_team_records(team_ids: list[int]) -> None:"), beforeCascade, beforeRelation],
    },
    database: {
      title: "Django database layer", symbol: "django.db", caption: "Supplies the transaction for the Team delete.",
      detail: "The PostHog call site uses Django’s transaction API to enclose the row locks and ORM delete. The foreign key ties the resulting cascade to EventProperty.",
      sources: [pin("before", team, 343, 343, "Django transaction import", "from django.db import transaction"), beforeCascade, beforeRelation],
    },
  },
  after: {
    workflow: {
      title: "Team deletion workflow", symbol: "DeleteTeamsDataWorkflow", caption: "Coordinates deletion for a set of teams.",
      detail: "The workflow schedules a dedicated event-property deletion activity before deleting Team rows. A Temporal patch gate controls whether it adds that activity.",
      sources: [pin("after", workflow, 72, 73, "Team deletion workflow declaration", workflowDeclaration), scheduled],
    },
    activity: {
      title: "Event-property deletion activity", symbol: "delete_event_properties_activity", caption: "Starts event-property cleanup for the selected teams.",
      detail: "The Temporal activity accepts team IDs and uses a heartbeater. It passes a cancellation callback to a synchronous wrapper, which invokes the purge once per team and stops if a purge returns False.",
      sources: [pin("after", activity, 40, 43, "Event-property activity declaration",
        "@temporalio.activity.defn\nasync def delete_event_properties_activity(inputs: TeamDataActivityInputs) -> None:\n    async with Heartbeater():\n        from posthog.models.team.util import _delete_event_properties_for_teams"), activityCallback, wrapper],
    },
    purge: {
      title: "Event-property purge function", symbol: "delete_event_properties_for_team", caption: "Deletes one team’s event properties in batches.",
      detail: "The function resolves the write database and checks cancellation before each page. It returns True on a short page and False on cancellation. A full page advances the cursor and starts another iteration.",
      sources: [signature, routeDatabase, stopped, batch, deleteRows, shortPage, advance],
    },
    database: {
      title: "Django database layer", symbol: "django.db", caption: "Supplies the router, connection and transaction for each batch.",
      detail: "The PostHog call site asks Django’s router for the write alias and runs the page read and any delete through that connection in one transaction.",
      sources: [pin("after", purge, 6, 6, "Django database imports", "from django.db import connections, router, transaction"), routeDatabase, batch, deleteRows],
    },
  },
};

export const postHogHandoffTargets = { workflow: "activity", activity: "purge", purge: "database" } as const;
export type PostHogHandoffId = keyof typeof postHogHandoffTargets;

export const postHogHandoffs: Record<RevisionSide, Record<PostHogHandoffId, Explanation>> = {
  before: {
    workflow: { title: "Schedule team-record deletion", detail: "The workflow passes the team input to the team-record activity with timeout, heartbeat and retry settings.", sources: [beforeWorkflow, beforeActivity] },
    activity: { title: "Pass team IDs to the deletion function", detail: "The activity sends the IDs to the synchronous function through the worker pool.", sources: [beforeActivity] },
    purge: { title: "Delete the Team rows through the ORM", detail: "The deletion runs in a Django transaction. The foreign key makes the Team delete cascade to EventProperty rows.", sources: [beforeCascade, beforeRelation] },
  },
  after: {
    workflow: { title: "Schedule the activity when the patch is active", detail: "The Temporal patch gate enables the workflow to pass the team input, timeouts and retry policy to the new activity.", sources: [scheduled, activityCallback] },
    activity: { title: "Pass each team ID and the cancellation check", detail: "The activity hands its team IDs and cancellation callback to a wrapper. The wrapper calls the purge function for each team.", sources: [activityCallback, wrapper] },
    purge: { title: "Route and write a page in one transaction", detail: "PostHog routes the writes using the EventProperty model, then reads and deletes through the Django cursor.", sources: [routeDatabase, batch, deleteRows] },
  },
};

export const purgeComponents = [
  { id: "workflow", label: "Team deletion workflow", role: "Coordinates the deletion phases" },
  { id: "purge", label: "Event-property cleanup", role: "Removes event properties for a team" },
  { id: "database", label: "Django database layer", role: "Routes writes to PostgreSQL" },
] as const;
export type PurgeComponentId = typeof purgeComponents[number]["id"];

export const componentSteps: Record<RevisionSide, Record<PurgeComponentId, readonly Explanation[]>> = {
  before: {
    workflow: [{ title: "Schedule team-record deletion", detail: "The workflow calls the team-record activity.", sources: [beforeWorkflow, beforeActivity] }],
    purge: [{ title: "Clean up through the team cascade", detail: "Event properties are handled when the Team rows are deleted.", sources: [beforeCascade, beforeRelation] }],
    database: [{ title: "Delete with the Django ORM", detail: "The team helper locks the Team rows and runs the ORM delete in a transaction.", sources: [beforeCascade] }],
  },
  after: {
    workflow: [
      { title: "Schedule the new batch activity", detail: "The Temporal patch gate controls whether the workflow adds this activity.", sources: [scheduled] },
      { title: "Pass cancellation to the worker", detail: "The activity supplies a cancellation callback to the synchronous team wrapper.", sources: [activityCallback, wrapper] },
    ],
    purge: [
      { title: "Walk a team’s event properties in pages", detail: "The purge reads and deletes pages of up to 10,000 rows by default.", sources: [signature, selectSql, batch, deleteRows] },
      { title: "Report whether the scan finished", detail: "A short page returns True. Cancellation returns False and the outer wrapper raises TeamPurgeStopped.", sources: [shortPage, stopped, wrapper] },
    ],
    database: [
      { title: "Route the write", detail: "Django resolves the write alias for EventProperty.", sources: [routeDatabase] },
      { title: "Read and delete each page", detail: "A routed cursor in an atomic block reads and, when needed, deletes the selected page with SQL.", sources: [batch, deleteRows, deleteSql] },
    ],
  },
};

export type FlowState = Explanation & {
  readonly id: string;
  readonly kind: "entry" | "action" | "call" | "decision" | "database" | "wait" | "return" | "throw" | "continue" | "subflow" | "loop" | "migration" | "schema" | "table";
  readonly kindLabel?: string;
  readonly x: number;
  readonly y: number;
  readonly opens?: PostHogFlowId;
};

export interface FlowTransition {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly route?: "side" | "skip" | "loop" | "merge";
  readonly lane?: number;
  readonly across?: "right" | "left";
  readonly relationship?: boolean;
  readonly handoff?: { readonly id: string; readonly action: string };
}

export interface PostHogFlowDiagram {
  readonly title: string;
  readonly summary: string;
  readonly states: readonly FlowState[];
  readonly transitions: readonly FlowTransition[];
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly transaction?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

export const flowComparison: Record<RevisionSide, PostHogFlowDiagram> = {
  before: {
    title: "Event properties in the team cascade",
    summary: "The prior path reaches event properties through the Team row delete.",
    bounds: { x: 224, y: -10, width: 332, height: 300 },
    states: [
      { id: "start", kind: "entry", x: 240, y: 0, title: "Start", detail: "The workflow invokes the team-record activity.", sources: [beforeWorkflow, beforeActivity] },
      { id: "cascade", kind: "database", x: 240, y: 112, title: "Delete Team rows", detail: "Django locks the Team rows, queues training cleanup, and deletes the teams. Event-property cleanup is part of the cascade.", sources: [beforeCascade, beforeRelation] },
      { id: "complete", kind: "return", x: 240, y: 224, title: "Team deletion returns", detail: "The transaction ends after the ORM delete on this path.", sources: [beforeCascade] },
    ],
    transitions: [{ from: "start", to: "cascade" }, { from: "cascade", to: "complete" }],
  },
  after: {
    title: "Delete event properties in batches",
    summary: "One team per call. Follow the cancellation and normal return paths. Database errors can propagate.",
    bounds: { x: 10, y: -15, width: 939, height: 750 },
    transaction: { x: 218, y: 246, width: 344, height: 277 },
    states: [
      { id: "start", kind: "entry", x: 240, y: 0, title: "Start", detail: "The function accepts a team, an optional cancellation callback, and a default batch size of 10,000.", sources: [signature] },
      { id: "init", kind: "action", x: 240, y: 77, title: "Select database and initialize cursor", detail: "Use the model’s write alias. Start the (property, id) cursor at an empty string and zero.", sources: [routeDatabase, initialize] },
      { id: "cancel", kind: "decision", x: 240, y: 170, title: "Cancellation requested?", detail: "The callback is evaluated before each transaction, when present.", sources: [stopped, activityCallback] },
      { id: "interrupted", kind: "return", x: 650, y: 170, title: "Return False", detail: "The scan stops before reading another page. The team wrapper raises TeamPurgeStopped.", sources: [stopped, wrapper] },
      { id: "read", kind: "database", x: 240, y: 265, title: "Read the next page", detail: "Within the routed transaction, read keys ordered by (property, id) beyond the saved cursor.", sources: [batch, selectSql] },
      { id: "rows", kind: "decision", x: 240, y: 360, title: "Any rows in this page?", detail: "Only a nonempty page enters the delete branch.", sources: [deleteRows] },
      { id: "delete", kind: "database", x: 240, y: 455, title: "Delete the page", detail: "Run the SQL delete through the same cursor before leaving the transaction.", sources: [batch, deleteRows, deleteSql] },
      { id: "short", kind: "decision", x: 240, y: 550, title: "Fewer rows than the batch size?", detail: "After the transaction, compare rows read with the batch size.", sources: [shortPage] },
      { id: "complete", kind: "return", x: 650, y: 550, title: "Return True", detail: "The final short page ends this team’s scan.", sources: [shortPage] },
      { id: "advance", kind: "wait", x: 240, y: 645, title: "Advance cursor and wait 100 ms", detail: "Use the last page row to update both cursor keys, wait, then check cancellation again.", sources: [advance, initialize, stopped] },
    ],
    transitions: [
      { from: "start", to: "init" }, { from: "init", to: "cancel" },
      { from: "cancel", to: "read", label: "No" }, { from: "cancel", to: "interrupted", label: "Yes", route: "side" },
      { from: "read", to: "rows" }, { from: "rows", to: "delete", label: "Yes" }, { from: "rows", to: "short", label: "No · skip delete", route: "skip" },
      { from: "delete", to: "short" }, { from: "short", to: "complete", label: "Yes", route: "side" },
      { from: "short", to: "advance", label: "No · full page" }, { from: "advance", to: "cancel", label: "Next batch", route: "loop" },
    ],
  },
};

const workflowContinues = pin("after", workflow, 128, 131, "The next deletion phase",
  "# Temporal schedules owned by the teams must be torn down explicitly (CASCADE won't).\nawait temporalio.workflow.execute_activity(\n    delete_batch_exports_activity,\n    team_inputs,");
const priorWorkflowContinues = pin("before", workflow, 165, 167, "Then enqueue ClickHouse deletion",
  "await temporalio.workflow.execute_activity(\n    enqueue_clickhouse_deletion_activity,\n    team_inputs,");
const priorActivityError = pin("before", activity, 113, 119, "A recursion error becomes non-retryable",
  'raise ApplicationError(\n    f"Recursion limit exceeded deleting team records for {inputs.team_ids}; a cascaded "\n    "row most likely holds a deeply-nested JSON value that json.loads cannot decode. "\n    "Repair that row before retrying.",\n    type="RecursionError",\n    non_retryable=True,\n) from None');
const teamsSignature = pin("after", team, 161, 163, "The wrapper receives team IDs and a cancellation check",
  "def _delete_event_properties_for_teams(\n    team_ids: list[int], should_stop: Callable[[], bool] | None = None, batch_size: int = 10000\n) -> None:");

export type PostHogFlowId = "workflow" | "activity" | "teams" | "purge";
const compactBounds = { x: 224, y: -10, width: 332, height: 300 };
const branchBounds = { x: 223, y: -10, width: 730, height: 402 };

export const postHogCodeFlows: Record<PostHogFlowId, Record<RevisionSide, PostHogFlowDiagram | null>> = {
  workflow: {
    before: {
      title: "Dispatch team-record deletion",
      summary: "This portion of the workflow used the Team delete to remove event properties.",
      bounds: compactBounds,
      states: [
        { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The team-record stage follows the bulky child-data deletion stages.", sources: [beforeWorkflow] },
        { id: "dispatch", kind: "call", x: 240, y: 105, title: "Await team-record deletion", detail: "Temporal runs the activity with the team input, timeout, heartbeat and retry policy.", opens: "activity", sources: [beforeWorkflow] },
        { id: "continue", kind: "continue", x: 240, y: 214, title: "Enqueue ClickHouse deletion", detail: "After the activity completes, the workflow goes on to enqueue the ClickHouse work.", sources: [priorWorkflowContinues] },
      ],
      transitions: [{ from: "start", to: "dispatch" }, { from: "dispatch", to: "continue" }],
    },
    after: {
      title: "Dispatch event-property deletion",
      summary: "The patch gate controls one activity. Both normal paths continue to the next deletion phase.",
      bounds: { x: 223, y: -10, width: 465, height: 391 },
      states: [
        { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "Start at the patch-gated portion of the workflow after the bulky activity loop.", sources: [scheduled] },
        { id: "patch", kind: "decision", x: 240, y: 92, title: "Temporal patch active?", detail: "The workflow checks the delete-event-properties patch before adding the new activity, for compatibility with in-flight workflow replay.", sources: [scheduled] },
        { id: "dispatch", kind: "call", x: 240, y: 198, title: "Await event-property deletion", detail: "Temporal runs the cleanup activity with the team input, timeout, heartbeat and retry policy. A failure may propagate.", opens: "activity", sources: [scheduled] },
        { id: "continue", kind: "continue", x: 240, y: 307, title: "Continue to batch-export deletion", detail: "The next activity runs after either skipping or completing the gated event-property deletion.", sources: [workflowContinues] },
      ],
      transitions: [{ from: "start", to: "patch" }, { from: "patch", to: "dispatch", label: "Yes" },
        { from: "patch", to: "continue", label: "No · skip cleanup", route: "skip" }, { from: "dispatch", to: "continue" }],
    },
  },
  activity: {
    before: {
      title: "Run team-record deletion",
      summary: "The activity awaits a worker thread and handles RecursionError as a non-retryable failure.",
      bounds: branchBounds,
      states: [
        { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "This Temporal activity receives the team IDs.", sources: [postHogParts.before.activity.sources[0]] },
        { id: "worker", kind: "call", x: 240, y: 91, title: "Await the team-record worker", detail: "The activity runs in a heartbeat context and awaits the synchronous deletion through the pool.", opens: "purge", sources: [postHogParts.before.activity.sources[0], beforeActivity] },
        { id: "complete", kind: "return", x: 240, y: 223, title: "Return normally", detail: "The activity finishes after the deletion helper returns normally.", sources: [beforeActivity] },
        { id: "recursion", kind: "throw", x: 620, y: 91, title: "Raise non-retryable error", detail: "A RecursionError from the helper is re-raised as a smaller, non-retryable ApplicationError.", sources: [priorActivityError] },
      ],
      transitions: [{ from: "start", to: "worker" }, { from: "worker", to: "complete", label: "Worker returns" },
        { from: "worker", to: "recursion", label: "RecursionError", route: "side" }],
    },
    after: {
      title: "Run the cleanup activity",
      summary: "The activity hands the team IDs and Temporal’s cancellation check to a worker thread.",
      bounds: compactBounds,
      states: [
        { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The activity receives TeamDataActivityInputs and starts a heartbeat context.", sources: [postHogParts.after.activity.sources[0]] },
        { id: "worker", kind: "call", x: 240, y: 105, title: "Await the per-team worker", detail: "The worker pool invokes the synchronous wrapper with team IDs and the cancellation callback.", opens: "teams", sources: [activityCallback, teamsSignature] },
        { id: "complete", kind: "return", x: 240, y: 214, title: "Return normally", detail: "A normal return from the worker completes the activity. Worker errors can propagate.", sources: [activityCallback] },
      ],
      transitions: [{ from: "start", to: "worker" }, { from: "worker", to: "complete", label: "Worker returns" }],
    },
  },
  teams: {
    before: null,
    after: {
      title: "Purge each team in turn",
      summary: "This loop iterates over teams. Each iteration calls a separate function that loops over database batches.",
      bounds: { x: 10, y: -10, width: 943, height: 394 },
      states: [
        { id: "start", kind: "entry", x: 240, y: 0, title: "Enter", detail: "Start with the team IDs, cancellation check and batch size.", sources: [teamsSignature] },
        { id: "next", kind: "decision", x: 240, y: 91, title: "Another team ID?", detail: "The for loop takes the next team ID, or ends when there are none left.", sources: [wrapper] },
        { id: "complete", kind: "return", x: 650, y: 91, title: "Return normally", detail: "After exhausting the team IDs, the wrapper returns None.", sources: [teamsSignature, wrapper] },
        { id: "purge-team", kind: "call", x: 240, y: 197, title: "Purge this team’s event properties", detail: "Call the per-team purge with this ID, batch size and cancellation check.", opens: "purge", sources: [wrapper, signature] },
        { id: "result", kind: "decision", x: 240, y: 303, title: "Purge returned False?", detail: "False means the scan stopped. A completed scan returns True and the loop advances.", sources: [wrapper, stopped, shortPage] },
        { id: "stopped", kind: "throw", x: 650, y: 303, title: "Raise TeamPurgeStopped", detail: "The exception stops the loop before the remaining teams run.", sources: [wrapper] },
      ],
      transitions: [{ from: "start", to: "next" }, { from: "next", to: "complete", label: "No", route: "side" },
        { from: "next", to: "purge-team", label: "Yes" }, { from: "purge-team", to: "result" },
        { from: "result", to: "stopped", label: "Yes", route: "side" }, { from: "result", to: "next", label: "No · next team", route: "loop" }],
    },
  },
  purge: flowComparison,
};
