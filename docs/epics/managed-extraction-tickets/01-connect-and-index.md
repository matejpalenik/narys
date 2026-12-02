# Connect and browse a pinned repository

## What to build

Let a maintainer confirm the configured GitHub repository and tracked branch. Store the exact branch head with setup and background work. When the complete inventory is ready, an authorized engineer can browse Files at that commit while semantic analysis is pending. Run SCIP for supported TypeScript projects and record incomplete index coverage.

Parent [managed extraction epic](../managed-repository-extraction-cutover.md). Baseline [approved design and planning inputs](../../approvals/managed-extraction-program-design.md), REQ-004, UX-011, SPEC-001, SPEC-004, SPEC-017, SPEC-024, SPEC-025 and initial progress under SPEC-028. ADR-0023 governs inventory and indexing. Verified Components and merge processing are later slices.

## Acceptance criteria

- [ ] An authorized maintainer connects a public or private test repository. Advance the branch and close and reopen the workspace. The complete tracked tree, including excluded paths, remains browsable at the accepted commit. Repeat setup for the same target and observe one durable initial run.
- [ ] Interrupt enumeration and resume. Files becomes ready only after the inventory matches Git. Verify cross-project symbols in the supported index and an explicit coverage gap when a project lacks build context or language support.
- [ ] Deny setup or Files disclosure for unauthorized callers, a revoked role, a mismatched repository, and an untrusted request origin. New workspaces retain private defaults.

## Program design

### Files

| Path | Change |
|---|---|
| `apps/narys/src/app/api/workspaces/[workspaceId]/{setup,view}/route.ts` | Decode setup branch and authorized Files queries. |
| [Feature files in the approved design](../managed-repository-extraction-program-design.md#files) | Setup commands and ports, workspace aggregate, pinned Git source and SCIP adapter, shared enums, inventory persistence, migrations, and the workspace setup and Code map Files states. |

### Types and signatures

Use the approved `WorkspaceCommands.configure`, `PinnedSourceCodeRepository`, `PinnedSourceCodeRepositorySource.inventory` and `.readFile`, `AnalysisRunReference`, and `IndexedRevision`. `WorkspaceQueries.read` pages Files at an exact inventory. Import shared `AnalysisPhase` and `AnalysisScopeStatus` values. [Approved signatures](../managed-repository-extraction-program-design.md#types-and-signatures)

### Call stack

Setup POST → authorize → resolve branch → save configuration and run atomically. Worker → installation access → pinned Git tree → project discovery and SCIP → verified inventory ready. Protected view → grant → paged inventory.

### Test plan

| Test | Expected evidence |
|---|---|
| `pins repository and branch before the browser closes` | Original pin, one run, authorized public and private setup, denied control. CONF-001, CONF-002, CONF-012, CONF-015. |
| `inventories every tracked path and indexes supported projects` | Exact Git tree including an unsupported utility, interrupted inventory, cross-project symbol resolution and explicit context gap. Files portion of CONF-016. |

### Least confident decisions

Verify the isolated SCIP runner against the representative TypeScript projects without invoking target repository scripts. Review rendered setup, indexing and Files states before integrating them. [Design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions)

## Verify

Apply REVIEW V0 through V3. Run scoped integration and browser checks, verify the disclosure and atomic setup properties, and retain Storybook-to-app evidence. This slice exercises configuration and inventory portions of epic AC-01 and AC-03.

## Dependencies

Existing GitHub App access and workspace grants. The isolated indexer and scoped UI baseline are readiness conditions.

## Approval

Draft pending approval of this body and the ticket plan.
