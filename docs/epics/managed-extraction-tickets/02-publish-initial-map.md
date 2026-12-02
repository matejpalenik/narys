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

**Result.** The committed runner passed the proposed local first-party checks. #12 production implementation is on hold pending amendment approval, independent review and #11 integration. The managed-session and rendered-state checks remain #12 prerequisites.

Use the [#11 acceptance checks](01-connect-and-index.md#acceptance-criteria) on the committed candidate. At the #5 before pin, also confirm that the #12 consumer can read the stored `IndexedRevision`, verify the inventory and index digests, and follow a selected link to the exact source. Treat a symbol match as evidence for investigation. #12 independently verifies any semantic claim before publishing it. [Admission design](../managed-repository-extraction-program-design.md#call-stack)

| Observation on candidate `0c184a7ccc6541c1b6f013da1fc75bff865256e4` | Result |
|---|---|
| Pinned Files and #12 input | The local worker fed exact Git objects from `f262cd0` and Narys #5 before `03a86bc` through the real SQLite store and protected Files adapter using fixture access. All 892 and 841 entries, respectively, matched Git paths and kinds across pages. Stored object IDs matched. A wrong pin was denied, and the stored index manifest referred to the same run and inventory. |
| First-party workspace link | At `f262cd0`, Storybook's import and JSX use of `WorkspaceProjectBar` at lines 4 and 199 matched the app declaration at line 12. Both references and the definition shared one full SCIP symbol. |
| Link on the #12 fixture | At `03a86bc`, the runtime's `runDueWork` call at line 58 matched `AnalysisWorker.runDueWork` at line 73. Both spans and the full SCIP symbol agreed. [Pinned #5 source](../../research/2026-11-29-pinned-merge-view-feasibility.md#what-the-current-pipeline-can-already-establish) |
| Comparison repository | The isolated adapter examined 482 regular files from the pinned Zipline archive. Sign-in line 87 matched `saveSession` at line 65. The helper's table reference at line 100 matched the `userSessions` declaration at line 301. Each pair shared its full SCIP symbol. This is cross-file evidence from the archive. The Git inventory comparison was run separately on the Narys revisions. |
| Existing #11 controls | The committed SCIP, Git, and migration suites passed 9 checks. All 3 Chromium cases passed against a Webpack production build. [Access and rollback evidence](../../verification/managed-extraction-issue-11-candidate.md#bounded-property-evidence) |

The local replay used Node 22.19.0, SCIP TypeScript 0.4.0, TypeScript 5.9.3, the committed worker adapter, and pinned source without installing target dependencies or running target scripts. The index manifests retained missing-build-context gaps. The replay verifies the named bindings and the local Files handoff. Live private GitHub access, exact-candidate CI and the managed extraction run were outside this check.

## Approval

The readiness amendment is pending approval with the updated #11 check.
