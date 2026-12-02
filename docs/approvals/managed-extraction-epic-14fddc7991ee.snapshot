# Build and maintain a source-backed repository map

## Outcome

A maintainer connects an authorized GitHub repository and returns to a revision-pinned architecture map. An engineer can follow a relationship to source, see where analysis failed, and, with maintainer permission, retry the affected scope. When a change lands, the engineer can compare the actual before and after decisions and dependencies on the same canvas. This replaces selected-area setup and direct inference in one local application cutover.

## Baseline

- The [requirements amendment](../requirements/v1-automated-map.md#repository-scope-at-the-managed-extraction-cutover) updates REQ-001 and REQ-004. REQ-002, REQ-003, and existing access guarantees continue to apply.
- Use the [reviewed planning inputs](../approvals/managed-extraction-planning.md) for SPEC, conformance, UX-011, and UX-012. Apply the [managed runtime](../adr/adr-0022-managed-codex-extraction.md), [repository analysis decision](../adr/adr-0023-repository-index-and-semantic-extraction.md), and applicable adopted engineering standards. [Standards adoption](../../AGENTS.md#engineering-standards)
- Use the [Full Repository story](../design/prototypes/canvas-storybook/src/NarysRepositoryExtraction.stories.tsx) as a navigation reference. Render onboarding progress, partial coverage, failure details, and retry in Storybook before integrating those production states. Validate keyboard access and status announcements in the workspace.

## Scope

| Capability | SPEC and CONF allocation | Observable result |
|---|---|---|
| Connect and index a repository | SPEC-001, SPEC-004, SPEC-017, SPEC-024, SPEC-025. CONF-001, CONF-002, CONF-012, CONF-015, CONF-016. | An eligible maintainer connects a public or private repository and tracked branch. At the pinned revision, Files matches the tracked tree. Project discovery and TypeScript indexing identify supported scopes and coverage gaps. |
| Extract and publish the map | SPEC-016, SPEC-020, SPEC-021, SPEC-026, SPEC-027. CONF-001, CONF-011, CONF-016 through CONF-018. | The OpenAI TypeScript SDK and managed Codex are the sole extraction route. The worker validates the ontology selection and admits only checked fragments. The first map becomes available with explicit gaps when the initial pass has outcomes for its scopes. |
| Inspect gaps and recover failed work | SPEC-013, SPEC-018, SPEC-019, SPEC-022, SPEC-028 through SPEC-030. CONF-007, CONF-013, CONF-014, CONF-017, CONF-020. | A signed-in engineer can inspect the reason and revision. A maintainer can retry the failed scope at that commit while the verified graph stays usable. Manual and automatic recovery share outstanding work. |
| Explain a landed integration | SPEC-005 through SPEC-012, SPEC-021, SPEC-023, SPEC-026. CONF-003 through CONF-006, CONF-008, CONF-014, CONF-018, CONF-019. | GitHub webhooks and periodic history reconciliation lead to one published effect per integration. The engineer can compare source-supported changes at both revisions. The map advances only when Narys can establish a coherent update. |

**Deferred.** Public website rollout, Python indexing, CI artifact ingestion, large-repository performance qualification, and manual map editing. Keep the existing guest disclosure and withdrawal guarantees in force.

## User and operational flow

1. Connect the repository and tracked branch. Leave the workspace during indexing and managed analysis.
2. Return to Files and Components at the pinned revision. Expand a workflow and open its evidence. Inspect any coverage gaps and retry eligible failed work as a maintainer.
3. Follow a landed integration in Recent merges. Explain the changed behavior and open the source at both revisions. Keep the selected comparison during subsequent recovery.

## Integrated acceptance

| ID | Scenario | Evidence |
|---|---|---|
| AC-01 | Connect a clean local workspace at the verified before revision of Narys #5. Run the normal managed path and follow a cross-file workflow. Replay the recorded integration through the application intake and reopen the workspace. | Retain the checked inventory and graph at the correct revisions. Explain how the `idle` path reaches merge analysis after the change and how the `processed` path returns early. Open decisive pinned source. [Reference revisions and expected behavior](../research/2026-11-29-pinned-merge-view-feasibility.md#what-the-current-pipeline-can-already-establish) |
| AC-02 | With a scope timed out and other findings admitted, inspect coverage and retry while automatic recovery is due. Interrupt publication and replay the result. | Preserve verified findings, show a readable reason and revision, converge on one retry, and deny unauthorized retry. Verify that late results preserve newer current maps and earlier pinned evidence. |
| AC-03 | In another pinned TypeScript repository with a different supported framework, follow a supported workflow from entry point to its pinned evidence. Change a binding while leaving the caller unchanged. | Use the same repository connection and module selection path. Compare the affected workflow after an incremental update and a clean rebuild at the same revision. Check the supported and unresolved bindings against source. |

Revalidate [revision-bound disclosure](../verification/PROP-001-revision-bound-disclosure.md), [atomic publication](../verification/PROP-002-atomic-publication.md), and [contiguous advancement](../verification/PROP-003-contiguous-map-advancement.md) against the changed paths. Ask an engineer to identify the changed behavior and coverage limits and find supporting source without reading the full diff.

## Dependencies and release conditions

Use the existing workspace access, webhook, and evidence foundations from [the first operational slice](v1-first-operational-slice.md). Local integrated verification requires authorized repository access and a configured managed extraction environment. Review the rendered interaction and bind a compatible cutover baseline before dependent implementation. Apply the runtime switch in one release.

## Approval

Draft for exact scope and body review. The previous tracker epic is [closed](https://github.com/matejpalenik/narys/issues/1). This draft is a new delivery boundary for the cutover.
