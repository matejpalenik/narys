# Publish the first verified map with coverage gaps

## What to build

Build the first verified repository map from the complete eligible first-party source at the accepted Git commit. Use pinned policy and TypeScript SCIP and compiler evidence to assign all eligible source regions to one batched semantic pass. Reuse an independently checked ontology profile across compatible assignments. Persist unfinished source and missing proof, coalesce overlapping binding work, and resume after worker and hosted failure without redoing checked work. Verify semantic claims against exact pinned evidence. Publish one sealed, expandable graph after the initial plan has outcomes. Report explicit scoped gaps or unavailability under the existing rules. Use the approved repository-wide mapping design as the implementation reference.

Keep the GitHub App repository and branch picker, complete pinned **Files**, and the existing Components canvas, Code map and source inspector. Read the root `narys.toml` and `.narysignore` from the accepted commit. Use pinned policy for compiler staging and hosted assignment. Keep non-ignored shared inputs outside selected roots local to compiler context. Queue each eligible project once, with one active investigation per project and at most 64 active projects per run. Apply the same rules during same-revision recovery. [Configured onboarding and repository map specification](../../../SPEC.md#7-configured-onboarding-scope-amendment)

Apply baseline `0ce4779a7d9c`, approved CONF-026 amendment `fc4a25a30617`, and program design `f47e2cea0385` from reference head `0c4ec008b730e607aa58bcb43212d422bc569111` in [draft PR #16](https://github.com/matejpalenik/narys/pull/16). This is the #12 initial-map portion of [epic #10](https://github.com/matejpalenik/narys/issues/10) and its AC-01. Apply REQ-004, SPEC-001, SPEC-004, SPEC-016, SPEC-020–021, SPEC-024–029, SPEC-031–040, ADR-0022–0024, and UX-011/012 within this slice. Keep manual retry in #13 and merge processing and production cutover in #14. [Epic acceptance](../managed-repository-extraction-cutover.md#integrated-acceptance) · [Approved baseline](../../approvals/managed-extraction-issue-12-baseline.md) · [Architecture](../../../ARCHITECTURE.md) · [Approved experience](../../../EXPERIENCE.md#17-repository-onboarding) · [Approved design-system rules](../../../DESIGN.md)

## Acceptance criteria

- [ ] **AC-01.** With an authorized pinned TypeScript repository, run selection and extraction through managed Codex. The resulting map shows a verified cross-file relationship with decisive source at the accepted commit. Retain the checked registry, root turn, and admitted evidence.
- [ ] **AC-02.** Fail one scope while another verifies. After the initial pass has outcomes for all scopes, show verified findings and the explicit gap. Repeat with zero admitted claims and observe the unavailable state. Invalid evidence and unresolved targets cannot establish a supported edge or removal.
- [ ] **AC-03.** Interrupt after session creation and input submission. Recover the selected session and matching root turn. Replay a result and submit one with the wrong turn or commit. Observe one admitted outcome and no source disclosure after installation access is revoked.
- [ ] **AC-04 · CONF-021.** Onboard the fixture with `projects = ["apps/"]` and advance the branch policies after setup. Initial processing and same-pin recovery use the accepted policies. Both apps queue once, including with overlapping folders. Compare local staged paths, hosted payloads, and the complete pinned Files tree. The unrelated standalone project stays outside staging and hosted work. Shared inputs resolve the first-party link at the pin and stay local.
- [ ] **AC-05 · CONF-022.** Explicitly list the ignored app and verify its exclusion reason, continued presence in Files, and absence from local staging and hosted work. Repeat with a required shared dependency excluded. Its bytes and locators stay out of hosted payloads, its bytes stay out of local staging, and its binding stays unresolved. The eligible app still queues.
- [ ] **AC-06 · CONF-023.** Exercise omitted `projects`, invalid policy, mixed eligible and missing or unsupported folders, and an empty effective selection. Check the planned work and readable coverage against the approved case matrix. Invalid policy and empty selection yield zero hosted jobs and an unavailable map. Compare Files with the accepted tree and verify that coverage updates preserve the selected view and keyboard focus.
- [ ] **AC-07 · 66-project recovery.** Run the recorder against the isolated SQLite worker with 66 eligible projects and the 64-active-scope limit. Interrupt after discovery/plan writes, upload acknowledgment and accepted submission before saving the turn. Verify a unique identity and one initial outcome for each project, recovery of the original turn, one first-map publication after the final outcome, and no lost or duplicate work.
- [ ] **AC-08 · PROP-001 through PROP-003.** Run the affected property checks and retain exact-candidate results and failing witnesses for unauthorized or wrong-pin assignment, interrupted or premature publication, and attempted replacement of an existing map pointer by a stale initial worker. Preserve the merge model and existing live access revocation check. Run the added witnesses for invalid scope, profile or cross-project proof, lost continuation or an unjustified gap clearance, and stale-lease or pointer-fence bypass. [Approved failing witnesses](../managed-extraction-issue-12-repository-mapping-redesign.md#formal-properties-and-failing-witnesses)
- [ ] **AC-09 · CONF-024.** Account for eligible pinned source, compiler membership, policy exclusions, pending or terminally unexamined ranges, and examined unresolved bindings. Record phase, reason and affected paths or authorized range groups. Force a full bundle and turn without losing eligible tail work. Keep complete pinned Files and reject wrong-pin and unauthorized reads.
- [ ] **AC-10 · CONF-025.** Run the non-Narys TypeScript fixture through the normal worker, SQLite and managed service recorder. Verify unique primary ownership, paged discovery, compatible selection reuse, deduplication of shared proof work, first-party cross-project joins under their own assignments, and scoped coverage across bundle and turn boundaries, including a large source file. Verify exact authorized evidence, wrong-scope, wrong-turn and wrong-commit rejection, recovery across local and hosted failure, one graph effect after replay, partial and unavailable outcomes, and one sealed composed publication. Verify all corresponding PROP-001–003 checks and failing witnesses.
- [ ] **AC-11 · CONF-026.** Run unattended normal GitHub onboarding with actual GPT-6 Luna through the configured managed service using the canonical CONF-026 config-only Narys fixture. Use a child of `d97c1c0e46634dc8ca5f211747c62a37edd71da2` whose only change is the root `narys.toml` with `projects = ["apps/narys"]` and a trailing newline. Verify tree `2fd2931a8a343180802117bf32039d26e932fa3f`, the pinned root Storybook ignore rule, the actual GitHub commit SHA and the separate app/worker candidate before the run. Verify complete pinned Files including Storybook and zero Storybook source in compiler staging, indexes and hosted work. Inspect one sealed live graph with expandable Browser, Web server, Worker, SQLite, GitHub, and the configured model-provider integration. Follow all four workflows in the canonical CONF-026 checklist. Separately prove the POST setup configure-permission binding and its guard before the queued write. Verify pinned excerpts on both sides of each decisive handoff, reconciled truthful coverage, synchronized Code map and canvas expansion, and unchanged pan and zoom. Compare depth and interaction with the Full Repository Storybook. Retain the canonical live evidence and record any missing handoff as a failure even if partial publication was permitted. Recorder results alone cannot satisfy this check.

  The required workflows are browser setup through API authorization, SQLite and worker claim, GitHub sign-in through the SQLite-backed session to the authorized workspace view, GitHub App access through the pinned read to inventory, and managed extraction through verification and sealed publication. Verify the actual binding between the decisive excerpts. The cancelled `0c4ec00` and historical `47b43af` observations remain diagnostic and regression evidence. [Canonical live case](../../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app) · [Approved CONF-026 snapshot](../../approvals/managed-extraction-issue-12-conf-026-fc4a25a30617.snapshot)

## Program design

Apply the reviewed [design snapshot](../../approvals/managed-extraction-issue-12-design-f47e2cea0385.snapshot) at SHA-256 `f47e2cea0385d9e3027673291d91acdd0357ba3aa7a38d379f182f6b3eddf60c`. It supersedes the whole-file planner, per-file follow-ups, required selection for each batch, and fixed deadlines applied to whole investigations. Retain prior guarantees and controls that remain compatible with this design. [Previous approved design and ticket](../../approvals/managed-extraction-issue-12-repository-architecture-map.md#full-app-ticket-approval-and-supervised-authorization)

### Files

| Path | Change and reason |
| --- | --- |
| `apps/narys/src/feature/architecture/application/` and `infrastructure/analysis/` in that feature | Pin scope, discover and assign ranges, reuse verified profiles, and validate exact claim evidence. |
| `apps/narys/src/feature/architecture/infrastructure/stores/extraction-store-sqlite.ts`, SQLite schema/migration and `infrastructure/inference/managed-codex-adapter.ts` in that feature | Persist fenced work and exact provider receipts, reconcile interruption, and stage and promote one generation. |
| `.agents/skills/extract-semantic-model/`, app read and UI adapters, verification manifests and operator guidance | Version the proof transport. Reuse the authorized view contracts and approved UI. Retire superseded code, tests and instructions only after checking remaining callers. |

[Exact file plan](../managed-extraction-issue-12-repository-mapping-redesign.md#files) · [Cleanup inventory](../managed-extraction-issue-12-repository-mapping-redesign.md#cleanup-inventory)

### Types and signatures

```ts
/** Pages source regions under the same pinned project identity. */
type Discover = MappingPlanner['discover'];
/** Checks one result page and separates valid claims from invalid dependencies. */
type CheckResult = MappingVerifier['checkResult'];
/** Reconciles an attempt against the matching session and turn. */
type Reconcile = ManagedMappingAttempt['reconcile'];
/** Commits checked findings and follow-up work behind the active lease. */
type CommitCheckedPage = MappingProgressStore['commitCheckedPage'];
/** Atomically promotes a sealed generation behind the workspace and lease fences. */
type PublishSealed = MappingProgressStore['publishSealed'];
```

[Approved declarations and method signatures](../managed-extraction-issue-12-repository-mapping-redesign.md#types-and-signatures)

### Call stack

Picker and setup → pin and inventory → apply scope and index → page owned ranges → accept or reuse ontology selection → persist exact request and stage authorized ranges → submit or reconcile the original turn → verify claims and commit outcomes and remaining work → compose, stage and atomically promote the sealed graph. [Approved flows and recovery boundaries](../managed-extraction-issue-12-repository-mapping-redesign.md#call-stack)

### Test plan

| Test or check | Assertion and expected evidence | Trace |
| --- | --- | --- |
| Pinned scope and coverage | Match inventory and compiler membership to Git, record actual hosted assignments, and reconcile each eligible range. Preserve the pending tail at each full bundle or turn. | AC-04–07, AC-09–10 / CONF-021–025 |
| Overlap, provider and replay controls | Reuse one compatible profile and one shared follow-up for overlapping proof in the bounded fixture. Recover exact submissions. Reject stale and foreign evidence, including corrupt evidence dependencies in an otherwise valid artifact. Preserve healthy work and publish at most one graph. | AC-02–03, AC-07–10 / CONF-011, CONF-017–018, CONF-025 / PROP-001–003 |
| Integrated handoffs and authorized view | Verify positive and negative recorder controls. Compare Storybook with the same candidate in the browser, including focus and coverage states. Verify the four workflows and POST permission in the live published graph. | AC-01, AC-08–11 / CONF-016–018, CONF-024–026 |

[Exact recorder cases, comparison thresholds and witnesses](../managed-extraction-issue-12-repository-mapping-redesign.md#test-plan)

### Least confident decisions

Use isolated hosted assignments by default. Allow same-assignment reuse only with proven source confinement, environment identity and exact turn correlation. If a necessary claim cannot be verified under the approved scope and ontology, keep it unresolved and return the specific missing proof. Confirm the live source SHA and deployed test candidate at preflight. [Approved limits and decisions](../managed-extraction-issue-12-repository-mapping-redesign.md#least-confident-decisions)

## Verify

Apply REVIEW V0–V4 and independent exact-candidate review. Use the approved [standards snapshot](../../approvals/v1-first-slice-baseline.md#scoped-standards-adoption-update), canonical repository commands, the pinned SCIP toolchain on macOS, and isolated SQLite. Hold unfinished incompatible runs at their pin and preserve prior outputs. Retain ontology fixtures, use the Narys #5 before pin `03a86bc` through the normal local managed path for AC-01, and keep the original live revocation gate with the product owner on a disposable private repository. Record the approved recorder comparison measures, sync PROP-001–003 with passing results and failing witnesses, and reconcile active program, operator and architecture documentation under the approved design. [Review policy](../../../REVIEW.md) · [Commands](../../../README.md#run-the-application-starter) · [Live preflight and evidence](../managed-extraction-issue-12-repository-mapping-redesign.md#live-fixture-preflight-after-separate-authorization)

## Dependencies

Retain native parent [#10](https://github.com/matejpalenik/narys/issues/10) and prerequisite [#11](https://github.com/matejpalenik/narys/issues/11). The reviewed #11 changes integrated through [PR #15](https://github.com/matejpalenik/narys/pull/15) at `ec255966244f09085823335bb1fbf799fa85cb96`. Verify the approved first-party handoff against the implementation base. Final acceptance needs the authorized GitHub App and managed environment, the checked config-only fixture pin, and integrated browser evidence. [First-party prerequisite](../../approvals/managed-extraction-issue-11-first-party-acceptance.md) · [Baseline preflight](../../approvals/managed-extraction-issue-12-baseline.md#preflight-evidence)

## Approval

Local replacement draft for existing [issue #12](https://github.com/matejpalenik/narys/issues/12). The product owner approved design `f47e2cea0385`. This amendment supersedes ticket `d7bfdae36f68` after exact ticket approval. The previous supervised allocation is exhausted. Publishing, implementation dispatch, and live verification require their respective authorization. [Design approval record](../../approvals/managed-extraction-issue-12-repository-architecture-map.md#repository-wide-mapping-program-design-approval)
