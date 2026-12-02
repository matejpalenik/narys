# Publish the first verified map with coverage gaps

The #11 readiness check below uses the proposed first-party acceptance amendment. The [approved ticket snapshot](../../approvals/managed-extraction-tickets-aa4c3d91a0a7/02-publish-initial-map.md.snapshot) records the prior wording.

## What to build

Use the managed Codex runtime to select approved ontologies and investigate the pinned repository. Admit independently checked findings to Components. Publish the initial map with explicit coverage gaps once planned scopes have outcomes. Keep source evidence available by publication and revision. If the run admits zero findings, show why the architecture map is unavailable.

Parent [managed extraction epic](../managed-repository-extraction-cutover.md). Baseline [approved design and planning inputs](../../approvals/managed-extraction-program-design.md), REQ-004, UX-011, SPEC-016, SPEC-020, SPEC-021, SPEC-025 through SPEC-028, ADR-0022 and ADR-0023. Manual recovery belongs to ticket 3.

## Acceptance criteria

- [ ] With an authorized pinned TypeScript repository, run selection and extraction through managed Codex. The resulting map shows a verified cross-file relationship with decisive source at the accepted commit. Retain the checked registry, root turn, and admitted evidence.
- [ ] Fail one scope while another verifies. After the initial pass has outcomes for all scopes, show verified findings and the explicit gap. Repeat with zero admitted claims and observe the unavailable state. Invalid evidence and unresolved targets cannot establish a supported edge or removal.
- [ ] Interrupt after session creation and input submission. Recover the selected session and matching root turn. Replay a result and submit one with the wrong turn or commit. Observe one admitted outcome and no source disclosure after installation access is revoked.

## Program design

### Files

| Path | Change |
|---|---|
| `apps/narys/src/feature/architecture/application/{repository-analysis,extraction-ports,extraction-admission}.ts` | Schedule bounded work and validate artifact identity and source correspondence. |
| [Worker, persistence, runtime, and UI files](../managed-repository-extraction-program-design.md#files) | Implement the managed adapter, checked publication generations, trusted bundle, Components and source inspector. |

### Types and signatures

Use `ManagedExtractionPort.reserve/start/observe`, `ExtractionAdmission.check` and `SourceCodeRepositoryPublicationWriter.commit` with the initial publication basis. Use the approved JSON task, selection and fragment contracts. [Approved signatures](../managed-repository-extraction-program-design.md#types-and-signatures)

### Call stack

Pin inventory → plan scope → validate selection → reserve and persist session → submit bounded root turn → release lease → recover exact artifact → independently verify → atomically publish admitted generation.

### Test plan

| Test | Expected evidence |
|---|---|
| `recovers managed submission and only admits the expected turn` | Exact turn and artifact recovery, duplicate and wrong-turn controls, access denial. CONF-011, CONF-018. |
| `checks claim correspondence and preserves unresolved bindings` | Wrong receiver, type-only import, unresolved table, and stale span controls. One valid cross-file proof. CONF-017, CONF-018. |

### Least confident decisions

Verify session recovery, bounded bundle staging, and independent proof with authorized fixtures before releasing the affected work. Review the rendered partial and unavailable states. [Design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions)

## Verify

Apply REVIEW V0 through V4. Use the before pin of Narys #5 through the normal local managed path for the first-map portion of AC-01. Use the approved ontology fixtures for controls. Retain turn identity, claim review, pinned evidence and coverage. Exercise atomic publication and revision-bound disclosure with failing witnesses.

## Dependencies

[Ticket 1](01-connect-and-index.md#acceptance-criteria), an authorized managed environment and scoped evidence and rendering review. Confirm the #11 acceptance amendment, independently verify the committed candidate against it, and integrate #11 before dispatching production implementation of #12.

## Readiness check

**Current result.** The first-party amendment is approved. #11 merged in [PR #15](https://github.com/matejpalenik/narys/pull/15) at `ec255966244f09085823335bb1fbf799fa85cb96`. The product owner approved the rendered #12 states. Hosted session recovery, bounded source staging, and independent semantic proof remain open. [First-party approval](../../approvals/managed-extraction-issue-11-first-party-acceptance.md) · [Rendered review](../../../EXPERIENCE.md#17-repository-onboarding)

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
