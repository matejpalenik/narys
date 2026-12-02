import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const json = (path) => JSON.parse(read(path));
const ontology = "docs/ontology/";
const appRouter = ontology + "nextjs_app_router/";
const pins = json(appRouter + "fixtures/representative/source-evidence.json").sources.narys;
const answers = json(appRouter + "validation-reports/run-Hant7I/instance-check.json");
const expected = json(appRouter + "fixtures/representative/expected-answers.json");
const { repository, revision } = pins;
const sourceRoot = "https://github.com/" + repository + "/blob/" + revision + "/";
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const paths = git("ls-tree", "-r", "--name-only", "-z", revision).split("\0").filter(Boolean);
const tracked = new Set(paths);
const fileCache = new Map();

function source(path, start, end, label, sha256) {
  assert(tracked.has(path), path + " is outside the pinned file inventory");
  if (!fileCache.has(path)) fileCache.set(path, git("show", revision + ":" + path).match(/[^\n]*\n|[^\n]+$/g) ?? []);
  const lines = fileCache.get(path);
  const bytes = lines.slice(start - 1, end).join("");
  assert(start > 0 && end <= lines.length && start <= end && bytes.trim(), path + ":" + start);
  if (sha256) assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, path + ":" + start);
  const range = "L" + start + (end === start ? "" : "-L" + end);
  return { path, code: bytes.replace(/\n$/, ""), label, range, href: sourceRoot + path.split("/").map(encodeURIComponent).join("/") + "#" + range };
}

const frontend = json(ontology + "frontend/fixtures/representative/source-evidence.json").sources.narys;
const bridge = json(ontology + "frontend_backend_bridge/fixtures/representative/source-evidence.json").sources.narys;
for (const part of [frontend, bridge]) {
  assert.equal(part.revision, revision);
  assert.equal(part.repository, repository);
}
function pin(index, name, label) {
  const { file, start, end, sha256 } = index.spans[name];
  return source(file, start, end, label, sha256);
}

const app = "apps/narys/";
const src = (file, start, end, label) => source(app + "src/" + file, start, end, label);
const arch = (file, start, end, label) => src("feature/architecture/" + file, start, end, label);
const infra = (file, start, end, label) => arch("infrastructure/" + file, start, end, label);
const logic = (file, start, end, label) => arch("application/" + file + ".ts", start, end, label);
const route = (name, start, end, label) => src("app/api/workspaces/[workspaceId]/" + name + "/route.ts", start, end, label);
const schema = (start, end, label) => infra("adapters/sqlite/schema-sqlite.ts", start, end, label);
const setupWrite = (start, end, label) => infra("writers/workspace-publication-writer-sqlite.ts", start, end, label);

const verified = answers.cases.narys;
for (const key of ["workspace", "runtimeUses", "typeBindings"]) assert.deepEqual(verified[key], expected.cases.narys[key]);
assert.deepEqual(answers.setup, expected.setup);
const [[pageName, workspaceUse, workspaceName, , prop, , binding, , , workspaceEntry]] = verified.workspace;
const [[, clientUse, contractId, , clientExport, clientSpan], [, serverUse, serverContractId, viewOperation, serverExport, serverSpan]] = verified.runtimeUses;
const [[typeImport, typeName, importKind]] = verified.typeBindings;
const [[assessment, request, application, registration, operation, handler, method, handlerName, path, segment, runtime, routeSpan, runtimeSpan]] = answers.setup;
assert.equal(binding, "resolved");
assert.equal(contractId, serverContractId);
assert.equal(importKind, "type-only");

const workspaceEdge = [
  pin(pins, "n:workspace-use-span", "Server page supplies " + prop),
  pin(pins, "n:re-export-span", "Value binding through the UI barrel"),
  pin(pins, "n:workspace-directive-span", "Client entry directive"),
];
const setupRequest = [
  pin(frontend, "request-span", "Browser sends the setup request"),
  pin(bridge, routeSpan, "Mounted route and handler"),
  pin(pins, runtimeSpan, "Declared handler runtime"),
];
const wire = infra("runtime/workspace-runtime.ts", 76, 94, "Request services bind concrete adapters");
const dispatch = infra("runtime/analysis-worker-runtime.ts", 72, 87, "Starting-map work takes priority");
const repositoryAccess = infra("github/github-api.ts", 85, 110, "Resolve the repository and pin the selected area");
const readView = logic("workspace-queries", 21, 40, "Authorize the view before consulting the read port");
const analysisLease = logic("analysis-worker", 73, 86, "Lease due work and read its pinned source");
const compare = logic("merge-analysis-worker", 137, 161, "Compare source at two revisions and attempt publication");
const storeWorkspace = setupWrite(70, 85, "Insert the workspace by the pinned revision");
const storeGrant = setupWrite(86, 94, "Insert the initial maintainer grant");
const storeJob = setupWrite(95, 109, "Insert and return with the starting-map job queued");

const nodes = [];
const relationships = [];
function add(id, title, type, kindLabel, detail, sources, parent, column) {
  nodes.push({ id, title, type, kindLabel, detail, sources, column });
  if (parent) connect("contains", parent, id, sources);
}
function connect(type, from, to, sources, condition, route) {
  relationships.push({ type, from, to, sources, condition, route });
}

add("browser", "Workspace in the browser", "component", "Next.js client entry",
  workspaceName + " renders the map and issues requests for setup, revision views and evidence.", workspaceEdge, null, 0);
add("server", "Narys web server", "component", "Next.js App Router",
  "One application renders workspace entry, handles protected workspace operations and receives GitHub deliveries. Runtime assignments are shown where source supports them.", [wire, src("app/page.tsx", 14, 25)], null, 1);
add("worker", "Analysis worker", "component", "Background Node.js process",
  "The worker advances starting maps and merge reviews independently of incoming browser traffic.", [source("compose.yaml", 47, 60), dispatch], null, 1);
add("sqlite", "Workspace SQLite", "dataStore", "Relational database",
  "The Compose web and worker services point to the same SQLite volume. The table identities below come from the source schema.", [source("compose.yaml", 4, 12), source("compose.yaml", 47, 55), schema(8, 21)], null, 2);
add("github", "GitHub", "component", "External system",
  "GitHub supplies sign-in identity, repository access, pinned source, branch history and change notifications.", [repositoryAccess, src("app/api/github/webhook/route.ts", 11, 38)], null, 2);
add("models", "Model providers", "component", "External integration",
  "The analysis worker selects a provider through its configured TanStack AI adapter.", [infra("runtime/analysis-worker-runtime.ts", 91, 124), infra("inference/tanstack-ai-adapter.ts", 98, 124)], null, 2);
add("contract", "Workspace view contract", "contract", "Shared module",
  "The client uses " + clientExport + " and the server parses with " + serverExport + " from one source module. " + pageName + " also imports " + typeName + " for types only.",
  [arch("view-contract.ts", 63, 75), pin(pins, "n:contract-revision-side-span", "Shared revision vocabulary"), pin(pins, "n:page-type-import-span", "Compile-time import")], null, 1);
add("engineering", "Build, verify and design", "component", "Repository tooling",
  "Build configuration, engineering skills, specifications, verification and design prototypes live alongside the application. Open Files to explore those directories.", [source("pnpm-workspace.yaml", 1, 6), source(".github/workflows/verify.yml", 35, 48), source("ARCHITECTURE.md", 1, 15)], null, 0);

add("browser-setup", "Generate starting map", "workflow", "Browser interaction",
  "A maintainer submits a file or directory. The form trims the input, then the mutation sends it to the configured workspace receiver.", [
    pin(frontend, "form-span", "Form submit binding"), pin(frontend, "button-span", "Visible action"),
    pin(frontend, "mutation-span", "Request mutation"), ...setupRequest,
  ], "browser");
add("choose-path", "Check the selected path", "decision", "Form guard",
  "Empty input is ignored by the form. A non-empty trimmed path is handed to setup.", [pin(frontend, "guard-span", "Blank input guard")], "browser-setup");
add("send-setup", "Send the setup request", "step", "HTTP request",
  "The request includes the selected path as JSON and sends the session cookie with the same-origin request.", [setupRequest[0]], "browser-setup");
connect("next", "choose-path", "send-setup", [setupRequest[0]], "Non-empty path");
add("browser-review", "Review maps and merges", "workflow", "Browser interaction",
  "The workspace reads map and comparison views, switches revisions and requests the source behind a selected observation.", [arch("ui/workspace.tsx", 74, 113), arch("ui/workspace.tsx", 147, 168)], "browser");
add("review-canvas", "Inspect graph and source", "step", "Canvas and inspector",
  "Canvas selection drives inspection. The inspector renders the evidence returned for that observation.", [arch("ui/canvas.tsx", 1, 17), arch("ui/inspector.tsx", 1, 22)], "browser-review");

add("page", "Render workspace entry", "workflow", "Server page",
  pageName + " checks sign-in and workspace access, then gives " + workspaceName + " its initial view.",
  [src("app/page.tsx", 24, 59), ...workspaceEdge], "server");
add("setup", method + " " + path, "workflow", "HTTP operation · " + runtime,
  "The filesystem route segment " + segment + " and exported " + handlerName + " bind the request to this workspace operation. It can queue a new starting-map job.",
  setupRequest.slice(1), "server");
add("validate", "Validate the setup request", "decision", "Request guard",
  "The handler checks origin, content type and body size before decoding and validating the path payload.", [route("setup", 15, 40)], "setup");
add("reject", "Return a validation error", "outcome", "HTTP response",
  "Malformed or disallowed requests return an early private JSON response.", [route("setup", 19, 40), route("setup", 90, 92)], "setup");
add("configure", "Authorize and pin the area", "workflow", "Application operation",
  "A maintainer grant and a valid new area are required before the application saves the pinned configuration.", [route("setup", 42, 49), logic("workspace-commands", 44, 64), logic("workspace-commands", 66, 97), wire], "setup");
connect("next", "validate", "configure", [route("setup", 39, 49)], "Valid request");
connect("next", "validate", "reject", [route("setup", 19, 40)], "Rejected", "side");
add("authorize", "Check maintainer and existing setup", "decision", "Access and state check",
  "The command can return denied, already configured, or invalid path before contacting the repository.", [logic("workspace-commands", 44, 64)], "configure");
add("pin", "Resolve area at a commit", "step", "Repository read",
  "The command resolves the requested area and checks that the returned source is suitable for the starting-map input.", [logic("workspace-commands", 66, 79), repositoryAccess], "configure");
add("persist", "Save configuration and job", "step", "Persistence handoff",
  "The command returns queued only if the publication writer reports a successful configuration save.", [logic("workspace-commands", 81, 103), wire], "configure");
connect("next", "authorize", "pin", [logic("workspace-commands", 55, 71)], "Authorized, new area");
connect("next", "pin", "persist", [logic("workspace-commands", 81, 97)], "Suitable source");
add("view", "GET /api/workspaces/{workspaceId}/view", "workflow", "HTTP operation",
  "The view handler parses the request with " + serverExport + " and delegates authorization and reading to the query service.", [pin(pins, "n:view-route-span", "Registered GET"), route("view", 38, 53), readView], "server");
add("view-check", "Authorize and load the requested view", "step", "Query service",
  "Workspace reads check permission before returning latest maps, comparisons, listings or pinned evidence.", [readView, infra("adapters/sqlite/read-adapter-sqlite.ts", 76, 100)], "view");
add("login", "Sign in and check access", "workflow", "Better Auth · GitHub",
  "Better Auth validates sessions. Narys also checks its workspace permission and repository access before disclosing private data.", [infra("access/session-better-auth.ts", 14, 37), infra("runtime/workspace-runtime.ts", 49, 75)], "server");
add("webhook", "Receive GitHub deliveries", "workflow", "HTTP operation",
  "The GitHub webhook endpoint constructs the delivery receiver, which can record accepted delivery signals for branch reconciliation.", [src("app/api/github/webhook/route.ts", 11, 38), arch("api/github-webhook.ts", 43, 82)], "server");

add("dispatch", "Dispatch due work", "workflow", "Worker invocation",
  "Starting-map work gets first chance. Merge work runs when the first worker reports idle.", [dispatch], "worker");
add("dispatch-first", "Starting-map worker processed work?", "decision", "Worker result",
  "A processed result is returned immediately. An idle result allows the merge analysis worker to run.", [dispatch], "dispatch");
add("dispatch-return", "Return the first worker result", "outcome", "Worker result", "This invocation ends after the starting-map worker returns processed.", [dispatch], "dispatch");
add("dispatch-merge", "Run merge analysis", "step", "Background handoff", "The runtime composes the merge worker and calls it with the same run scope.", [dispatch], "dispatch");
connect("next", "dispatch-first", "dispatch-return", [dispatch], "Processed", "side");
connect("next", "dispatch-first", "dispatch-merge", [dispatch], "Idle");

add("starting", "Build the starting map", "workflow", "Background operation",
  "Claim a job, read its pinned source, propose and verify claims, then publish the map or record retry.", [analysisLease, logic("analysis-worker", 119, 153)], "worker");
add("lease", "Lease a due job", "decision", "Durable queue",
  "A worker claims one due job for this workspace. With no lease it reports idle.", [analysisLease, infra("stores/job-store-sqlite.ts", 16, 43)], "starting");
add("propose", "Read pinned source and propose claims", "step", "Model input",
  "Only the job revision and selected area are passed to the candidate model.", [logic("analysis-worker", 82, 94)], "starting");
add("check", "Check claims against source", "step", "Evidence check",
  "The worker parses structured candidates, checks observations and records a coverage gap if it has no checked observations.", [logic("analysis-worker", 94, 117)], "starting");
add("publish", "Publish map under its lease", "step", "Publication",
  "The worker commits the accepted map with the expected version and lease. Conflict and other failures are recorded for retry.", [logic("analysis-worker", 123, 153)], "starting");
connect("next", "lease", "propose", [analysisLease], "Job leased");
connect("next", "propose", "check", [logic("analysis-worker", 88, 106)]);
connect("next", "check", "publish", [logic("analysis-worker", 119, 134)]);

add("merges", "Reconcile and analyze merges", "workflow", "Background operation",
  "A scan reconciles GitHub history. A leased integration compares before and after source and attempts to advance the published workspace map.", [logic("merge-analysis-worker", 53, 78), compare], "worker");
add("history", "Reconcile tracked branch", "step", "History scan",
  "The worker discovers history for a claimed scan and records its result or failure.", [logic("merge-analysis-worker", 53, 66), infra("github/github-integration-history.ts", 60, 86)], "merges");
add("compare", "Compare and publish pinned revisions", "step", "Integration analysis",
  "The source checker compares both revisions. The aggregate accepts the checked result before the writer can publish it.", [compare], "merges");
add("receive-hints", "Read change signals", "step", "Webhook delivery",
  "The endpoint registers potential change signals. The scan reconciles them against GitHub history.", [src("app/api/github/webhook/route.ts", 25, 38), infra("github/github-integration-history.ts", 108, 126)], "github");
add("repo-reader", "Resolve and read a source revision", "workflow", "GitHub REST API",
  "The reader resolves a commit and selects supported files under the requested path.", [repositoryAccess, infra("github/github-api.ts", 133, 152)], "github");
add("github-auth", "GitHub sign-in and repository access", "step", "GitHub OAuth and API",
  "GitHub OAuth establishes identity. Request authorization can consult GitHub for repository access.", [infra("access/session-better-auth.ts", 14, 37), infra("github/github-api.ts", 42, 66)], "github");
add("model-adapter", "Select and call the model provider", "workflow", "TanStack AI adapter",
  "The adapter selects OpenAI, Anthropic or Ollama from the configured provider and validates structured results against the candidate schema.", [infra("runtime/analysis-worker-runtime.ts", 91, 124), infra("inference/tanstack-ai-adapter.ts", 110, 125), infra("inference/tanstack-ai-adapter.ts", 159, 198)], "models");

add("setup-tx", "Queue starting map atomically", "transaction", "Transaction scope",
  "One SQLite transaction saves the workspace, its first maintainer grant and its queued job. Early conflict or denial paths can bypass these inserts.",
  [setupWrite(20, 42), storeWorkspace, storeGrant, storeJob], "sqlite");
for (const [id, title, evidence] of [
  ["write-workspace", "Insert the workspace", storeWorkspace],
  ["write-grant", "Grant maintainer access", storeGrant],
  ["write-job", "Enqueue the analysis job", storeJob],
]) {
  add(id, title, "step", "Statement effect · Insert", "This insert belongs to the successful setup path and is tied to a declared SQLite table.", [evidence], "setup-tx");
}
connect("next", "write-workspace", "write-grant", [storeWorkspace, storeGrant]);
connect("next", "write-grant", "write-job", [storeGrant, storeJob]);

const databasePath = app + "src/feature/architecture/infrastructure/";
const schemaFiles = ["adapters/sqlite/schema-sqlite.ts", "access/schema-auth-sqlite.ts"];
const tableSources = new Map();
for (const file of schemaFiles) {
  const fullPath = databasePath + file;
  const code = git("show", revision + ":" + fullPath);
  const declarations = [...code.matchAll(/^export const (\w+) = sqliteTable\(\s*'([^']+)'/gm)];
  for (const [index, item] of declarations.entries()) {
    const start = code.slice(0, item.index).split("\n").length;
    const next = declarations[index + 1]?.index ?? code.length;
    const end = start - 1 + code.slice(item.index, next).replace(/\n\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*$/, "").trimEnd().split("\n").length;
    tableSources.set(item[2], {
      source: source(fullPath, start, end, "Drizzle declaration " + item[1]),
      file,
    });
  }
}
assert(tableSources.size > 0);
const tables = [
  ["work-tables", "Workspaces, jobs and grants", ["architecture_workspace", "analysis_job", "architecture_publication", "workspace_grant", "repository_access_verification"]],
  ["merge-tables", "Merge discovery and review", ["github_delivery", "merge_scan", "merge_integration"]],
  ["auth-tables", "Accounts and sessions", ["user", "session", "account", "verification"]],
];
const declared = new Set(tables.flatMap(([, , names]) => names));
assert.deepEqual(declared, new Set(tableSources.keys()), "Place every declared table in the code map");
for (const [id, title, names] of tables) {
  add(id, title, "schema", "Table group", names.length + " declared SQLite tables.", [tableSources.get(names[0]).source], "sqlite");
  for (const name of names) {
    add(name, name, "table", "Table",
      name === "analysis_job" ? "Stores each starting-map job with its pinned revision, retry schedule and lease."
        : name === "architecture_workspace" ? "Stores one configured area and the current published revision."
          : name === "architecture_publication" ? "Stores a complete map payload under a workspace and immutable revision."
            : "Source declaration in " + tableSources.get(name).file + ".",
      [tableSources.get(name).source], id);
  }
}
add("job-revision", "revision", "step", "Column", "The worker reads this required revision from the job lease.", [schema(33, 38), analysisLease], "analysis_job");
add("job-workspace", "workspace_id", "contract", "Foreign key", "Each job references its workspace. Deleting the workspace cascades to its job.", [schema(30, 32)], "analysis_job");
add("job-due-index", "analysis_job_due_idx", "contract", "Index", "Indexes status, next attempt time and lease expiration for due work lookup.", [schema(46, 49), infra("stores/job-store-sqlite.ts", 16, 43)], "analysis_job");
add("publication-identity", "One map per workspace and revision", "contract", "Unique index", "Matches the workspace ID and pinned revision together.", [schema(66, 70)], "architecture_publication");

const migrationDirectory = databasePath + "migrations/sqlite/";
const journalPath = migrationDirectory + "meta/_journal.json";
const journal = JSON.parse(git("show", revision + ":" + journalPath));
add("migrations", "Apply schema migrations", "workflow", "Migration runner",
  "Compose starts the web and worker services after the migration job succeeds. The runner uses the migrations listed in the checked-in journal.",
  [infra("migrations/migrate-sqlite.ts", 7, 17), source("compose.yaml", 28, 38), source(journalPath, 1, 41)], "sqlite");
const migrationLabels = [
  "Create auth tables",
  "Add workspace storage",
  "Add repository ID to analysis jobs",
  "Add merge review storage",
  "Add merge attribution cursor",
];
assert.equal(journal.entries.length, migrationLabels.length);
for (const [index, { tag }] of journal.entries.entries()) {
  const migration = migrationDirectory + tag + ".sql";
  const sql = git("show", revision + ":" + migration);
  const lines = sql.trimEnd().split("\n");
  const evidence = source(migration, 1, Math.min(20, lines.length), tag);
  add(tag, migrationLabels[index], "migration", "Migration definition", "Journal entry " + tag + ".", [evidence], "migrations");
  for (const match of sql.matchAll(/^(CREATE|ALTER) TABLE [`"]([^"`]+)[`"]/gm)) {
    const [, verb, table] = match;
    if (!tableSources.has(table)) continue;
    const line = sql.slice(0, match.index).split("\n").length;
    connect(verb === "CREATE" ? "creates" : "alters", tag, table, [source(migration, line, line, verb + " TABLE " + table), tableSources.get(table).source]);
  }
}

add("build", "Build and run locally", "workflow", "pnpm · Docker Compose",
  "The pnpm workspace includes the Narys app. Compose builds and runs web, migration and worker services.", [source("pnpm-workspace.yaml", 1, 6), source("compose.yaml", 28, 60)], "engineering");
add("verify", "Verify workspace guarantees", "workflow", "CI and integration checks",
  "Verification covers access, publication, merge continuity, browser behavior and Storybook build.", [
    source(".github/workflows/verify.yml", 35, 48),
    source("docs/verification/PROP-002-atomic-publication.md", 1, 18),
  ], "engineering");
add("design", "Explore design and repository guidance", "workflow", "Design and engineering records",
  "The repository tracks architecture and experience decisions, Storybook and skills for working on the software.", [
    source("AGENTS.md", 1, 15), source("DESIGN.md", 1, 12), source("EXPERIENCE.md", 1, 14),
  ], "engineering");

connect("renders", "page", "browser", workspaceEdge);
connect("uses", "browser", "contract", [pin(pins, clientSpan, "Client module use")]);
connect("uses", "view", "contract", [pin(pins, serverSpan, "Server module use")]);
connect("calls", "send-setup", "setup", setupRequest);
connect("calls", "browser-review", "view", [arch("ui/workspace-view-client.ts", 34, 52), route("view", 9, 13)]);
connect("reads", "pin", "repo-reader", [logic("workspace-commands", 66, 79), wire, repositoryAccess]);
connect("calls", "persist", "setup-tx", [logic("workspace-commands", 91, 98), wire, setupWrite(20, 42)]);
connect("writes", "write-workspace", "architecture_workspace", [storeWorkspace, tableSources.get("architecture_workspace").source]);
connect("writes", "write-grant", "workspace_grant", [storeGrant, tableSources.get("workspace_grant").source]);
connect("writes", "write-job", "analysis_job", [storeJob, tableSources.get("analysis_job").source]);
connect("leases", "lease", "analysis_job", [infra("stores/job-store-sqlite.ts", 16, 43), schema(24, 49)]);
connect("writes", "publish", "architecture_publication", [logic("analysis-worker", 123, 134), setupWrite(147, 159)]);
connect("reads", "view-check", "architecture_workspace", [readView, infra("adapters/sqlite/read-adapter-sqlite.ts", 76, 100)]);
connect("calls", "login", "github-auth", [infra("access/session-better-auth.ts", 14, 37), infra("runtime/workspace-runtime.ts", 64, 75)]);
connect("calls", "receive-hints", "webhook", [src("app/api/github/webhook/route.ts", 11, 38)]);
connect("calls", "dispatch-merge", "merges", [dispatch]);
connect("calls", "propose", "model-adapter", [logic("analysis-worker", 88, 94), infra("runtime/analysis-worker-runtime.ts", 55, 67)]);
connect("reads", "propose", "repo-reader", [analysisLease, infra("runtime/analysis-worker-runtime.ts", 55, 67)]);
connect("uses", "history", "receive-hints", [infra("github/github-integration-history.ts", 108, 126)]);
connect("writes", "compare", "merge_integration", [compare, infra("writers/merge-publication-writer-sqlite.ts", 61, 93)]);
connect("verifies", "verify", "server", [source(".github/workflows/verify.yml", 35, 43), source(app + "tests/browser/workspace.spec.ts", 1, 14)]);

const sqlOntology = read(ontology + "sql_database/ontology.ttl");
const sqlTerms = Object.fromEntries([...sqlOntology.matchAll(/^<(urn:uuid:[^>]+)> a owl:Class ;\n(?:(?!\n\n)[\s\S])*?rdfs:label "([^"]+)"@en/gm)]
  .map(([, iri, label]) => [label, iri])
  .filter(([label]) => ["Table", "Column", "Foreign key", "Index", "Statement effect", "Transaction scope", "Migration definition", "Migration runner"].includes(label)));
assert.equal(Object.keys(sqlTerms).length, 8);
const facts = [
  { label: "CQ-023 · Workspace client entry", title: pageName + " renders " + workspaceName,
    ids: [workspaceUse, workspaceEntry] },
  { label: "CQ-024 · Shared contract", title: clientExport + " and " + serverExport + " use one module",
    ids: [clientUse, serverUse, contractId, viewOperation, typeImport] },
  { label: "CQ-025 · Setup request and handler", title: method + " " + path + " · " + runtime,
    ids: [assessment, request, application, registration, operation, handler] },
];
const fileTargets = {
  [workspaceEdge[0].path]: "page",
  [workspaceEdge[2].path]: "browser",
  [setupRequest[0].path]: "send-setup",
  [setupRequest[1].path]: "setup",
  [pin(pins, serverSpan).path]: "view",
  [pin(pins, "n:contract-query-schema-span").path]: "contract",
  [dispatch.path]: "dispatch",
  [storeJob.path]: "setup-tx",
};
for (const [file, id] of Object.entries(fileTargets)) {
  assert(nodes.some(node => node.id === id && node.sources.some(span => span.path === file)), file + " has no evidence in " + id);
}
const artifact = { repository, revision, paths, facts, sqlTerms, fileTargets, nodes, relationships };
const output = new URL("../src/narys-repository-canvas.json", import.meta.url);
const serialized = JSON.stringify(artifact) + "\n";
if (process.argv.includes("--check")) assert.equal(readFileSync(output, "utf8"), serialized);
else writeFileSync(output, serialized);
console.log(paths.length + " pinned paths, " + nodes.length + " semantic nodes, " + relationships.length + " relationships");
