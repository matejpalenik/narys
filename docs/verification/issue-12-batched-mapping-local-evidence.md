# Issue #12 local verification of batched mapping

Source candidate `9edd724bc5d259c3aa8d9c7deca384e4c512fbfa` on `feat/managed-extraction-first-map`. Review against baseline `0ce4779a7d9c`, [design f47e2cea0385](../approvals/managed-extraction-issue-12-design-f47e2cea0385.snapshot), and [ticket cd3450be4d5d](../approvals/managed-extraction-issue-12-ticket-cd3450be4d5d.snapshot).

## Recorder and app checks

- The exact source candidate passed 186 local tests across 24 files with the opt-in SCIP cases enabled. Isolated SQLite migrated successfully. Lint, TypeScript, dependency boundaries, and formatting passed.
- The local recorder exercised configured scope, 66 projects across SQLite restarts, bounded source and output continuation, checked profile reuse, cross-project evidence, provider failure, and interrupted staging and publication. The staged graph appeared once.
- The pinned SCIP recorder exercised `47b43af34620cc2165036e130fea7a762e7ba190` and `d97c1c0e46634dc8ca5f211747c62a37edd71da2` with prewritten managed results. The source verifier accepted the four control workflows and the POST configure-permission check on the pinned main-app source. It rejected the wrong permission, role, and session. The acceptance fixture and source pin for live AC-11 remain to be confirmed through normal onboarding.
- Storybook and the local fixture app showed the provider usage block, pinned evidence inspection, and expansion with a stable viewport. All three Chromium checks passed using a Webpack production build. The standard Turbopack build could not bind a local helper port in this environment.

Run the local tests with the repository's installed SCIP executable and Node runtime. Use the existing `NARYS_TEST_ONBOARDING_CHECKOUT`, `NARYS_TEST_SCIP_NODE`, and `NARYS_TEST_SCIP_TOOL_DIRECTORY` overrides to enable the pinned macOS recorder cases.

```sh
pnpm --filter @narys/app exec vitest run
pnpm lint
pnpm typecheck
pnpm check:boundaries
pnpm format:check
pnpm --filter @narys/app exec next build --webpack
pnpm --filter @narys/app exec playwright test
```

## Failing witnesses

Each witness ran in a separate archive of the exact source candidate with disposable SQLite. The named assertion failed with the single guard changed. Restoring the candidate made the same test pass.

| Property | Single change in the archive | Detected failure |
| --- | --- | --- |
| PROP-001 | In `ExtractionVerifier.spans`, remove the allowed-path rejection while retaining duplicate evidence ID rejection. | The pinned binding test accepted a fragment containing an evidence path outside its scope. The expected fragment rejection failed. |
| PROP-002 | In `RepositoryExtraction`, omit the checked extraction's continuation work from its saved outcome. | The tool-budget recorder could no longer find the pending work after the first child receipt. |
| PROP-003 | In `SqliteExtractionStore.workspaceBinding`, remove the requirement for an empty current map pointer. | The pinned inventory test observed initial extraction replacing an existing pointer. |

These are targeted results. Full property synchronization is open because the durable project and source-region ledger and bounded canonical graph composition are still incomplete. The current implementation keeps project scheduling state in a run-level array and assembles the canonical graph before staging projection pages. The complete recorder comparison against the previous design remains open. Live OpenAI onboarding and the owner-run GitHub App revocation check remain deferred.
