# Connect and browse a pinned repository

The first-party acceptance check below is proposed for review. The [approved ticket snapshot](../../approvals/managed-extraction-tickets-aa4c3d91a0a7/01-connect-and-index.md.snapshot) records the prior wording.

## What to build

Let a maintainer confirm the configured GitHub repository and tracked branch. Store the exact branch head with setup and background work. When the complete inventory is ready, an authorized engineer can browse Files at that commit while semantic analysis is pending. Run SCIP for supported TypeScript projects and record incomplete index coverage.

Parent [managed extraction epic](../managed-repository-extraction-cutover.md). Baseline [approved design and planning inputs](../../approvals/managed-extraction-program-design.md), REQ-004, UX-011, SPEC-001, SPEC-004, SPEC-017, SPEC-024, SPEC-025 and initial progress under SPEC-028. ADR-0023 governs inventory and indexing. Verified Components and merge processing are later slices.

## Acceptance criteria

- [ ] An authorized maintainer connects a public or private test repository. Advance the branch and close and reopen the workspace. The complete tracked tree, including excluded paths, remains browsable at the accepted commit. Repeat setup for the same target and observe one durable initial run.
- [ ] Interrupt enumeration and resume. Files becomes ready only after every tracked entry matches the accepted Git tree. Enumerate all Files pages, including excluded paths, and compare the paths and entry kinds to Git. Check the stored object IDs against the same tree.
- [ ] Run the isolated indexer on the two pinned fixtures named in the test plan. Verify the selected reference and definition spans in the accepted source. The spans must share a SCIP symbol. The primary fixture must cross two first-party workspace packages. The comparison fixture exercises the same check in a second TypeScript repository. Report any unresolved first-party binding as a coverage gap.
- [ ] Deny setup or Files disclosure for unauthorized callers, a revoked role, a mismatched repository, and an untrusted request origin. New workspaces retain private defaults.

## Program design

### Files

| Path | Change |
|---|---|
| `apps/narys/src/app/api/workspaces/[workspaceId]/{setup,view}/route.ts` | Decode setup branch and authorized Files queries. |
| [Feature files in the approved design](../managed-repository-extraction-program-design.md#files) | Setup commands and ports, workspace aggregate, pinned Git source and SCIP adapter, shared enums, inventory persistence, migrations, and the workspace setup and Code map Files states. |
| [Program design](../managed-repository-extraction-program-design.md#least-confident-decisions) and [#12 readiness](02-publish-initial-map.md#readiness-check) | Amend the verification target and apply it to the committed candidate. The amendment needs no new production interface or schema. |

### Types and signatures

Use the approved `WorkspaceCommands.configure`, `PinnedSourceCodeRepository`, `PinnedSourceCodeRepositorySource.inventory` and `.readFile`, `AnalysisRunReference`, and `IndexedRevision`. `WorkspaceQueries.read` pages Files at an exact inventory. Import shared `AnalysisPhase` and `AnalysisScopeStatus` values. [Approved signatures](../managed-repository-extraction-program-design.md#types-and-signatures)

```ts
/** Supplies the accepted run's stored artifacts to the next analysis phase. */
interface RepositoryAnalysisStore {
  /** Reads the sealed inventory and any available index at the exact accepted revision. */
  indexedRevision(run: AnalysisRunReference, registry: ArtifactDigest): IndexedRevision | undefined;
}
```

For acceptance, both endpoints of a first-party link belong to the team's tracked source at the accepted pin. Installed and vendored library internals are outside the map. Dependency declarations can supply compiler context when a first-party check needs them. A partial index can pass a selected binding check when its exact symbol and both tracked spans agree. A missing required binding fails the check. Resolving symbols inside external packages is outside this acceptance check.

### Call stack

Setup POST → authorize → resolve branch → save configuration and run atomically. Worker → installation access → pinned Git tree → project discovery and SCIP → verified inventory ready. Protected view → grant → paged inventory.

Readiness check → page the protected Files view → compare with the pinned Git tree → load the run-bound index → compare the selected reference and definition spans and SCIP symbol → retain the findings and any coverage gaps.

### Test plan

| Test | Expected evidence |
|---|---|
| `pins repository and branch before the browser closes` | Original pin, one run, authorized public and private setup, denied control. CONF-001, CONF-002, CONF-012, CONF-015. |
| `inventories every tracked path and indexes supported projects` | Exact Git tree including an unsupported utility, interrupted inventory, and explicit coverage gaps. Files portion of CONF-016 and the revision-bound disclosure and atomic setup checks. |
| Check the first-party workspace link | At Narys `f262cd016389982f9e8426c2d16a8650f1e5fce7`, the Storybook import and JSX use of `WorkspaceProjectBar` resolve to the declaration in `@narys/app`. Compare both source spans and the full SCIP symbol. CONF-016, AC-01 setup. [Reference](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/docs/design/prototypes/canvas-storybook/src/Workspace.tsx#L4) · [Definition](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace-project-bar.tsx#L12) |
| Check first-party links in the comparison repository | At Zipline `a2ac5f2ddcf9c6110f999a3a3e9ed29418ccc480`, `saveSession` in sign-in resolves to the session helper, and `userSessions` in the helper resolves to the table declaration. Reuse the same symbol and span check. CONF-016, AC-03. [Pinned source and expected links](../../verification/managed-extraction-scip-rehearsal.md#inputs-and-observed-results) |

### Least confident decisions

Verify the isolated SCIP runner against the pinned source without invoking repository scripts. Begin with tracked Git source and compiler configuration. If either fixture cannot establish an expected first-party binding, identify the missing compiler input and keep that check open. Review rendered setup, indexing and Files states before integrating them. [Design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions)

## Verify

Apply REVIEW V0 through V3. Run scoped integration and browser checks, verify the disclosure and atomic setup properties, and retain Storybook-to-app evidence. This slice exercises configuration and inventory portions of epic AC-01 and AC-03.

## Dependencies

Existing GitHub App access and workspace grants. The isolated indexer and scoped UI baseline are readiness conditions.

## Approval

The first-party acceptance amendment is pending approval. The previous approved ticket and implementation baseline remain the review record until the amendment is approved.
