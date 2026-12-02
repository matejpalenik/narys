# Managed repository extraction ticket plan

**Draft for exact body and dependency approval.** The [approved epic](../managed-repository-extraction-cutover.md) replaces selected-area setup and direct inference with a source-backed repository map that updates after integrations. Use the [approved program design snapshot](../../approvals/managed-extraction-program-design.md) and its [planning inputs](../../approvals/managed-extraction-planning.md). The numbered references below identify local drafts.

| Ticket | Independently demonstrable outcome | Depends on | Epic acceptance contribution |
|---|---|---|---|
| [1. Connect and browse a pinned repository](01-connect-and-index.md) | A maintainer can leave after setup and return to Files at the original commit. The tree and initial index can be checked against Git even when a project cannot be indexed. | Existing workspace access foundation | AC-01 setup and inventory, AC-03 repository portability |
| [2. Publish the first verified map with coverage gaps](02-publish-initial-map.md) | Follow a verified edge to pinned source after a real bounded managed run. A failed scope remains visible and checked findings publish. | Ticket 1 | AC-01 initial map, AC-02 partial publication, AC-03 selection and evidence |
| [3. Inspect and retry a failed scope](03-retry-failed-scope.md) | Read the reason with viewer access and recover one failed scope as a maintainer. A repeated request shares one attempt and keeps existing evidence usable. | Ticket 2 | AC-02 recovery, access, and revision fences |
| [4. Review a landed change and complete the cutover](04-review-merged-change.md) | A signed delivery or reconciled integration produces a pinned comparison. The complete candidate passes the workflow and removes the old inference path. | Tickets 2 and 3. Ticket 3 gates integrated cutover acceptance. | AC-01 real integration, AC-02 integrated recovery, AC-03 second framework and clean rebuild comparison |

Ticket 1 groups setup, inventory, and browsing so a maintainer can use and verify each stored pin. Ticket 2 keeps managed execution, evidence admission, and graph publication together so the first map demonstrates the actual product result. Ticket 3 isolates authorization and retry races after partial publication can be exercised. Ticket 4 owns automatic updates and the final release check with recovery in place. Each ticket includes its own persistence, UI, and regression work where applicable.

All slices are reviewable in isolated candidate environments. The product runtime switches once after integrated acceptance. The plan retains the existing guest disclosure and withdrawal contracts. Public rollout remains deferred.

## Readiness and verification

- Confirm applicable Storybook states and the scoped cutover baseline before integrating dependent workspace changes. Capture the story-to-app evidence required by the [UI verification contract](../../../.agents/skills/software-factory/references/ui-verification.md).
- Before releasing affected work, resolve the [program design evidence gates](../managed-repository-extraction-program-design.md#least-confident-decisions) for the isolated SCIP runner, managed session recovery, and independent semantic proof. The linked issues name their fixture and required pass evidence. Live checks use permitted source and an approved environment and budget. [Live rehearsal preflight](../../../.agents/skills/software-factory/references/live-rehearsal.md)
- Validate all three [published property obligations](../managed-repository-extraction-cutover.md#integrated-acceptance) across the cutover. The scoped [review policy](../../../REVIEW.md) applies to each ticket. Tracker publication and implementation require their own authorization.
