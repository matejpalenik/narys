# Public reference lookup experiment

Frozen before implementation against `c5f9d5b218c5ccc73dd175e196fccb5fbdb9118d`. This is a technical design and application verification experiment. Keep the primary authoritative. No promotion, change to public IDs, policy, frontend, schema, published migrations or production reader is authorized.

## Question

How many existing requests really need an independent copy of the complete public-ID index? Can a private replica avoid allocating new lookup data for identical selected content while still supporting useful v1 navigation? An exact refusal or primary fallback counts separately from a successful replica read.

## Alternatives

- A. Replay the [existing 224-row directory](../replica/README.md) with its complete point map and v1 order. Its primary is the independently admitted in-memory reader. Compare the public responses separately.
- B. Keep only the v1 module and boundary directory. Compare request-local resolution with a cache of at most 128 validated addresses per authorized session. Learn only from earlier matched responses, never from test targets or the primary answer. A lost session, a missing address or an arbitrary association can require the original primary answer.
- C. Use the existing primary order and record positions, with one translation interval per compact shard. Verify correspondence against the actual `PostgresSirDirectory.bind` position of every record in the admitted primary. Reject a gap, overlap, reordering or offset mismatch. Persist versioned content-addressed intervals and a fixed-size binding. A second pin with the same geometry should share every interval block. Use a disposable PostgreSQL table with the primary lookup columns and indexes to measure bounded keyset and point reads. Count the cost of this dependency independently. This is a model of the primary lookup surface. It cannot establish full publication, authorization, latency or storage savings for the production database.

All candidates keep the signed compact grant, ordered semantic fingerprints, release, exact evidence check and full native admission. Check authorization at opening and before return. Positions have no authority. Resolve each candidate against the bound compact data and compare the entire public ID. Withhold mismatches and corrupt bindings. Never treat a missing locator as proof of absence. A primary refusal stops before any replica query. No per-request whole-map build or unbounded catalog fallback.

## Inputs and checks

Use the [existing workload](../replica/compare.cjs), the three generated TypeScript revisions, then the same four historical pins in reverse order. Include all pages and inspectors, callers, branch and workflow reads, provenance and invalid requests. Add a linked journey from visible module results to structure, a reachable callable and body where available. Exercise a fresh address, a successful follow-up, cold reopen, eviction, stale/foreign scope, a wrong or missing position, an invalid continuation, permission loss, budget exhaustion and divergence. Reuse earlier controls. Generate additional uneven shard sizes, interleaved members, padding and page boundaries. Compare the translator with direct expected positions. Preserve counterexamples.

## Budget and verdict

Keep the previous 400-statement, 24,000-row, 24 MiB logical payload, 48,000-item, 10 s, 8,192-block and 128 MiB decoded limits. Count physical block loads and PostgreSQL statements, returned rows and logical row bytes. One local worker. Use a new connection and private PostgreSQL tables per pin, a 7,850 MiB Node heap, the existing pinned Jena environment and a 12 GiB scratch budget. No model calls. Compare paired runs on the same host. Open fresh replica readers and repeat the same requests, report p50, p95 and p99 separately from preparation. Record controls, successes, fallbacks and reasons, measured file size, compressed additions and primary support costs. Do not equate the replay mix with product traffic.

Require all ready replica answers to match the primary exactly, all complete module pages, zero unexpected errors, no public alias, valid evidence, no increased limits and correct primary handling on every fallback. A smaller independent catalog must use under 10% of the earlier extra storage to be interesting. The shared-position experiment must reuse all translation blocks for unchanged geometry and match every ordinary supported single-record and module-page request. Require local module p95 below 150 ms for further testing. Any uncovered path, incomplete grant or unverified production property remains explicit. Accept only further qualification, never production cutover.
