# Issue #11 Files, setup and inventory verification

**Result.** The updated local checks passed on December 2, 2026. Each of four independent failure cases failed at its intended assertion in a disposable copy. The clean copy passed before and after the failures. The maintained scope implements the already approved #11 guarantees. [Implementation baseline](../approvals/managed-extraction-issue-11-baseline.md) · [First-party acceptance approval](../approvals/managed-extraction-issue-11-first-party-acceptance.md) · [Reviewed repair](managed-extraction-issue-11-review-044c9d8f.md)

| Property | Outcome | Observed correspondence |
| --- | --- | --- |
| [PROP-001](PROP-001-revision-bound-disclosure.md) — pinned Files disclosure | Updated locally | The real `WorkspaceQueries.read` and `SqliteWorkspaceReadAdapter.read` served the accepted commit after the branch advanced. Wrong commit, mismatched repository, absent session, denied or unavailable repository verification, and revoked local role were denied. The harness removed the role after query authorization but before the SQLite snapshot. |
| [PROP-002](PROP-002-atomic-publication.md) — atomic setup and inventory | Updated locally | A trigger aborted the initial run insert. SQLite retained no workspace, grant or run. Retry created one of each at the accepted commit. A second trigger aborted the inventory's second insert batch. SQLite retained zero entries, an unset digest and the inventory phase. The Files response was unready and contained no file page. Retry at the original commit made Files ready and returned the long directory over three pages. |

## Failing cases

Each row changes one boundary in a disposable copy of the tested app. Replay the focused test from the project root of that copy. Restore the original code between cases and rerun it after the last case.

```sh
pnpm --filter @narys/app exec vitest run tests/integration/repository-inventory.test.ts \
  -t 'pins repository and branch'
```

| Change in the disposable copy | Observed failure |
| --- | --- |
| Remove the requested-commit guard in `SqliteWorkspaceReadAdapter.readRepositoryAnalysis`. [Guard](../../apps/narys/src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite.ts#L133) | A later, unaccepted commit request returned the workspace and the accepted inventory. The assertion expected denial. |
| Remove the current-role rejection in `SqliteWorkspaceReadAdapter.read`. [Guard](../../apps/narys/src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite.ts#L117) | A caller whose grant disappeared after authorization received Files. The assertion expected denial. |
| In `SqliteWorkspacePublicationWriter.saveConfiguration`, call the transaction body directly with `this.db`. [Setup transaction](../../apps/narys/src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite.ts#L26) | The aborted run insert left one workspace and its maintainer grant, with no run. The rollback assertion expected all three tables to remain empty. |
| In `SqliteRepositoryAnalysisStore.saveInventory`, call the transaction body directly with `this.db`. [Inventory transaction](../../apps/narys/src/feature/architecture/infrastructure/stores/repository-analysis-store-sqlite.ts#L99) | The abort left 250 entries, a sealed inventory digest and the `index` phase. The rollback assertion expected zero entries, an unset digest and the `inventory` phase. |

## Tested inputs and limits

- HEAD was `0c184a7ccc6541c1b6f013da1fc75bff865256e4`. The reviewed working-tree input digest was `044c9d8f457a9b9737e2b254ca67e60e95ca3b91424e7b2f65bfabc7fd8636a6` before verification changes. Only the integration test changed within that app and Storybook digest's scope. After the test update its digest was `7767f34ebaa464b6af9f0653ae31581981418f2961c0cfd0a8ea806fdab46efc`. Reproduce the app and Storybook input listing with the [review manifest command](managed-extraction-issue-11-review-044c9d8f.md#handoff).
- The current `coverage.dependencies` in each updated YAML manifest resolved to the same 179 paths. The working-tree digest was `2ca72bc638dfcd154cf95245d26a19ebaa840ac901b1ba7d696d4f53b4c9d1cd` for each. To reproduce it, pass each manifest's dependency paths to `git ls-files -z --cached --others --exclude-standard --`, deduplicate and sort the returned paths by bytes, then SHA-256 hash the concatenated `shasum -a 256` lines for those files in that order. Both manifests passed validation against the repository's version 1 schema.
- Vitest 5.1.2 with Node 26.10.0 and migrated temporary SQLite databases. The [workspace property command](../../.agents/skills/verify-workspace-properties/SKILL.md) passed 35 cases before and after the update. The separate opt-in SCIP case was skipped in these runs. The full integration suite passed 81 cases with the same opt-in skip. Types, lint, formatting and dependency boundaries passed.
- These are bounded observations of the project code. The harness uses one synthetic private repository, two commit IDs, and a 275-entry inventory. The GitHub access responses, Git inventory source and indexer are fixtures for the property tests. The earlier real pinned-repository replay and Chromium results are recorded in the repair review. Live private GitHub setup and CI on the exact candidate remain open.

The manifests retain their last synchronized committed revision and digest. They record the expanded local checks with status `blocked` until the same covered inputs can be tied to a committed, reviewed candidate. The existing map-continuity suite passed with the workspace property command. This work does not resynchronize its separate property record.
