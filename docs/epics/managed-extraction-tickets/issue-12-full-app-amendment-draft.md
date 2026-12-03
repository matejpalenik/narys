# Publish the first verified map with coverage gaps

**Local full-app ticket amendment for approval.** Update existing [issue #12](https://github.com/matejpalenik/narys/issues/12) for [draft PR #16](https://github.com/matejpalenik/narys/pull/16) from candidate `d97c1c0e46634dc8ca5f211747c62a37edd71da2`. Apply baseline `0ce4779a7d9c`, approved CONF-026 amendment `fc4a25a30617`, and approved program design `93586e0dd485`. Use `ded511c2dace` as the prior ticket and `f6933cff3fca` as the prior repair design. [Baseline](../../approvals/managed-extraction-issue-12-baseline.md) · [Approved CONF-026 snapshot](../../approvals/managed-extraction-issue-12-conf-026-fc4a25a30617.snapshot) · [Approved full-app design snapshot](../../approvals/managed-extraction-issue-12-design-93586e0dd485.snapshot) · [Prior approved ticket](../../approvals/managed-extraction-issue-12-ticket-ded511c2dace.snapshot)

The readiness record below retains the original #11 evidence. The [original ticket snapshot](../../approvals/managed-extraction-tickets-aa4c3d91a0a7/02-publish-initial-map.md.snapshot) records the earlier wording.

## What to build

Use the managed Codex runtime to select approved ontologies and investigate the pinned repository. Admit independently checked findings to Components. Publish the initial map with explicit coverage gaps once planned scopes have outcomes. Keep source evidence available by publication and revision. If the run admits zero findings, show why the architecture map is unavailable.

Parent [managed extraction epic](../managed-repository-extraction-cutover.md). Baseline [approved design and planning inputs](../../approvals/managed-extraction-program-design.md), REQ-004, UX-011, SPEC-016, SPEC-020, SPEC-021, SPEC-025 through SPEC-028, ADR-0022 and ADR-0023. Manual recovery belongs to ticket 3.

For configured onboarding, read the root `narys.toml` and `.narysignore` from the accepted commit. Use their scope for local compiler staging and hosted assignment. Keep the complete pinned tree in Files and disclose policy outcomes in the existing coverage and unavailable states. Queue each eligible project once and resume it under the approved limit of 64 running scopes. This also applies to same-revision automatic recovery. Manual retry remains in #13. Merge processing and production cutover remain in #14. [SPEC-031–035 and CONF-021–023](../../../SPEC.md#7-configured-onboarding-scope-amendment)

Within each eligible project, plan bounded, resumable investigations against the pinned source and approved ontology registry. Compose the admitted findings into one revision-pinned graph. In **Components**, show expandable source-supported components with pinned evidence and coverage that explains each gap by phase and affected paths. [SPEC-036–040 and CONF-024–026](../../../SPEC.md#8-repository-architecture-map-amendment)

For this repair, prove each handoff with checked pinned source and keep unproved bindings visible in coverage. After a deadline, record the affected work and continue healthy investigations. Clear only a gap resolved by checked evidence. Make each composed edge open its verified detail and source from the existing canvas. Reuse the approved source boundaries, ontology registry, and UI. [Repair design](../managed-extraction-issue-12-repair-design-draft.md#call-stack)

Apply the approved full-app design to the first-map flow. Use paged local SCIP discovery to plan eligible paths, entry points and bindings. Resume unfinished seeds after bundle or turn limits. Reuse scoped source authorization, independent admission, the existing projection and the partial-publication policy. [Full-app design](../managed-extraction-issue-12-full-app-program-design-draft.md#call-stack)

## Acceptance criteria

- [ ] With an authorized pinned TypeScript repository, run selection and extraction through managed Codex. The resulting map shows a verified cross-file relationship with decisive source at the accepted commit. Retain the checked registry, root turn, and admitted evidence.
- [ ] Fail one scope while another verifies. After the initial pass has outcomes for all scopes, show verified findings and the explicit gap. Repeat with zero admitted claims and observe the unavailable state. Invalid evidence and unresolved targets cannot establish a supported edge or removal.
- [ ] Interrupt after session creation and input submission. Recover the selected session and matching root turn. Replay a result and submit one with the wrong turn or commit. Observe one admitted outcome and no source disclosure after installation access is revoked.
- [ ] **AC-04 · CONF-021.** Onboard the fixture with `projects = ["apps/"]` and advance the branch policies after setup. Initial processing and same-pin recovery use the accepted policies. Both apps queue once, including with overlapping folders. Compare local staged paths, hosted payloads, and the complete pinned Files tree. The unrelated standalone project stays outside staging and hosted work. Shared inputs resolve the first-party link at the pin and stay local.
- [ ] **AC-05 · CONF-022.** Explicitly list the ignored app and verify its exclusion reason, continued presence in Files, and absence from local staging and hosted work. Repeat with a required shared dependency excluded. Its bytes and locators stay out of hosted payloads, its bytes stay out of local staging, and its binding stays unresolved. The eligible app still queues.
- [ ] **AC-06 · CONF-023.** Exercise omitted `projects`, invalid policy, mixed eligible and missing or unsupported folders, and an empty effective selection. Check the planned work and readable coverage against the approved case matrix. Invalid policy and empty selection yield zero hosted jobs and an unavailable map. Compare Files with the accepted tree and verify that coverage updates preserve the selected view and keyboard focus.
- [ ] **AC-07 · 66-project recovery.** Run the sealed manifest fixture through the real SQLite worker with a local service recorder. With 64 running, two stay queued. Restart after the plan write, after a staging checkpoint, and after the recorder accepts a root turn before the worker saves its ID. Release capacity and verify 66 distinct scope IDs, one resumed root turn for the interrupted attempt, one terminal outcome per scope, and one publication after the last outcome. Check zero premature publications and at most 64 running at each checkpoint.
- [ ] **AC-08 · PROP-001 through PROP-003.** Run the affected property checks and retain exact-candidate results and failing witnesses for unauthorized or wrong-pin assignment, interrupted or premature publication, and attempted replacement of an existing map pointer by a stale initial worker. Preserve the merge model and existing live access revocation check. [Approved property correspondence](../managed-extraction-issue-12-configured-onboarding-draft.md#test-plan)
- [ ] **AC-09 · CONF-024.** Compare coverage with pinned Files, compiler membership and submitted source. Identify affected paths, phase and reason for tooling outside indexing, an ignored path, pending or unexamined extraction work and examined unresolved evidence. Check complete pinned Files and reject wrong-pin and unauthorized coverage reads.
- [ ] **AC-10 · CONF-025.** Onboard the two-workflow TypeScript Fastify fixture through the real worker and SQLite with the approved service recorder. Force multiple bounded investigations in one project. Verify submitted path and blob identities, resumability after staged uploads and accepted submission, outcome coverage, wrong turn and revision rejection, and one graph effect on replay. Keep the first map pending until the final investigation has an outcome. Verify one composed publication, one node for the shared identity, distinct relationship occurrences, and pinned evidence. Exercise partial and unavailable outcomes and rerun the 66-project recovery case.
- [ ] **AC-11 · CONF-026.** Run unattended managed onboarding through GitHub for the explicitly configured Narys main-app pin defined in [CONF-026](../../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app). Verify all four required workflows in the published expandable graph, the decisive pinned excerpts, complete eligible-source accounting, complete pinned Files, and Storybook exclusion. Record the live evidence and UX-011 comparison required by CONF-026. Keep a permitted partial publication visible with its gaps. Leave AC-11 open when a required workflow, coverage check, or live evidence is missing.

  The published map must show the setup request through API, SQLite and worker claim. It must show GitHub sign-in through the SQLite-backed session to the authorized workspace view, GitHub App access through the pinned read to the inventory, and the managed extraction result through verification to sealed publication. Verify both decisive pinned excerpts and their binding for each required handoff. [Source and workflow checklist](../../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app)

## Program design

Apply the original design below with the approved `941c66d346c9` amendment. Use its [file plan](../managed-extraction-issue-12-configured-onboarding-draft.md#files), [types and signatures](../managed-extraction-issue-12-configured-onboarding-draft.md#types-and-signatures), [call stack](../managed-extraction-issue-12-configured-onboarding-draft.md#call-stack), [test assertions](../managed-extraction-issue-12-configured-onboarding-draft.md#test-plan), and [compatibility checks](../managed-extraction-issue-12-configured-onboarding-draft.md#least-confident-decisions) for AC-04 through AC-08. [Exact approved design snapshot](../../approvals/managed-extraction-issue-12-design-941c66d346c9.snapshot)

For AC-09 through AC-11 use the repository map amendment `089176ac1bbc`: [file plan](../managed-extraction-issue-12-repository-architecture-map-draft.md#files), [types and signatures](../managed-extraction-issue-12-repository-architecture-map-draft.md#types-and-signatures), [call stack](../managed-extraction-issue-12-repository-architecture-map-draft.md#call-stack), [test plan](../managed-extraction-issue-12-repository-architecture-map-draft.md#test-plan), and [least confident decisions](../managed-extraction-issue-12-repository-architecture-map-draft.md#least-confident-decisions). Keep one active investigation per project, up to 64 active projects per run, and the 15-minute deadline per investigation. Preserve scoped authorization and verify each binding before admitting it. Expose one sealed, evidence-backed graph through the authorized workspace reads. [Exact approved design snapshot](../../approvals/managed-extraction-issue-12-design-089176ac1bbc.snapshot)

Apply approved repair design `f6933cff3fca` to the affected verification, preparation, coverage, and composition paths. The repair design supplies the [file plan](../managed-extraction-issue-12-repair-design-draft.md#files), [local signatures](../managed-extraction-issue-12-repair-design-draft.md#types-and-signatures), [call stack](../managed-extraction-issue-12-repair-design-draft.md#call-stack), [test assertions](../managed-extraction-issue-12-repair-design-draft.md#test-plan), and [decision limits](../managed-extraction-issue-12-repair-design-draft.md#least-confident-decisions). [Exact approved repair snapshot](../../approvals/managed-extraction-issue-12-design-f6933cff3fca.snapshot)

Apply the approved full-app delta `93586e0dd485` to AC-08 through AC-11. Use its [file plan](../managed-extraction-issue-12-full-app-program-design-draft.md#files), [types and signatures](../managed-extraction-issue-12-full-app-program-design-draft.md#types-and-signatures), [call stack](../managed-extraction-issue-12-full-app-program-design-draft.md#call-stack), [test assertions](../managed-extraction-issue-12-full-app-program-design-draft.md#test-plan), and [proof and preflight limits](../managed-extraction-issue-12-full-app-program-design-draft.md#least-confident-decisions). Keep the approved source boundary and whole-file turn budgets, including 72 paths and 400,000 source bytes per hosted request.

### Files

| Path | Change |
|---|---|
| `apps/narys/src/feature/architecture/application/{repository-analysis,extraction-ports,extraction-admission}.ts` | Schedule bounded work and validate artifact identity and source correspondence. |
| [Worker, persistence, runtime, and UI files](../managed-repository-extraction-program-design.md#files) | Implement the managed adapter, checked publication generations, trusted bundle, Components and source inspector. |
| [Full-app delta files](../managed-extraction-issue-12-full-app-program-design-draft.md#files) | Page SCIP locators and pack scoped evidence. Add the approved missing workflow checks. Persist staging acknowledgments, seed dispositions and continuations. Reuse the current canvas and inspector. |

### Types and signatures

Use `ManagedExtractionPort.reserve/start/observe`, `ExtractionAdmission.check` and `SourceCodeRepositoryPublicationWriter.commit` with the initial publication basis. Use the approved JSON task, selection and fragment contracts. [Approved signatures](../managed-repository-extraction-program-design.md#types-and-signatures)

For the full-app delta, `InvestigationSeed` identifies owned discovery work and `InvestigationCoverageCheck` records one disposition per assigned seed. Apply the approved `InvestigationAssignment`, `InvestigationProgress`, and `verifyFragment` extensions. Retain the current staged artifact envelopes and `saveInvestigation` lease transaction. [Exact design signatures](../managed-extraction-issue-12-full-app-program-design-draft.md#types-and-signatures)

### Call stack

Pin inventory → plan scope → validate selection → reserve and persist session → submit bounded root turn → release lease → recover exact artifact → independently verify → atomically publish admitted generation.

For the full-app delta, page local evidence and prepare a bounded assignment. Validate the selection, persist the complete staging acknowledgment set, then submit. Verify the turn artifact and save checked dispositions and pending work together. Resume the remaining work before sealing and promoting one graph. [Full-app call stack](../managed-extraction-issue-12-full-app-program-design-draft.md#call-stack)

### Test plan

| Test | Expected evidence |
|---|---|
| `recovers managed submission and only admits the expected turn` | Exact turn and artifact recovery, duplicate and wrong-turn controls, access denial. CONF-011, CONF-018. |
| `checks claim correspondence and preserves unresolved bindings` | Wrong receiver, type-only import, unresolved table, and stale span controls. One valid cross-file proof. CONF-017, CONF-018. |
| Configured scope fixtures and sealed 66-project manifest | Record local staging, scoped submissions, compiler references, queue checkpoints, and publication as distinct observations. AC-04 through AC-07. [Approved assertions](../managed-extraction-issue-12-configured-onboarding-draft.md#test-plan) |

#### Repair recorder assertions

Run the approved controls through the local worker, service recorder, and isolated SQLite database. For semantic negatives, submit a valid proposal with pinned spans through admission. Check the published graph and coverage separately from discovery hints. [Approved assertions](../managed-extraction-issue-12-repair-design-draft.md#test-plan)

| Recorder case | Observable result | Existing acceptance |
|---|---|---|
| Effective request and pinned onboarding handoffs | At `47b43af`, the recorder publishes the five components and pinned handoffs. Separate variants reject the dot-segment and empty-helper routes, same path in another app, wrong database binding, impossible row guard or clock, and substituted token. An independently supported edge remains visible. | AC-11, CONF-026, local regression evidence |
| Cross-project call context | A direct call and an imported no-op produce one verified edge with both excerpts. Rebound, missing, ambiguous, ignored, unavailable, wrong-pin, and wrong-turn targets stay unresolved. Each hosted assignment keeps its own source. Replay leaves one effect. | AC-05, AC-09–10, CONF-022 and CONF-024–025 |
| Expired preparation after restart | A read error or tick timeout produces one exact expiry receipt with zero remote work for that receipt. Healthy paths on both sides finish. Repeat for follow-up and prepared work. A stale or interrupted write preserves the prior checkpoint and unfinished work holds publication. | AC-09–10, CONF-024–025 |
| Current path and binding gaps | An unlocalized limitation exposes its owned seed group. A missing target remains unresolved. A verified follow-up clears only its matching binding and retains the historical receipt and sibling gap. Check active group paths, phase, complete pinned Files and access denial. | AC-09–10, CONF-024–025 |
| Composed endpoints and evidence | Overlapping compiler contexts retain both occurrences and valid collapsed and expanded endpoints. A shared entity appears once. Inspect both excerpts for each edge and exercise the existing coverage panel, keyboard, focus, and viewport in Storybook and the app. | AC-10–11, CONF-025–026 |
| One sealed publication | Interrupt coverage reconciliation, page staging, and promotion separately. Verify no premature reads, one publication after replay, and preservation of an existing newer pointer. | AC-10, CONF-025 |

#### Repair property witnesses

Retain the existing witnesses and merge-continuity model. Run each mutation in isolation and require failure at its intended assertion. Restore the candidate and bind passing results and failing witnesses to the repaired source. [Property plan](../managed-extraction-issue-12-repair-design-draft.md#test-plan)

| Property | Failing witness | Existing acceptance |
|---|---|---|
| PROP-001 | Restrict a join to its endpoints or remove the exact-pin coverage group guard. Detect the false edge or wrong-pin disclosure. | AC-08, AC-09–11 |
| PROP-002 | Expire all remaining paths or skip keyed coverage reconciliation. Detect lost healthy work, stale coverage, or premature publication. Interrupt the checkpoint and seal writes to check rollback. | AC-08, AC-09–10 |
| PROP-003 | Remove the relevant pointer or workspace fence on promotion. The newer-pointer witness detects the incorrect advance. | AC-08, AC-10 |

#### Full-app recorder checks and property coverage

Run the amendments through the isolated SCIP toolchain, real worker and SQLite, and local managed-service recorder. Retain the previous `47b43af` positive control and the approved 66-project recovery run. [Approved full-app test plan](../managed-extraction-issue-12-full-app-program-design-draft.md#test-plan)

| Check | Expected evidence | Acceptance and properties |
| --- | --- | --- |
| Page project seeds and candidate evidence | Put more locators than one request page, including a later occurrence in the same file. Compare each page, staged source, and final disposition with Git. Reject a wrong-pin index or assignment, ignored Storybook source, and a misleading import. | AC-05, AC-08–11 · CONF-022, CONF-024–026 · PROP-001 |
| Resume unfinished seeds after bundle or turn limits | Force bundle overflow, a budget-limited selection, a partial fragment, and oversized output. Reopen SQLite after final staging acknowledgment, turn submission, and the first checked receipt. Preserve the checked work and its exact staged input. Resume the unfinished seed and later work. Duplicate delivery leaves one effect. Remove the pending continuation in a disposable mutation and detect lost work or early publication. | AC-08–10 · CONF-025 · PROP-001, PROP-002 |
| Admit all four workflows with pinned evidence | Compare both decisive excerpts and binding context for every required handoff to Git. Substitute auth context or permission, credential or commit, and unrelated turn output in format-valid proposals. Retain independently checked facts and the exact missing-binding disposition. Remove the pin or target-context check in a disposable mutation and detect the false admission. | AC-08, AC-10–11 · CONF-025–026 · PROP-001 |
| Publish one sealed map after replay | Withhold promotion while work is pending. Interrupt a checkpoint and an unsealed stage, then reopen SQLite and replay. Confirm one readable sealed publication and its coverage. Exercise the stale or unsealed writer control, including an existing newer pointer. Remove the applicable pointer fence in a disposable mutation and detect the overwrite. Reuse the existing merge continuity model and Storybook-to-app checks. | AC-08, AC-10–11 · CONF-025–026 · PROP-002, PROP-003 |

### Least confident decisions

Verify session recovery, bounded bundle staging, and independent proof with authorized fixtures before releasing the affected work. Review the rendered partial and unavailable states. [Design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions)

The approved design keeps hosted access within each scoped assignment. If a required proof exceeds that boundary or the approved evidence rules, retain the unresolved result and bring the exact gap back for approval. The live fixture SHA is recorded after separate fixture authorization. [Approved decisions](../managed-extraction-issue-12-full-app-program-design-draft.md#least-confident-decisions)

## Verify

Apply REVIEW V0 through V4. Use the before pin of Narys #5 through the normal local managed path for the first-map portion of AC-01. Use the approved ontology fixtures for controls. Retain turn identity, claim review, pinned evidence and coverage. Exercise atomic publication and revision-bound disclosure with failing witnesses.

For AC-04 through AC-08, use the pinned SCIP toolchain on macOS and the approved local recorder fixtures. Run repository lint, type, boundary, build, and test checks. Render the coverage and unavailable states in Storybook and compare them with the same candidate in the running app under UX-011 and UX-012. Synchronize the affected property manifests after verification. Retain the existing live onboarding and GitHub App revocation checks as exact-candidate acceptance. Use a disposable private repository for the revocation check. [Repository commands](../../../README.md#run-the-application-starter) · [Review policy](../../../REVIEW.md) · [Approved #12 experience](../../../EXPERIENCE.md#17-repository-onboarding)

Run the repository map tests for AC-09 and AC-10 with the recorder before hosted acceptance. Check the additive migration and the approved handling of unfinished legacy runs in an isolated database. Reconcile PROP-001 through PROP-003 with scoped coverage reads, child checkpoints, composed evidence, and atomic publication. Show the failing witnesses and the passing exact candidate. Render the app-owned Components composition in Storybook before integrating it. Compare the running app against the story, including keyboard focus and the viewport. For AC-11 retain the accepted commit, hosted receipts, claim checks, and browser evidence on the independently reviewed candidate. The original live revocation check remains open for the product owner's manual run. [Approved verification plan](../managed-extraction-issue-12-repository-architecture-map-draft.md#test-plan)

The AC-11 live acceptance uses the separately authorized config-only child with tree `2fd2931a8a343180802117bf32039d26e932fa3f`. Confirm the exact GitHub SHA and both root policies, freeze the expected excerpts and bindings for all four workflows, and check maintainer and App access, isolated SQLite, exact app and worker revisions, and the configured GPT-6 Luna route. Retain actual hosted input manifests, original proposals, admission outcomes, the graph, coverage and browser evidence under the existing disclosure limits. Use normal unattended GitHub onboarding. The `47b43af` recorder remains a local regression. Retain independent exact-candidate review, required CI, and the owner's separate manual revocation gate. [Live acceptance and evidence](../../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app) · [Preflight](../../../.agents/skills/software-factory/references/live-rehearsal.md)

## Dependencies

The recorded parent is [#10](https://github.com/matejpalenik/narys/issues/10) and the existing issue prerequisite is [#11](https://github.com/matejpalenik/narys/issues/11). [Original baseline preflight](../../approvals/managed-extraction-issue-12-baseline.md#preflight-evidence)

#11 integrated in [PR #15](https://github.com/matejpalenik/narys/pull/15) at `ec255966244f09085823335bb1fbf799fa85cb96`. Reuse the approved [first-party acceptance](../../approvals/managed-extraction-issue-11-first-party-acceptance.md) and its #12 input check below. Retain the authorized managed environment, scoped evidence, and rendered review prerequisites.

## Approval

The product owner approved the full-app CONF-026 amendment and the exact program design. This local ticket body awaits explicit approval. The supervised repair allocation is zero. Implementation requires a separate dispatch decision. Confirm an isolated database and hold unfinished incompatible work at the accepted pin during preflight. Fixture provisioning, hosted execution, and GitHub writes remain deferred. [Design approval](../../approvals/managed-extraction-issue-12-repository-architecture-map.md#full-app-program-design-approval) · [Prior repair authorization](../../approvals/managed-extraction-issue-12-repository-architecture-map.md#repair-ticket-approval-and-supervised-authorization)

## Readiness check

**Original readiness record.** The first-party amendment is approved. #11 merged in [PR #15](https://github.com/matejpalenik/narys/pull/15) at `ec255966244f09085823335bb1fbf799fa85cb96`. The product owner approved the rendered #12 states. Hosted session recovery, bounded source staging, and independent semantic proof were open at that review. The evidence below records subsequent rehearsals. [First-party approval](../../approvals/managed-extraction-issue-11-first-party-acceptance.md) · [Rendered review](../../../EXPERIENCE.md#17-repository-onboarding)

Use the [#11 acceptance checks](01-connect-and-index.md#acceptance-criteria) on the committed candidate. At the #5 before pin, also confirm that the #12 consumer can read the stored `IndexedRevision`, verify the inventory and index digests, and follow a selected link to the exact source. Treat a symbol match as evidence for investigation. #12 independently verifies any semantic claim before publishing it. [Admission design](../managed-repository-extraction-program-design.md#call-stack)

| Observation on candidate `0c184a7ccc6541c1b6f013da1fc75bff865256e4` | Result |
|---|---|
| Pinned Files and #12 input | The local worker fed exact Git objects from `f262cd0` and Narys #5 before `03a86bc` through the real SQLite store and protected Files adapter using fixture access. All 892 and 841 entries, respectively, matched Git paths and kinds across pages. Stored object IDs matched. A wrong pin was denied, and the stored index manifest referred to the same run and inventory. |
| First-party workspace link | At `f262cd0`, Storybook's import and JSX use of `WorkspaceProjectBar` at lines 4 and 199 matched the app declaration at line 12. Both references and the definition shared one full SCIP symbol. |
| Link on the #12 fixture | At `03a86bc`, the runtime's `runDueWork` call at line 58 matched `AnalysisWorker.runDueWork` at line 73. Both spans and the full SCIP symbol agreed. [Pinned #5 source](../../research/2026-11-29-pinned-merge-view-feasibility.md#what-the-current-pipeline-can-already-establish) |
| Comparison repository | The isolated adapter examined 482 regular files from the pinned Zipline archive. Sign-in line 87 matched `saveSession` at line 65. The helper's table reference at line 100 matched the `userSessions` declaration at line 301. Each pair shared its full SCIP symbol. This is cross-file evidence from the archive. The Git inventory comparison was run separately on the Narys revisions. |
| Existing #11 controls | The committed SCIP, Git, and migration suites passed 9 checks. All 3 Chromium cases passed against a Webpack production build. [Access and rollback evidence](../../verification/managed-extraction-issue-11-candidate.md#bounded-property-evidence) |

The local replay used Node 22.19.0, SCIP TypeScript 0.4.0, TypeScript 5.9.3, the committed worker adapter, and pinned source without installing target dependencies or running target scripts. The index manifests retained missing-build-context gaps. The replay verifies the named bindings and the local Files handoff. Live private GitHub access, exact-candidate CI and the managed extraction run were outside this check.

### Managed rehearsal preflight

- The installed OpenAI TypeScript SDK `7.65.0` passed a local request check using a stubbed `fetch`. It sent session creation without input, exact attempt metadata lookup, repeated input with the same explicit `Idempotency-Key` and payload, and turn and artifact reads. This check made no network requests. Hosted access, recovery, and deduplication still need live evidence.
- Use the `03a86bc` before pin for the initial-map proof. The runtime returns `AnalysisWorker.runDueWork` directly. The runtime's `processed` guard and merge-worker fall-through appear at `f072516` and belong to the separate guard proof. [Pinned source comparison](../../research/2026-11-29-pinned-merge-view-feasibility.md#what-the-current-pipeline-can-already-establish)
- For the transport rehearsal, stage two synthetic TypeScript files in one hosted attempt. Interrupt observation after session creation and again after input submission. Recover the selected session and root turn, verify that replay creates no second turn, retrieve the artifact for the original turn, and remove the test session after retaining evidence. Confirm the OpenAI project and spend limit before the live run. [Rehearsal preflight](../../../.agents/skills/software-factory/references/live-rehearsal.md)

### Hosted rehearsal result

On December 2, 2026, the Narys OpenAI project ran one `gpt-6-luna` session with a $1 session limit and disabled sandbox networking. A fresh process recovered the session by exact attempt metadata. The scoped directory listing matched the two synthetic TypeScript files. The session had zero root turns before submission. A second fresh process recovered the original root turn while it was running. That turn completed and the expected artifact was retrieved by turn and path.

Independent verification rejected the artifact. It identified `dispatch` calling `runDueWork` and the correct return value, but cited `worker.ts` line 2, the return statement, as the declaration on line 1. The rehearsal stopped before replay and deleted the hosted session. A subsequent retrieval returned HTTP 404. The verifier retained the assertion failure, but the original artifact bytes were lost at cleanup. The turn returned no usage record, so the exact charge remains unverified.


### Hosted rehearsal rerun

The December 2 rerun used the same two synthetic files, `gpt-6-luna`, and a $1 session limit. The prompt asked for numbered source and distinguished the call from the declaration. The verifier and its expected spans stayed the same. A fresh process recovered the session by attempt metadata and confirmed both staged files. Another process recovered the original root turn while it was running.

- **Artifact.** The downloaded artifact matched the original turn and expected path. Independent verification confirmed `dispatch.ts` line 4 calls the `runDueWork` declaration at `worker.ts` line 1. The raw JSON was saved locally before validation. Its SHA-256 is `b0bce1b70191e748cb45e2efe2652d9ff236ed8d47a78a1201f68a1e57b704f6`.
- **Replay.** The same session, input, and idempotency key returned HTTP 202 after the original turn completed. Six checks over about 14 seconds found one completed root turn with the original ID.
- **Inspection.** At the product owner's request, the session and hosted artifact remain accessible. The final API read returned `idle`. The API confirmed the $1 session limit and reported 0 whole cents consumed. The exact billed cost is unverified.

The rerun establishes hosted transport recovery, artifact retrieval, and replay for this synthetic case.

### Pinned Narys #5 extraction

On December 2, 2026, the Narys OpenAI project ran one managed `gpt-6-luna` turn with a $1 session limit and disabled sandbox networking. The scoped input contained two exact Git blobs from `03a86bc08f0f47f14d0761df2368fad945c8606b`. The original turn's artifact was retained with SHA-256 `1376274999cf61fea36a28dce1227f49e13cb6dae9b3dabef2bfc83aed544527`. The session was left idle for inspection.

The hosted claim passed independent verification. `runWorkspaceWorkerOnce` imports and constructs `AnalysisWorker`, awaits `runDueWork`, and returns its result. If the lease lookup returns `undefined`, the worker returns an `idle` result. The TypeScript compiler resolved the value import, receiver, and method against the pinned Git blobs. All six cited spans matched exactly. Five negative controls failed as expected: stale revision, body line used as a declaration, wrong outcome, type-only import, and the same method name on a different receiver. [Runtime call](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L49-L62) · [Worker declaration and no-lease branch](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/application/analysis-worker.ts#L68-L76)

This verifies the selected source claim in a bounded managed run. The normal application path, ontology-guided selection and admission, and published map remain implementation and acceptance checks.
