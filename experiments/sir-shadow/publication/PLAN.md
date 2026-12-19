# Testing shared record positions in published snapshots

Frozen against `db16ddfdb61a71796eb108a9cb91951eae9d193e`. Private experiment only. No change to production, contracts, grants or admission. No real credentials, remote models or new repositories.

## Hypothesis

The compact replica can consume positions from the actual publication writer without an additional PostgreSQL index or durable write. A wrong binding, a stale authorized answer, a hidden refusal, a missing or misordered page, excessive lookup work or a full snapshot on the read path rules out integration.

## Experiment

Use the repository migrations, separate scoped logins and a disposable PostgreSQL 19 cluster with pgvector, full durability and 512 MiB shared buffers. Publish the three generated revisions and four authorized historical inputs in commit order. Keep the existing primary and independent full admission. Compare the public IDs, inventories and module order from [the earlier trial](../locators/README.md).

Observe the real `PostgresSirDirectory.bind` only in the isolated writer process during `PostgresSirStore.publish`. Preserve its return value. Collect offsets in memory. Release only after commit, exact seal and independent checks against every stored record. Count scratch, PostgreSQL footprint including indexes, WAL and elapsed phases separately. The earlier uninstrumented publication is historical context. Timing differences cannot establish observer overhead.

Run primary-only and paired reads using the scoped application reader and Projection Engine. Exercise every module page, continuations, linked steps, ordinary and absent lookups and evidence where supported. Reopen older snapshots after head movement. Use the actual application service for origin checks and permission loss with local external access doubles. Only a primary answer can reach the caller. Distinguish fallback, denial and unavailable results. Include a wrong offset, a foreign target, a stale cursor, a missing position, an interrupted publication, duplicate work and lost permission.

## Budget and verdict

One writer. Keep the 7,850 MiB Node heap, pinned Jena options, 24 GiB scratch budget, existing 400 statements, 24,000 rows, 24 MiB logical payload, 48,000 items, 10 s and compact 8,192-block and 128 MiB limits. Charge additional SQL. Report combined cost as well as each arm. Measure full verification outside bounded requests. No full reconstruction in the reader.

Run two passes with fresh request state. Separate first and repeat timings. Use nearest-rank p50/p95/p99 without a filesystem cache flush claim. Require module p95 below 150 ms locally, complete exact module and reachable linked answers, verified source equality, zero incorrect disclosures, no new translation blocks for identical layout and no full scan in tested point and page plans. A combined budget or latency miss blocks inline dual execution. Preserve failures and distinguish local observations from production guarantees. No result authorizes promotion, proves production authorization, certifies 10M lines or establishes a formal property.
