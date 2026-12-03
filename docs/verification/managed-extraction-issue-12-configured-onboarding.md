# Issue #12 configured onboarding evidence

The local candidate implements approved ticket `c355c0addb88` against reference candidate `537e1a13a829e66d18f712d7507da9bef9f4b99c`, baseline `0ce4779a7d9c`, and specification amendment `f0c99c884594`. The original live acceptance checks remain open for independent review. [Approval record](../approvals/managed-extraction-issue-12-configured-onboarding.md) · [Acceptance criteria](../epics/managed-extraction-tickets/02-publish-initial-map.md#acceptance-criteria)

## Local results

| Check | Observed result |
|---|---|
| Preflight | Exact ticket, specification, design, policy and standards digests matched. The disposable SQLite database migrated with zero pending runs. The previous rehearsal database had zero unfinished managed runs. |
| AC-04 and AC-05 | The real pinned SCIP toolchain resolved the shared first-party dependency and read its compiler configuration. The two apps queued once. The outside standalone project stayed outside local staging. The submitted source lists were restricted to the assigned project roots, with no external compiler context. The ignored website and ignored dependency were absent from staging in the comparison case. The legacy configured version 2 plan reported that a scoped index was required. |
| AC-06 | The policy matrix checked both whole-repository defaults and invalid or empty configured selections. Mixed selections retained folder-specific reasons. Before the change the five configured-policy test cases reported coverage for the unrelated default project instead. |
| AC-07 | The SQLite worker drained 66 distinct scopes and 132 selection and extraction turns through a local service recorder. With 64 scopes running, two remained queued. The test aborted the plan write, reopened SQLite between checkpoints, and recovered the accepted interrupted turn using the same key. One generation published after all terminal outcomes. |
| Automated checks | 44 unit tests, 96 integration tests with both opt-in SCIP cases enabled, and 3 Chromium cases passed. Type checking, lint, dependency boundaries, formatting, and the Webpack production build passed. |
| Storybook and app | The managed first-map story and Narys browser fixture showed the TOML filename, invalid-configuration badge, and pinned Files availability at 390 px. Escape returned focus to the disclosure trigger. Screenshots used different repository and file fixtures. The Storybook heading rendered larger than the app heading. The disclosure fit both viewports. |

The compiler cases ran from macOS with Node.js 22.19.0, SCIP TypeScript 0.4.0, and TypeScript 5.9.3. The application checks ran with Node.js 26.10.0 and pnpm 10.32.1. Run the integration tests directly with `pnpm --filter @narys/app exec vitest run tests/integration` and `NARYS_TEST_SCIP_NODE` and `NARYS_TEST_SCIP_TOOL_DIRECTORY` set to the pinned toolchain. The root Turbo command filters those environment variables, which leaves both opt-in tests skipped. Run the local Chromium suite with `pnpm --filter @narys/app test:browser` after `pnpm --filter @narys/app exec next build --webpack`.

## Failing witnesses

Each variant ran in a disposable copy with a temporary database. The test failed on the named guard and the original source was restored. The unchanged integration run passed afterward.

| Property | Single change in the disposable copy | Detected failure |
|---|---|---|
| PROP-001 | In `ExtractionBundle.assigned`, omit the comparison between the manifest's run and the attempt's run. | A validly shaped manifest for a different source commit passed staging. The test expected rejection and received a resolved promise. |
| PROP-002 | In `initialMapStatus`, omit the queued and running scope check while retaining the Files check. | SQLite accepted a first-map write with a still-running scope. The pinned Files and publication harness expected the write to fail. The unmodified 66-project test separately aborts the plan write and sees no persisted scope list or submissions. |
| PROP-003 | In `SqliteExtractionStore.publish`, omit the empty current-revision predicate from the workspace binding. | A first-map lease overwrote an already populated workspace pointer. The pinned Files and publication harness rejected that outcome. The merge continuity model retains its original bounds. |

The recorder and browser fixtures exercised local behaviour. Live hosted onboarding, service replay, and GitHub App access revocation remain separate acceptance checks on the independent-review candidate.
