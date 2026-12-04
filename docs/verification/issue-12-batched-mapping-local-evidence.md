# Issue #12 local verification of batched mapping

Source candidate `9edd724bc5d259c3aa8d9c7deca384e4c512fbfa` on `feat/managed-extraction-first-map`. Review against baseline `0ce4779a7d9c`, [design f47e2cea0385](../approvals/managed-extraction-issue-12-design-f47e2cea0385.snapshot), and [ticket cd3450be4d5d](../approvals/managed-extraction-issue-12-ticket-cd3450be4d5d.snapshot).

## December 3 recorder and app checks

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

## December 4 ledger and composition repair

Source candidate `a5dccbd9cb6959f76cfc0ff823fa674f5a3b41ad`, based on review head `652ce9ef711f6e64aa93ae8518e9ad903d58d185`. The December 3 evidence above describes the earlier candidate. [Repair authorization](../approvals/managed-extraction-issue-12-repository-architecture-map.md#supervised-ledger-and-composition-repair)

- The 66-project recorder exercised the indexed discovery ledger, with at most 64 active projects. It interrupted discovery, staging, turn submission, and graph staging. The worker recovered all 66 outcomes and read each checked fragment once. An interrupted page left both the graph pages and cursor unchanged. The worker refused promotion with a pending region or an existing workspace pointer. Restart sealed and published one graph with 69 indexed claims.
- The coverage regressions preserved the unresolved first range after the tail was checked, retained the correct file, phase and reason in mixed coverage, and preserved the original byte cursor after an expired follow-up. The later-slice recorder composed a checked cross-project call through SQLite with its original pinned line and group endpoints. The verifier did not use a whole-file read for that declaration.
- All 190 tests across 25 files passed on the exact source candidate with pinned SCIP enabled. All three Chromium checks passed against the archived Webpack build, including pinned Files, coverage, expansion and the inspector. Lint, TypeScript, dependency boundaries and formatting passed. Hosted onboarding and the owner-run revocation check remain deferred.

### Recorder comparison

The comparison uses identical eligible file bytes and the same recorder outcome controls against `0c4ec008b730`. Staging bytes count prepared inputs for accepted recorder turns, including trusted inputs.

| Case | Sessions and turns | Prepared staging bytes | Result |
| --- | --- | --- | --- |
| Upload and promotion | 4 → 3 | 2,799,943 → 1,818,621 | Same five findings and one publication |
| Checked binding and follow-up | 6 → 4 | 4,824,424 → 2,638,621 | Same eight findings and one publication |

Both versions needed one follow-up in the binding case. These two workloads provide comparable turn and input counts. Hosted uploads, token usage, latency and large-repository performance remain unmeasured.

### Repair witnesses

Each change ran in a separate archive of the source candidate. The named assertion failed with the changed guard and passed after restoration.

| Property | Single change | Detected outcome |
| --- | --- | --- |
| PROP-001 | Remove the evidence path check in `ExtractionVerifier.spans`. | A fragment with an out-of-scope evidence path passes the envelope check. |
| PROP-001 | Compare later-slice coordinates from byte zero. | The pinned cross-project declaration is no longer admitted. |
| PROP-002 | Omit scheduled continuation work from the saved outcome. | The worker loses the required follow-up after the tool budget expires. |
| PROP-002 | Ignore a pending source region when promoting a seal. | The first map becomes visible before the region has an outcome. |
| PROP-003 | Remove the unpublished workspace pointer fence. | Stale initial composition replaces the newer workspace pointer. |

Run the local suite with the three SCIP overrides above and `pnpm --filter @narys/app exec vitest run --maxWorkers=1`. The manifests describe the verified bounds. The recorder coverage does not establish live CONF-026 acceptance.
