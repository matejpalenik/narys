# Capacity, failure tests and migration

[Return to decision](REPORT.md) · [Design](DESIGN.md) · [Evidence checks](evidence/verified.json)

## D • What actually scaled

One Apple M5 host, 24 GiB, Node 26.14.0, local files and PostgreSQL. No forced eviction of OS caches. Measurements include raw, sometimes noisy trials. Worker slots refer to Node threads. Database and JVM memory are separate unless stated. A local run does not establish a fleet's network or aggregate memory requirements.

### Semantic writer

The [single-project ladder](evidence/shapes.jsonl) and [larger runs](evidence/big.jsonl) emit real TypeScript analysis into the compact data and lookup store. Each ordinary file has 100 small similar functions. RSS covers the process and its threads. Scratch is the maximum sampled at writer checkpoints including the journal, which can miss transient peaks. These are one-off stress runs with no admission or rendering. Generated code is unusually repetitive.

| Physical lines | Bodies | Records | Wall s | CPU s | Max RSS GiB | Event GB | Scratch GB | SQLite MB |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100,000 | 10,000 | 510,201 | 18.14 | 27.1 | 1.06 | 0.53 | 0.217 | 16.11 |
| 500,000 | 50,000 | 2,551,001 | 70.30 | 96.2 | 1.81 | 2.63 | 0.876 | 79.89 |
| 1,000,000 | 100,000 | 5,102,001 | 183.56 | 240.1 | 2.23 | 5.27 | 1.707 | 161.96 |
| 5,000,000 | Unrun | | | | | | | |
| 10,000,000 | Unrun | | | | | | | |

At the 1M rate, a 5M run would take about 918 s and a 10M run about 1,836 s. Both exceed the frozen 600 s local case limit. At 10M the sampled scratch estimate is 17.1 GB, over 12 GiB. Stopping at preflight preserves the limits. The 60-minute product target remains unverified. A full reference on these large inputs, aggregate JVM and database peak, distributed fault recovery and network traffic are unmeasured.

**Shape matters.** A 100k-line single file with many functions took 25.31 s and 39.47 MB. A single function of the same size failed with `owner workspace overflow` at the 65,536-entry bound in `reference/task.cjs`. This is a hard counterexample to transparent scaling. Smaller full comparisons passed for all six shapes at about 10k lines, including a large individual function. A 10-package sample with 20 inputs constructed 37 programs and visited 200 input digests. The overlapping 21-input case visited 210. Sharing an input index and making compiler boundaries explicit is necessary. A large shared declaration can still legitimately invalidate every dependent project.

[48,000 directed postings](evidence/fan.json) reduced to 42,000 distinct entries with one spill. [Tail joins](evidence/tail.json) resolved two deferred writes across 72 files. [Queue pressure](evidence/pressure.json) bounded pending frames, propagated cancellation and rejected ten invalid conditions. These component tests leave high-degree serving and large dependency cycles unqualified. The generated real compiler cycle has ten files. A metadata ring of 1,000 chunks does not test 1,000 compiler resolutions.

### Actual producer concurrency

[16 independent units](evidence/pool.jsonl), 6,250 lines each. Fresh process per configuration, two passes in opposite order. Each unit owns its SQLite output. The coordinator handles serial writes on its event loop. There is no shared global declaration resolver or distributed merge here. The exact ordered root list, 510,240 records, 10,000 bodies, 525,962,176 event bytes and 21,381,120 archive bytes matched across all eight trials.

| Worker slots | Wall s, first / second | Mean CPU s | Highest RSS GiB | Mean receive and write callbacks s |
|---:|---:|---:|---:|---:|
| 1 | 33.22 / 27.39 | 58.3 | 0.82 | 12.14 |
| 2 | 20.18 / 20.09 | 60.9 | 0.99 | 12.35 |
| 4 | 20.74 / 19.91 | 65.4 | 1.48 | 12.77 |
| 8 | 20.59 / 20.41 | 68.3 | 2.45 | 11.98 |

The best mean is 1.51× faster than one slot. The approximately 12 s spent in message handling and writes, plus scheduling, compiler and finalization work, limit concurrency. This is evidence against assuming linear speedup. It does not isolate a single cause.

### Source generation and metadata only

[40 configurations](evidence/ladder.jsonl) generated six profiles per run. Each profile has the indicated line count in 10k chunks, which are hashed and compressed. The writer stores chunk descriptors, small illustrative claim metadata and digests, discarding the compressed text. The profiles cover project, packages, shared target, generated declarations, ring and context labels. Every corresponding descriptor root matched across workers. Times are mean ms for **all six profiles combined**. They cannot be used as semantic throughput.

| Per profile | 1 slot | 2 slots | 4 slots | 8 slots |
|---:|---:|---:|---:|---:|
| 100k | 44 | 34 | 31 | 37 |
| 500k | 141 | 89 | 69 | 65 |
| 1M | 305 | 189 | 138 | 103 |
| 5M | 1,167 | 701 | 505 | 351 |
| 10M | 2,159 | 1,347 | 1,003 | 658 |

### Real source and retention

[Three public source releases](evidence/external.jsonl) used one filename eligibility policy for TypeScript, package and compiler inputs. No dependencies installed or source executed from them. Every full candidate object and assembly ID matched compact restoration. This tests deterministic fidelity. There was no hosted analysis, live installation, combined dependency acquisition or publication of these repositories.

| Source | Selected inputs | TS lines | Modules | Gaps | Writer s | SQLite MB |
|---|---:|---:|---:|---:|---:|---:|
| Redux v5.0.1 | 72 | 5,271 | 51 | 387 | 2.09 | 1.69 |
| Zustand v5.0.5 | 38 | 8,164 | 32 | 808 | 2.77 | 2.54 |
| Zod v3.24.2 | 176 | 31,581 | 85 | 2,629 | 4.46 | 7.41 |
| Narys a3aca3a | 542 | 102,066 | 435 | See retained coverage | Four-commit test | See [report](REPORT.md) |

[History](evidence/long.jsonl) used checkpoints after 10, 100 and 1,000 pins with repeat runs, fresh root comparisons and 3,072 random lookups after reopen. For 435 unchanged modules, B rewrote 16,983 blocks and grew 23.216 MB after the first pin. C added **zero index blocks** at 435 and 50k modules. Both stable databases grew by 65,536 bytes including the small revision table. With one rename per revision C grew 3.654 MB at 435 and 5.767 MB at 50k. These are module directory histories only. The signed compact archive has a separate logical cost of 512 + 297 bytes per unchanged binding. Database pages, WAL, input history, public compatibility and audit events have additional costs. This supports O(1) additional **binding** space when all named roots remain reusable. It does not establish O(1) time, total database growth under public ordering or O(1) lifetime storage.

## E • Falsification and recovery

[Ten killed writer processes](evidence/crash.jsonl) cover plan, prefix, frames, suffix, members, joins, archive, indexes, receipt and closed. A prior pin was already present. The precommit attempts left no second visible receipt. After commit the complete pair existed. Reopen, integrity checks and necessary retries recovered the prior root and the clean current roots within 0.79 s. Every attempt remained unavailable without native admission. This exercise used local SQLite and a tiny two-revision job.

[Disposable PostgreSQL 19](prototype/db.sh) used loopback SCRAM, pgvector 0.8.7, fsync, full-page writes and synchronous commits. The loader verified 39,298 unique compressed blocks by decoding and hashing. Its reachability enumeration scans for hash-shaped references that exist in the source store. It is an exploratory closure, vulnerable to extra matches and unsuitable as an independent completeness authority. The held signed controls supplied known-good input.

- [Count-only publication failed](evidence/pg-original.jsonl). Omit the content root and substitute one real foreign block. Counts and individually valid checksums match. The function advanced the head inside a transaction, which was deliberately rolled back. This is a defect in the proposed laboratory publisher. It is not a finding about main's publisher.
- [The alternative](evidence/pg-pg.jsonl) checked an expected digest over a sorted set of keys prepared outside the database. It rejected substitution, omission, expired and superseded attempts, conflicts and out-of-order arrival. Two competing calls returned one advancement and one idempotent result. PostgreSQL backend termination covered staging, partial activation, before commit and garbage collection. The head recovered in 162 and 203 ms on two runs. Role checks blocked raw reads and revocation removed visibility. A damaged payload was withheld and restored. A reachable delete failed. Interrupted orphan collection rolled back and replayed once.
- Physical staging wrote 33,176 / 4,175 / 1,947 / 0 new blocks and **33,176 / 33,259 / 33,297 / 0 membership rows**. The first run's stages took 848 / 306 / 236 / 15 ms, excluding 1.53 s of initial preparation. The last stage grew one 8 KiB page and emitted 9,712 WAL bytes. Activation emitted another 512 WAL bytes and took 156 ms. The full digest and payload scan under the head lock is a global bottleneck. A typed, independently verified immutable closure and root-based retention protocol are needed.
- The controller is trusted. The disposable role uses `SET ROLE`, a single test permit and public schema views. It is not an adversarial multi-tenant isolation test. The tests did not simulate a malicious administrator, stolen lease authority, crash of the storage host, network partition, concurrent GC against new roots, worker death during Jena, true competing producers with conflicting manifests, stale dependency-origin grants or signed artifact restoration from backups. No HA or data-loss guarantee follows.

### Application boundary

[Primary tests](evidence/primary.txt) finished with 80 tests across ten files and four Chromium tests on the existing app. [Worker tests](evidence/worker.txt) finished with 100 tests across eleven files. Generated fixtures and repository selection controls were initially absent in the isolated copy. The first failures are retained.

The PostgreSQL bridge matched 32 engine responses per final run across four pins. It exercised 34 inspector selections, 25 verified and nine unavailable. The signed-in Next.js app used its real picker, setup, overview, module selection, Escape and pagination. A Playwright test route supplied real `SirReadEndpoint` → `SirWorkspaceReads` → `ArchitectureOverview` calls with a test access provider and PostgreSQL-backed compact block reads. Source files stayed pinned. A throwing full-reader stub caught any fallback. This measures application compatibility with a private alias and test transport. The grant provider and production database adapter were not integrated.

1. With no per-session locator, the [capability lookup failed with 404](evidence/ui-no-locators.jsonl). A pin-bound, 128-entry in-process locator cache fixed this journey. Restart, eviction or a bare URL still needs a compatible path.
2. With logical charges alone the pages rendered but used [552 and 547 PostgreSQL block requests](evidence/pg-ui.jsonl). Counting the real queries [failed the first module page with 422](evidence/pg-metered.jsonl) after 389 physical calls plus logical charges and reservations. The limit remained 400.
3. [Btree run one](evidence/pg-ordered-first.jsonl) and [run two](evidence/pg-ordered.jsonl) used the same existing budget. The first and second module pages used **104 and 99 physical queries**, 112 and 107 charged statements including logical work. Both showed the same selected module and 18 disjoint public IDs in the correct order. The endpoint denied a revoked test grant. Local module handler times were 24.5 / 23.3 ms and 20.9 / 20.9 ms. They exclude the test transport and painting. The test btree took 58–72 ms and 1,216 offline reads per revision to build. It remains outside the trusted release seal. A 2 ms serialized network round trip alone could add 208 ms to 104 calls. Batch payload reads before a hosted trial.

## Calculated capacity and cost

These are sensitivity calculations from [explicit inputs](prototype/capacity.cjs), with [numeric results](evidence/capacity.json). They are not measurements at 10M LOC or a Neon quote.

- Scale by 10,000,000 / 102,066 = 97.98. Same density yields 48.4M records, 1.89M associations, 287M supported facts, 334M triples and 17.1M spans. A repeated four-commit pattern suggests 5.34 GB SQLite, 7.45 GB test PostgreSQL or 444 GB main. Different coverage, duplication, statement size and change patterns can move these figures dramatically.
- Simply scaling the last measured changed Narys run gives 32.6 GB of events, 70 minutes of staging and 172 minutes for the last native gate separately. This rules out relying on optimistic writer-only math. A synthetic regular 1M slice gives a different extrapolation of 30.6 minutes for staging alone. Neither estimates a percentile. The all-ID cache alone could take about 512 MiB by density. The optional prefix capture stops much earlier.
- For a fixed 8-vCPU, 32-GiB job, hypothetical $0.05/vCPU-hour and $0.006/GiB-hour imply $0.592 per provisioned hour. The target one-hour cold compute would cost $0.59. No evidence that this allocation fits. Model work, database compute, traffic, WAL, replicas, backups, idle time, retries and support are excluded.

Assume 30 one-hour cold runs and 2,970 edits per month. Base storage 5.07 GB, $0.25/GB-month and linear growth. Retain every edit. Repeated cold builds are assumed to reuse identical stored content. Cost targets were proposed before the experiment, never approved as SLAs.

| Assumed edit time and new bytes | Monthly compute | Average storage charge | Combined |
|---|---:|---:|---:|
| 60 s and 1 MiB | $47.06 | $1.66 | $48.72 |
| 60 s and 10 MiB | $47.06 | $5.16 | $52.22 |
| 600 s and 10 MiB | $310.80 | $5.16 | $315.96 |
| 3,600 s and 100 MiB | $1,776.00 | $40.20 | $1,816.20 |

At the proposed $100/month ceiling, even zero storage or service overhead leaves about 168 seconds per edit. If each edit took one hour, this volume would require more than four continuously occupied job allocations on average. Incremental computation and validation dominate the business case.

## Promotion, migration and rollback

1. **Keep the authority unchanged.** No release today. Approve a versioned private encoding and correspondence specification first. Keep legacy draft.4 ID, v1 assembly, source checks and entitlement decisions authoritative. Pin a typed slot grammar for all registered producers and fail closed on unknown layouts.
2. **Shadow admitted data.** Derive a compact replica after successful admission. Read both stores under the same authorization. Compare full records, ordered supports, retained excerpts, limitations, negative results, map state and UI payloads. Keep divergence telemetry free of source. Never combine partial answers across pins. Quarantine a differing root.
3. **Prove serving.** Batch PG reads and keep existing v1 public order for compatibility. Seek a separate ADR-0032 decision for stable ordering and versioned cursors. Test old URLs after eviction, failover and restart. Include dependencies, hosted findings and multiple contexts. Require no unexpected reader-limit errors and cold and warm p95 ≤200 ms, p99 ≤500 ms under concurrency and realistic network budgets.
4. **Prove production.** Independently verify manifest closure and delta obligations. Require zero false acceptance in differential adversarial histories, unchanged staging under 5 s after verified inputs, routine edits under 60 s, whole-system 10M cold under 60 minutes and observed recovery under 60 s. Run real diverse large repositories with permission, distributed workers, full database and auth integration, backup restores and GC races. Measure aggregate cost against the agreed envelope. Require independent critical review and the normal release checks.
5. **Canary only after approval.** Switch reads by workspace and immutable pin, keep dual writes and old seals, and make the routing decision reversible. A mismatch, denial discrepancy, stalled map, missing evidence or sustained budget breach disables the compact route. Re-resolve the exact pin in the authorized old service. Reject incompatible cursors and restart on that pin. Preserve the failing root for investigation, allow no silent change of revision and defer any old-store deletion until separately approved and restoration is proven.

The next decision is whether to authorize a private replica trial with the current public identity. Changing primary admission or public ordering is a separate, later decision.
