# Issue #12 repository architecture map verification

The checked source commit is `d419930986524b2a891335206dbd7d2f6492a457`, with tree
`affac2e53386211541e83a631549d413d99b445c`. The prior property manifests were synchronized at
`060f58cad2902367237f4792fdf920b0115df94d`. This update binds the existing guarantees to the new
onboarding paths under baseline `0ce4779a7d9c`, specification `df5783e5c175`, design `089176ac1bbc`,
and ticket `0247ecce5969`. [Approval record](../approvals/managed-extraction-issue-12-repository-architecture-map.md)

## Correspondence

| Property | Changed path and local evidence |
| --- | --- |
| [PROP-001](PROP-001-revision-bound-disclosure.yaml) | The SQLite read adapter rechecks the local grant inside the read snapshot. Coverage members join the accepted run's inventory. Components and observations read through the published generation, with run, commit, scope and claim checks. Staging and verification bind assignments to pinned source. Tests exercise authorized coverage, wrong-pin and anonymous reads, a foreign cursor, and distinct invocation excerpts. |
| [PROP-002](PROP-002-atomic-publication.yaml) | `saveInvestigation` commits the receipt, coverage dispositions and cursor together. A timed-out investigation records its gap. The recorder resumes a saved upload and an accepted turn, and schedules a cross-batch binding once. `stageProjection` commits pages and claims with their offset and seal. Promotion requires a sealed stage and terminal outcomes. Faults at the receipt insert, stage seal, and exposure update cause rollback. The 66-project recovery retains the 64-active limit. |
| [PROP-003](PROP-003-contiguous-map-advancement.yaml) | Both stage and promotion require the current lease, workspace version, accepted revision, and empty revision pointer. An unfinished legacy checkpoint retains its saved turn, without publishing. The initial writer cannot replace an existing map. The merge model retains three revisions, two intervals, and 19,607 histories of up to five events. |

The pinned recorder used `47b43af34620cc2165036e130fea7a762e7ba190` as the analyzed source. After
SQLite reopened with a sealed stage, it published one graph with Browser, Web server, Worker,
SQLite and GitHub components. The checker matched both sides of the Browser → API → SQLite → Worker
handoffs and the worker's GitHub integration to `git show` at that pin. The recorder supplied
candidate artifacts through the same admission path. [Pinned recorder harness](../../apps/narys/tests/integration/pinned-onboarding-handoffs.test.ts)

A separate local storage probe exercised 132 staged rows at offsets 64, 128 and 132 with a
database reopen between batches. Each unsealed promotion attempt was rejected. The authorized
summary stayed pending and the page read was denied until promotion. After promotion and replay,
one generation served 130 elements in two pages of 100 and 30. A cursor for the wrong scope was
rejected.

## Reproduce the checks

Run the command in the [project verification skill](../../.agents/skills/verify-workspace-properties/SKILL.md).
The old five-file command passed 51 tests with one SCIP case skipped. The updated command uses
nine files. On macOS, with Node `26.10.0`, pnpm `10.32.1`, and Vitest `5.1.2`, all 70 tests passed
with the opt-in cases enabled. Set `NARYS_TEST_ONBOARDING_CHECKOUT` to a local checkout at
`47b43af34620cc2165036e130fea7a762e7ba190`, `NARYS_TEST_SCIP_NODE` to Node `22.19.0`, and
`NARYS_TEST_SCIP_TOOL_DIRECTORY` to the isolated SCIP toolchain with `@sourcegraph/scip-typescript`
`0.4.0` and TypeScript `5.9.3`. `pnpm test:browser` passed all three Chromium cases against a local
build. These checks use temporary databases and simulated service boundaries.

### Failing witnesses

Create a disposable copy of the exact source for each row and make only the given change.
Run `pnpm --filter @narys/app exec vitest run <test file> -t '<filter>'` from the copy. Both test
files are under `tests/integration/`. Each witness exited with code 1 at the assertion shown.

| Property | Disposable mutation | Test file and filter | Observed failure |
| --- | --- | --- | --- |
| PROP-001 | In `readRepositoryAnalysis`, apply the pin check to `files` only, omitting `coverage-paths`. | `repository-inventory.test.ts`, `pins repository and branch` | The wrong-commit request returned private coverage member paths. The test expected denial. |
| PROP-002 | In `stageProjection`, execute the transaction callback directly on `this.db`. | `managed-extraction-protocol.test.ts`, `upload and promotion` | Two graph pages survived the injected seal failure. The test expected zero. |
| PROP-002 | In `publish`, execute the transaction callback directly on `this.db`. | `managed-extraction-protocol.test.ts`, `upload and promotion` | One publication survived the injected exposure failure. The test expected zero. |
| PROP-003 | In `workspaceBinding`, remove `isNull(architectureWorkspace.currentRevision)`. | `repository-inventory.test.ts`, `pins repository and branch` | Initial publication succeeded with an existing map pointer. The test expected rejection. |

The continuity model separately exhibits the older-gap witness. After an earlier failure, an
independent later comparison can publish. Removing the continuity guard advances the displayed map
past the gap. The guarded model keeps the earlier map visible until coverage is established.

## Source binding and remaining gates

For each manifest, hash the unmodified output of `git ls-tree -r <last_synchronized> --` followed
by its `coverage.dependencies` as literal paths. The lists include source, migrations, tests,
tool and runtime configuration, and governing specifications. The disclosure and atomicity lists
also include the extraction schema and ontology inputs. The project skill and this record are
reproduction guidance and results. The executable command is recorded in each manifest. The
evidence commit changes only this guidance, manifests and record, leaving the covered inputs equal
to the source commit.

The SQLite and browser results cover the recorded fixtures and interruption points. Live hosted
onboarding, GitHub App revocation and CI for the final candidate remain separate acceptance checks.

## Handoff, coverage and recovery repair

One additional supervised local repair started from `08c9f9de9c18856912d2a7d165ff523d562cf3ee`
under baseline `0ce4779a7d9c`, design `089176ac1bbc`, and ticket `0247ecce5969`. This consumed the
one additional authorized attempt. The repaired source is `93b870174e2b5b8aa7b5300f2255a33a33175f3d`,
tree `7b6ff80ca6229fd89a05d915f21d94dcfa55fd16`. The original synchronization above records a
previous source revision. The three manifests now bind the exact repaired source.

| Acceptance | Reproduced defect and repaired observation |
| --- | --- |
| CONF-024 | A mixed fragment assigned an explicitly unexamined file and an examined file to the same unresolved group. The repaired receipt retains the omitted path, phase, status and stated tool-call limit. The checked findings remain in the published map. Chromium opened that reason and the exact affected path at the accepted revision. |
| CONF-025 | An expired investigation retried an unavailable source indefinitely before saving the attempt. With the source boundary still unavailable across 25 ticks, the repaired worker records one deadline receipt and one partial publication. The 66-project recovery and healthy deadline and follow-up controls still pass. |
| CONF-025 | The separate-project fixture previously had no verified relationship. Each request still stages only its own project. With both checked endpoints and the exact compiler link, composition produces one call at the accepted revision. Omitting the destination record or changing its attempt pin prevents the join. Replaying a destination record leaves one edge. The checker selected the compiler-resolved declaration over the same-name declaration in the destination project. This check covers a direct TypeScript import. |
| CONF-026, local | The isolated recorder on `47b43af34620cc2165036e130fea7a762e7ba190` retains the pinned Browser, API, SQLite, Worker and GitHub handoffs. The negative controls reject a shadowed encoder, an empty route segment, split native database files, an impossible due comparison, an empty lease expiry, and an inactive or wrong-host Git credential setting. |

The final regression files failed in six expected cases against the base checkout. The repaired
source passed all 160 unit and integration cases with SCIP enabled, including the pinned Narys
recorder. The nine-file manifest command passed 75 tests. The production build and all three
Chromium cases passed. Storybook type checking, build, and desktop and mobile interactions passed.
The paired App and Storybook coverage views display the same recorded limit. The App also opens
the affected path through its pinned coverage reader. Lint, type, formatting, and dependency
boundary checks passed. The toolchain and fixture pin are listed above.

### Failing witnesses on the repaired source

The four original mutations in [Failing witnesses](#failing-witnesses) each failed at the expected
assertion on `93b870174e2b5b8aa7b5300f2255a33a33175f3d`. The following additional mutations each
exited with code 1. Apply them separately to disposable copies and use the exact test filter.

| Property | Mutation | `managed-extraction-protocol.test.ts` filter and result |
| --- | --- | --- |
| PROP-001 | In `ExtractionAdmission.compose`, replace the cross-project join result with `null`. | `joins checked call evidence` requires the joined edge and both pinned excerpts. |
| PROP-002 | In `advanceAttempt`, rethrow the failed preparation after the deadline. | `expired unavailable source` detects the missing terminal receipt. |
| PROP-002 | In `saveInvestigation`, treat the checked `pathCoverage` field as `undefined`. | `mixed examined and unexamined coverage` detects an examined path assigned to the unresolved group. |

The original guarantees and merge continuity bounds remain in force. After removing the mutation
copies, the property command passed against the committed source. The manifest digests exclude
this evidence record. Live managed onboarding, live revocation, and CI on the eventual PR head
remain separate acceptance checks.

## Supervised binding and investigation repair

The approved local attempt started at `4f775b2151b693c53a67b2ebdb893acc25ddb760` under baseline
`0ce4779a7d9c`, repair design `f6933cff3fca`, and ticket `ded511c2dace`. It used isolated
SQLite databases and consumed the one authorized attempt. The repaired implementation is
`e6860333f169a639ddc626f1e860ca052333dfec`. The checked source is
`4bafced815616f1dfde6c40de46f3aeeeb39e6dc`, tree `2d167bfabd0d2f0bafdf49fcf71f342adc8e7ea1`.
[Approval and budget](../approvals/managed-extraction-issue-12-repository-architecture-map.md#repair-ticket-approval-and-supervised-authorization)

| Acceptance | Local observation |
| --- | --- |
| AC-09, CONF-024 | Coverage preserves each affected path, phase and reason. A limitation without a span remains visible on its source group. A checked follow-up clears its own binding while preserving a sibling gap and the historical receipt. Chromium opens the affected path at the accepted revision. |
| AC-10, CONF-025 | Recorder cases cover a persistent read failure, 25 consecutive worker tick timeouts, an expired prepared attempt, SQLite restart, and progress on healthy paths. A blocked follow-up context read records its seed and blocked path without advancing the primary cursor. An injected coverage failure rolls back the expiry receipt, and replay after reopening SQLite ignores the old writer. Both legacy checkpoint shapes enter the approved hold with their prior receipts and saved turn. |
| AC-10, CONF-025 | A cross-project call uses checked context from both assignments. A rebound receiver stays unresolved. Overlapping compiler contexts preserve distinct targets and valid visible endpoints. An injected error during gap reconciliation rolls back the update. Staging and promotion preserve the prior state on failure, and replay leaves one publication. The 66-project recovery retains the 64-active limit. |
| AC-11, CONF-026, local | The isolated recorder on `47b43af34620cc2165036e130fea7a762e7ba190` publishes Browser, Web server, SQLite, Worker and GitHub. It checks both pinned excerpts for each handoff. The prior source admitted dot-segment and empty-helper browser claims that the repaired verifier rejects. A separate disposable recorder pin, `5e625c4866b62d2aa8377275b1ef30b46be40d54`, combines an inverted SQLite guard and a substituted GitHub token. The corresponding two handoffs are withheld, and the supported Browser → API and API → SQLite edges remain. Separate source checks exercise the guard and token individually. |

All 173 unit and integration cases passed at the checked source, including the 88 cases in the
registered property command and the opt-in pinned recorder. For the commit-bound run, use
`pnpm --filter @narys/app exec vitest run --no-file-parallelism` with the checkout and toolchain
variables in [Reproduce the checks](#reproduce-the-checks). The host must allow the isolated SCIP
child to start its network-denying sandbox. The production build and all three
Chromium cases passed on the implementation commit. The later source commits extend only a
recorder test. Storybook type checking, its static build, and the desktop and mobile coverage
interaction passed. The app and story use the same coverage component and present the extraction
and evidence verification phases with readable reasons. The app also exercises pinned path and
inspector reads, keyboard focus and the expansion viewport. Lint, typecheck, formatting and
dependency boundaries passed.

### Failing witnesses on the supervised repair

Each mutation ran separately from the checked source in a disposable copy and exited with code 1
at the listed assertion. The test filters below follow the command in
[Failing witnesses](#failing-witnesses).

| Property | Disposable mutation | Test filter and observed failure |
| --- | --- | --- |
| PROP-001 | In `readRepositoryAnalysis`, omit `coverage-paths` from the revision check. | `repository-inventory.test.ts`, `pins repository and branch` returned private member paths for a wrong pin. |
| PROP-001 | In `ExtractionAdmission.compose`, replace the cross-project join with `null`. | `managed-extraction-protocol.test.ts`, `joins checked call evidence` found the verified edge missing. |
| PROP-001 | In `cross-project-calls.ts`, limit `checkedContext` to the two endpoint files and caller links. | `managed-extraction-protocol.test.ts`, `rebound context` admitted an invalid call. |
| PROP-002 | In `advanceAttempt`, rethrow the failed preparation before loading its expired checkpoint. | `managed-extraction-protocol.test.ts`, `expired unavailable source` found the terminal receipt missing. |
| PROP-002 | In the expiry cursor update, advance to the end of the source window instead of the blocked read's next offset. | `managed-extraction-protocol.test.ts`, `expired blocked source read` found the project failed with healthy work still pending. |
| PROP-002 | In `saveInvestigation`, run the writes without their transaction. | `managed-extraction-protocol.test.ts`, `expired blocked follow-up context read` found an extra receipt after an injected coverage failure. |
| PROP-002 | In `saveInvestigation`, discard the checked per-path coverage. | `managed-extraction-protocol.test.ts`, `mixed examined and unexamined coverage` found an examined path assigned to the unresolved group. |
| PROP-002 | In `saveInvestigation`, invert the scope match when closing a verified binding gap. | `managed-extraction-protocol.test.ts`, `follow-up clears only its checked binding` found two active groups where one was expected. |
| PROP-002 | In `reconcileComposedCoverage`, run the writes without their transaction. | `managed-extraction-protocol.test.ts`, `joins checked call evidence` lost a coverage group after the injected write error. |
| PROP-002 | In `stageProjection`, run the writes without their transaction. | `managed-extraction-protocol.test.ts`, `upload and promotion` found two pages left after a failed seal. |
| PROP-002 | In `publish`, run the writes without their transaction. | `managed-extraction-protocol.test.ts`, `upload and promotion` found a surviving generation after failed exposure. |
| PROP-003 | In `workspaceBinding`, remove `isNull(architectureWorkspace.currentRevision)`. | `repository-inventory.test.ts`, `pins repository and branch` allowed a late first-map writer to replace an existing pointer. |

The manifests bind the checked source and retain the approved guarantees and continuity bounds.
The local checks use a recorder at the managed service boundary. Independent review, exact-head CI,
hosted onboarding and the owner's manual GitHub App revocation check remain outstanding.
