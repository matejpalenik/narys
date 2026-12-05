# Managed Codex Harness integration

The application owns the extraction job. The Agents API owns the managed session and tool loop. The task protocol below applies to files given to a session. For implementation context see [runtime and representation sources](sources.md) and [persistence guidance](persistence.md).

## Workspace and trusted inputs

```text
/workspace/
  capabilities/skills/extract-semantic-model/  # trusted reviewed skill
  inputs/
    request.json                              # trusted caller contract
    source/                                   # pinned, isolated read-only tree
    inventory.json                            # trusted scope/file inventory
    indexes/                                  # optional SCIP/index metadata and data
    registry/                                 # trusted pinned ontology bundles
  outputs/                                    # writable, artifact handoff only
```

Keep the capability directory outside the analyzed repository. Do not register skills, hooks, MCP configuration or instructions from a target repository. Configure the harness with trusted caller instructions; prevent automatic execution or adoption of untrusted project configuration. Verify actual sandbox protections rather than assuming a prompt enforces read-only access. The caller should materialize source at an exact commit, verify the revision, pin registry artifacts, scan/archive safely, restrict network and use least-privilege read-only source access. Prefer caller-mediated source retrieval or a read-only source MCP over giving the agent GitHub write credentials. Store API credentials outside the agent's accessible filesystem. Do not run indexers/build tooling from untrusted repositories with production credentials. Code-index generation may itself run dependency tooling; isolate and authorize that stage separately.

OpenAI-hosted sandboxes document uploading files/skills and publishing files under `/workspace/outputs` as immutable artifacts at completed turns. Self-hosted environments can register trusted skill parents via `environment.capability_directories`; ensure they exist before discovery. Check the current environment-specific capability setup and file/artifact limits. Use bounded task files, not a multi-million-line prompt. See [Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview), [skills](https://developers.openai.com/api/docs/guides/tools-skills#agents-api), and [hosted environments](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted).

## Caller request

Validate the [task request](../assets/schemas/task-request.schema.json) before starting. Paths are relative to the caller's trusted task root. The `registryDigest`, inventory digest, and accepted selection digest identify exact artifact bytes. The caller supplies `requestDigest` using its canonical serialization contract.

| Field | Meaning |
|---|---|
| `runId`, `taskId`, `attemptId` | Caller-assigned immutable run, logical task and attempt identity |
| `mode` | `select` or `extract` |
| `source` | Repository ID, full commit/revision and snapshot digest; source location and byte conventions recorded separately |
| `sourceRoot`, `inventory` | Scoped source root and pinned inventory artifact path/digest |
| `registryDigest`, `registryPath` | Approved catalog snapshot and available module bundles |
| `requestDigest` | Caller-derived digest of the task payload, excluding the digest field itself, using a defined serialization |
| `scope` | Package roots, included/excluded paths, allowed boundary traversal and candidate seeds |
| `competencyQuestions` | Required answer/graph scope and supported module rules; prioritize actual UI journeys |
| `indexes` | Optional indexer/version, exact revision/digests, root mapping, coverage and tool access |
| `selection` | Accepted selection path and digest, required for extraction only |
| `previousSnapshot` | Optional immutable prior graph and dependency information for incremental work |
| `budgets` | Maximum output bytes, tool calls and repair attempts, with optional subagent limit |
| `outputDirectory` | Caller-controlled output directory |

Schedule a `select` task from the deterministic inventory and approved registry. Verify its selection artifact before issuing any dependent `extract` tasks. Each task carries the same pinned source and registry and its own task, attempt, and request identifiers. Give extraction only the accepted module scope and scoped source. A suggested session input is:

```text
Use the extract-semantic-model skill in the trusted capability directory.
Read /workspace/inputs/request.json. Work only on its pinned source and approved registry.
Perform the mode in the request and write its single JSON artifact using the packaged schema.
Preserve uncertainty and exact evidence. Do not change source or ontology, execute project code, or publish directly to Narys. Stop at the task budget.
```

Do not treat the suggested instruction as a security boundary or the session result as proof of correctness. The caller independently downloads artifacts, verifies digests, schema and semantics, and records the model, harness/runtime version where available, actual module versions, task status, duration and usage. Retries reuse the logical task ID with a new attempt ID; store attempts separately. Import idempotently by run/task/attempt/artifact digest, accept at most one chosen result per task generation, and never accept stale work into a newer source revision.

## Task boundaries and reuse

Partition work by project and source-defined workflow. Each extraction task returns a bounded fragment with explicit coverage. Queue bounded follow-up tasks for cross-boundary gaps. The caller persists checkpoints and reconciles accepted fragments. Treat the caller-owned seed IDs and staged source as the assignment. During selection, use `gaps[].detail` with `tool-budget` or `output-budget` when the turn ends before the assigned work can be examined. During extraction, report each unfinished seed for the applicable selected module as `unexamined`, or as `partial` if you have checked facts for it, with the same corresponding reason. Only the caller schedules a continuation.

Use index queries with pagination, per-task output budgets and conservative dependency recording. Store immutable outputs and advance a current-snapshot pointer transactionally only after validation. If a newer revision arrived, retain old analysis as historical or cancel according to policy; do not replace the newer published graph. Incremental reanalysis should reuse unchanged accepted partitions only after checking all relevant source, configuration, lookup-scope, index, ontology and extraction-rule dependencies. If uncertain, reanalyze the entire affected partition. A result from a parent revision must not be relabeled as evidence for a new revision without validating source and binding dependencies and recording the derivation.

## Same-session managed extraction

An extraction request may bind workContext by path and digest. The context identifies the project snapshot, checked ontology selection, proof profile and current work. Use it with the original project snapshot and checked claim pages. A continuation reports coverage for its assigned seeds and adds source-supported findings that address pending work. Previously accepted facts remain available through their checked IDs.

For structured-coverage-1, read pending seeds and any byte ranges from workContext. A continuation uses the same authorized snapshot and accepted-claim pages. Report newly checked work and its dispositions. The caller retains unfinished seeds for another turn and independently decides when a gap is terminal.
