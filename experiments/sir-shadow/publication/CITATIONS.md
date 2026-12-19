# Historical source status check

The first historical replay completed the oldest snapshot. On the second snapshot, both arms returned the same source response, then the harness stopped at `journey.cjs` line 179 (digest `bb6feceb2c03755f428db9a413337986ef7e19abda3dfa55656d2e810baf09b6`). Its two-status assertion rejected the answer. That first failure log does not distinguish an integrity failure from the wire's excerpt limit. Keep the completed prefix for comparison.

Freeze the following test before repeating. The existing scoped wire can replace an excerpt that exceeds its schema maximum with `too-large`. Accept this status only if no excerpt was disclosed and a separate read of the original source verifies file hash, span bounds and a decoded Unicode length strictly above the actual schema limit. Count it separately. Require a verified exact excerpt in every revision. Reject integrity failures, unknown statuses and any disagreement. Retain all original controls, workloads and resource limits.

Repeat from the first revision against the same published primary with a fresh compact directory. The old primary registration for the first revision can make registration idempotent on replay. Keep the two latency samples per revision as separate observations without claiming cold file caches.
