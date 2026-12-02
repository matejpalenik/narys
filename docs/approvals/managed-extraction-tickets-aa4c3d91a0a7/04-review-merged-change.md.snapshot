# Review a landed change and complete the cutover

## What to build

Process signed GitHub events and recover missed integrations through history reconciliation for the tracked branch. Use the same managed pipeline to verify affected claims and publish comparisons. Replace the selected-area and direct inference runtime in one release. Preserve authorized historical evidence and map continuity.

Parent [managed extraction epic](../managed-repository-extraction-cutover.md). Baseline [approved design and planning inputs](../../approvals/managed-extraction-program-design.md), REQ-001 through REQ-003, SPEC-005 through SPEC-012, SPEC-016, SPEC-021, SPEC-023 and SPEC-026. Existing comparison, rationale, deployment and access guarantees continue to apply.

## Acceptance criteria

- [ ] Replay Narys #5 with signed delivery and with missed-delivery reconciliation. Open the comparison at its landed pair. Explain the `idle` path to merge analysis and the `processed` early return using pinned evidence. Duplicate deliveries converge on one result. Unrelated or wrong-branch events produce no work.
- [ ] Run the existing merge-review regressions through the replacement path. Check authorship-independent architecture filtering, supported and unconfirmed changes, recorded or missing rationale, and separate deployment evidence. Keep the selected comparison and keyboard focus while results arrive.
- [ ] Leave an earlier integration unresolved and check a later independent comparison. Keep the last supported map until a coherent update is ready. Carry forward only claims supported at the new commit. Compare a binding-only incremental update against a clean rebuild.
- [ ] Run a pinned workflow in a second TypeScript stack using the same pipeline. On the complete cutover candidate, verify scoped retry, protected historical evidence, and managed-only submissions for onboarding and integrations. Fence obsolete pending work.

## Program design

### Files

| Path | Change |
|---|---|
| `apps/narys/src/feature/architecture/{api/github-webhook,application/merge-analysis-worker,application/merge-ports}.ts` | Filter and recover tracked-branch work and check exact revision pairs. |
| [Merge stores, runtime, migration, and removals](../managed-repository-extraction-program-design.md#files) | Publish through guarded writers, preserve history, and remove old provider, prompt and setup paths. |

### Types and signatures

Reuse `AcceptedIntegration`; pass the integration `SourceCodeRepositoryPublicationBasis` to `SourceCodeRepositoryPublicationWriter.commit`. Keep comparison and evidence reads explicitly pinned. [Approved signatures](../managed-repository-extraction-program-design.md#types-and-signatures)

### Call stack

Signed intake or history scan → durable integration pair → invalidate affected scopes → managed extraction and source checks → guarded comparison publication and coherent map advancement.

### Test plan

| Test | Expected evidence |
|---|---|
| `processes an integration from the configured branch and recovers missing receipts` | Exact branch and landed pair, deduplication, independent comparison, continuity, and incremental agreement. CONF-003 through CONF-008, CONF-014, CONF-019. |
| Integrated cutover rehearsal | All epic scenarios pass. Verify the pinned Narys #5 pair and rerun the recovered failure through a landed update. Use the [Zipline #1128 landed pin](../../research/2026-12-02-managed-agents-repository-extraction.md#s16) for the alternate stack and a controlled binding-only delta. CONF-011, CONF-018, CONF-020, AC-01 through AC-03. |

### Least confident decisions

Confirm that the approved independent checks establish both real acceptance workflows. Any unsupported expected relationship requires design review. [Design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions)

## Verify

Apply REVIEW V0 through V4. Retain scoped live evidence at the pinned revisions, offline controls, and failing witnesses for PROP-001 through PROP-003. Verify removal of direct provider routes and preserve public disclosure and withdrawal checks. This is the single local cutover candidate.

## Dependencies

[Ticket 2](02-publish-initial-map.md) for managed admission and [ticket 3](03-retry-failed-scope.md) for integrated release acceptance. Use authorized pinned fixtures and the approved local environment.

## Approval

Draft pending approval of this body and the ticket plan.
