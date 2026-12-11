# Pinned examples for Background Work and Events

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 7 release candidate for CQ-033 through CQ-036. The fixtures describe possible behavior from pinned source. Inputs such as `authored-workspace`, delivery `d-1`, times, attempt numbers and `authored-rev-a` through `authored-rev-d` are authored scenario values. The code used as evidence has its own repository and commit. [Source evidence index](fixtures/representative/source-evidence.json) · [Approved questions](development.md#competency-questions)

## Narys

The [complete graph](fixtures/representative/narys.ttl) uses Narys at `f262cd016389982f9e8426c2d16a8650f1e5fce7`. The two discovery paths represent independent authored scans. The receipt path uses an original delivery and redelivery for one receipt. The scheduled path is due without a pending receipt. Each path names its own scan, interval and follow-on analysis.

| Question | Expected answer and control |
|---|---|
| CQ-033 · Setup and handoff | Successful setup can save the configuration, grant and one due starting-map job in one transaction. Query the exact workspace, repository, path, initial revision and `AnalysisWorker.runDueWork` binding. The [denial and conflict control](fixtures/representative/narys-refused.ttl) cites both early-return paths. Its asserted data has no new admission. |
| CQ-034 · Claim and retry | Due queued or retry work and running work with an expired lease can each become eligible. The graph gives one starting-map item a failed attempt, a stale attempt and a valid replacement with distinct leases. Source supports requeue after failure only while the attempt still owns the active lease. With the authored clock at `100000 ms` and merge attempt at six, the capped next eligible time is `400000 ms`. The [control](fixtures/representative/narys-refused.ttl) includes an existing queue item before its due time. |
| CQ-035 · Wake-up and discovery | One receipt accepts the two transmissions under the workspace and delivery key. The pending receipt and due schedule can independently make discovery eligible. Each scan owns a lease and traces the actual default branch and frontier. The scan output and the recorded admission refer to the same before/after interval, which can later be claimed for its own attempt. |
| CQ-036 · Output and publication | Starting-map publication and job completion commit under the active lease and workspace version, repository, path and revision guards. An incomplete checked comparison can be retained while its interval is scheduled for retry. The reader can include it if the comparison meets the listing filters for the workspace. The complete comparison case adds map advancement after the current predecessor, checked revision and continuity conditions hold. A stale attempt records refusal for the selected path. |

The [Narys withheld-evidence graph](fixtures/representative/narys-unresolved.ttl) preserves the setup and input scope without the concrete worker binding. It retains a separate receipt and eligible scan without a matched discovery result. An independently known interval has a checked output and a publication gap. The fixture withholds the writer span for that output.

## PostHog portability

The [PostHog graph](fixtures/representative/posthog.ttl) uses commit `b177f55cc7715a5248a55a989a2032b16d49754b`. When the patch is active, the workflow can schedule the event-property cleanup activity with team inputs and the configured retry policy. The illustrative failed and retried attempts refer to the same scheduled item. The graphs use the same admission, binding and retry properties as Narys. Temporal manages the retry and activity dispatch. [Pinned schedule and settings](https://github.com/PostHog/posthog/blob/b177f55cc7715a5248a55a989a2032b16d49754b/posthog/temporal/delete_teams/workflows.py#L119-L126) · [Temporal activity retries](https://docs.temporal.io/encyclopedia/retry-policies#activity-execution)

The [PostHog withheld-evidence graph](fixtures/representative/posthog-unresolved.ttl) keeps the scheduling call, written input and policy with an unresolved handler attachment. It uses no application-owned lease, database job, HTTP operation or Narys publication type. The source index separates the application source spans from the Temporal documentation that explains scheduler semantics.

## Verify the candidate

Run the manifest using the commissioned toolchain on the command path.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/background_work_and_events/validation.json --stage 7
```

The manifest runs RDF, OWL 2 DL, HermiT and SHACL checks, the Stage 6 invalid controls, and 16 SPARQL ASK checks over asserted data. Shared admission and retry queries run against both repositories. The shared admission query expects no binding match in either withheld graph. The additional evidence check compares each fixture coordinate to its indexed revision and excerpt digest. The verification covers the selected source paths and authored scenarios. Extractor accuracy and deployed outcomes require independent evidence.
