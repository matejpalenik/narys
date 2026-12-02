# Inspect and retry a failed scope

## What to build

Show a signed-in engineer the failed scope, phase, pinned revision, readable reason, and recovery state. Allow a maintainer to retry eligible work at the same commit while verified findings remain available. Match background recovery eligibility and limits. Unsupported or unresolved work shows its distinct coverage state.

Parent [managed extraction epic](../managed-repository-extraction-cutover.md). Baseline [approved design and planning inputs](../../approvals/managed-extraction-program-design.md), REQ-004, UX-012, SPEC-004, SPEC-012, SPEC-021, SPEC-024, SPEC-028 through SPEC-030. This slice recovers scoped analysis. Normal merge ingestion and attribution remain with ticket 4.

## Acceptance criteria

- [ ] As a viewer, inspect a timed-out worker scope alongside verified web app findings. As a maintainer, retry that scope and see pending status at the same commit. A successful retry updates coverage and preserves the earlier publication's evidence. Confirm focus and selection survive the update.
- [ ] Race repeated manual requests with background recovery due. Check one outstanding retry under the same authorization and eligibility rules. Show a readable prerequisite when retry is blocked.
- [ ] Deny viewer, guest, and revoked-maintainer retry on direct requests. Inspect authorized and denied responses for disclosure of disallowed failure details. Finish a retry against a fixture with a newer committed pointer and check the pointer remains newer.

## Program design

### Files

| Path | Change |
|---|---|
| `apps/narys/src/app/api/workspaces/[workspaceId]/retry/route.ts` | Authorize and decode `{ commit, scopeId }`. |
| [Command, recovery store, read and UI files](../managed-repository-extraction-program-design.md#files) | Complete shared outstanding-work checks, safe progress projection and coverage interaction. |

### Types and signatures

Use `WorkspaceCommands.retryAnalysis(input: RetryAnalysisInput): Promise<RetryAnalysisResult>`, the retry publication basis, `AnalysisScopeView`, and `AnalysisCoverageProps`. Reuse `AnalysisPhase` and `AnalysisScopeStatus` across persistence, validation and UI. [Approved signatures](../managed-repository-extraction-program-design.md#types-and-signatures)

### Call stack

Open coverage → authorized read snapshot. Retry POST → maintainer grant → verify scope and pinned revision → guarded queue or reuse → existing recovery worker → admissible same-commit publication.

### Test plan

| Test | Expected evidence |
|---|---|
| `publishes partial results and coalesces retry without rewinding` | One pending retry, pin retained, earlier evidence preserved, and denied roles. CONF-017, CONF-020. |
| `inspects coverage and pinned evidence with the keyboard` | Status announces and focus stays in context. Render retry, pending and blocked controls and compare with the app. CONF-013, CONF-020. |

### Least confident decisions

Review failure details, retry controls, and source inspection across a background update in the rendered workspace. [Design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions)

## Verify

Apply REVIEW V0 through V3. Use a disposable workspace and SQLite publication fixtures for late completion and revocation. Exercise PROP-001 through PROP-003 where affected. This slice supplies the controlled recovery portion of AC-02. Ticket 4 repeats it with normal integration advancement.

## Dependencies

[Ticket 2](02-publish-initial-map.md) and approved coverage and retry interaction evidence.

## Approval

Draft pending approval of this body and the ticket plan.
