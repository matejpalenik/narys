# PostgreSQL batching qualification

Frozen on 20 December 2026 against `e1ef146662a909ea0077ea1884b896b89739a6e8` before implementation. This is a private reader experiment. Keep the existing public policy, order, callers protocol, application UI and storage unchanged.

## Question

Can we group the independent key lookups of a projection without reading a repository-sized bucket, losing evidence, weakening access or moving cost outside the measurement? Compare the current one-key transport with bounded sets from the same authorized read. Keep single-key reads where dependencies require sequential discovery. No training from future requests or the oracle.

## Controls

Use the [same five pinned histories](../cross-repository/targets.txt), ten consecutive commits each. Hold admission constant for the transport comparison. Verify native builds, full controls, exact emitted JSON and evidence against the previous trial. Reuse its signed worker artifacts for early tests. Also repeat both worker builds and full producer controls from the local mirrors. Static extraction only. Use separate disposable PostgreSQL databases, the existing visitor roles, historical seals and restart checks. No external service, repository-specific paths, hosted inference or production changes.

Keep the [original qualification](../independent/PLAN.md) and [caller windows](../callers/PLAN.md) as separate gates. Re-run two fresh sessions per database, including every page and cited source. Require zero changes in all successful responses, scope and ordered keys, caller bindings, supports, qualifiers, aliases, evidence and refusals. Unpaged refusals remain visible. Check duplicates, missing rows, wrong or corrupt keys, failed reads, stale scopes and revocation. Require exact authorized historical membership through the signed roots and original key and type verification. Reject any stale data or cross-workspace result.

## Network and budgets

Use real loopback PostgreSQL over a private TCP relay, delaying the server response stream by a configurable round trip. Preserve packet order and backpressure. Calibrate with a query on the same connection. No claim about a specific provider. Model a nearby database with 2 ms added RTT and test 8 ms and 25 ms as slower links. Report measured calibration, setup and tails, including failures. Do not equate delayed round trips with congestion, cold cloud compute, TLS handshakes or a production load test.

- At 2 ms replay the original workspace questions on all 50 pins in both arms. Include first caller windows on all pins. At 8 and 25 ms repeat overview, first module page and first and resumed caller windows at the first and last pins of each history. Repeat for warm observations. Use fresh clients by arm and history. Change the order of the arms across histories. Use the same control and budgets in both arms. Keep complete source rechecks and exhaustive caller reconstruction on both local publications. Distinguish the latency sample from the local exhaustive replay.
- Charge authorization, exact snapshot checks, all SQL fetches, proof decoding and response production. Preserve the existing per-request limits of 400 statements, 24,000 rows, 24 MiB charged bytes, 48,000 items, 10 seconds, 8,192 decoded blocks and 128 MiB decoded. Limit each physical read to 32 distinct keys and a bounded byte budget. Bound planning and caches to one authorized request. Retain the single analysis worker budget, at most one network client per history at once, and stop if resources are unavailable.
- Measure physical queries, fetched rows, bytes and response latency separately. Compare the same query coordinates and independently verified outputs. Require fewer physical database exchanges and lower p95 at 2 ms on the successfully paired read workload, no new refusals and no increase to durable payload. Check the existing proposed interactive targets of p95 within 200 ms and p99 within 500 ms separately. A measured improvement does not imply the targets passed. Preserve attempted runs and counterexamples. A new correctness failure disqualifies the candidate.
