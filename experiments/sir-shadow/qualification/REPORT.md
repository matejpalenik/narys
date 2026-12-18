# Narys shadow qualification • 18 December 2026

**NO-GO for replacing the primary architecture. Continue the compact storage experiment.** There is real evidence of a large representation saving. There are also reproducible examples of rejected valid data, an unsound reuse decision, a reader exceeding its budget, oversized owners failing, and an incomplete snapshot passing a naive publication check. There is no 10-million-line semantic qualification.

The most useful next investment is a **private compact read replica of already admitted snapshots**, keeping the authoritative producer, evidence, identities, access checks and head unchanged. Require exact answers for supported scopes. In parallel, move change detection ahead of the compiler and establish a sound way to certify the changed dependency closure. A storage engine swap cannot remove this work.

[Design and complexity](DESIGN.md) · [Frozen plan](PLAN.md) · [Reproduction and failed attempts](REPRODUCE.md) · [Measured summary](evidence/verified.json) · [Capacity assumptions](evidence/capacity.json)

## Decision by subsystem

| Subsystem | Recommendation | Reason |
|---|---|---|
| Existing canonical verification, authorized v1 API and fallback | Ready for production integration as retained controls | Keep the current authority. No newly built replacement passes all release gates. |
| Compressed typed content, local references and persistent directories | Promising but requiring further qualification | Ordered equivalence on four pins. An additional SQLite identity grammar was missing. Model and dependency coverage is incomplete. |
| Current catalog reader A | Rejected | Scans the catalog and fails the unchanged reader budget from 10,000 synthetic modules. It also exceeds the physical statement budget on this PostgreSQL adapter at 435. |
| Public-order B | Promising but requiring further qualification for compatibility | Existing v1 order and two real browser runs work. Rekeying every revision makes B unsuitable as the sole long-term index. |
| Stable-order C | Promising but requiring further qualification | Bounded module traversal and history sharing. Requires versioned order, compatibility service and durable cursor or locator policy. |
| Body replay, transport and backpressure | Promising but requiring further qualification | The tested contextless profile skips all bodies for identical inputs. Changed files still force widespread replay. |
| Planner, large-owner handling and multiworker merge | Requires architectural redesign | Global compiler and resolution barriers, repeated digest visits, 65,536-entry owner cap, serial writer and no speedup beyond two workers in this batch. |
| Admission as a repeatable reference | Promising but requiring further qualification | Useful second implementation for deterministic claims. No general cross-revision proof. |
| Shadow admission as the only authority and current private alias as a public ID | Rejected | Full derivation remains required, the alias differs from the public digest and unsupported contributions are material. |
| PostgreSQL release, retention, authorization and recovery | Requires architectural redesign | Original harness passed the wrong membership. The corrected harness checks every member, uses a single test domain and does not prove distributed recovery. |
| Actual frontend over a private adapter | Promising but requiring further qualification | The signed-in app exercised the real endpoint and projection code with an intercepted transport. The server composition, remote latency and complete ACL lifecycle remain open. |

## Baseline and controls

Checkout `a3aca3adc0c8475eb7e692281d86e4ff7a9de7fc` on `feat/evidence-backed-architectural-discovery`, 119 pre-existing modified or untracked paths, no staged changes. The implementation is dirty and the analyzed revisions are Git objects. [Checksums](evidence/controls.txt) passed for the six specified studies, nine preceding main experiments and the current producer, projection and implementation manifests. The most recent relevant baselines in the supplied roots were native admission and shared record directories. Work is isolated under `qualification/`. No change to production, previous studies, access or published state.

The main writer already shares record text and directory pages and the main worker already reuses eligible body, schema, graph, query and shape work. In the retained graph test, three updates through admission took 154.91 s. The last update sent 6,132 of 3,409,492 instance triples but still took 51.17 s. It retained the entire validation graph and compared every subject. The corresponding historical publication test still added about 1.052 GB on the unchanged selected tree.

| Four revisions, decimal units | Retained | WAL | What this includes |
|---|---:|---:|---|
| Earlier full PostgreSQL writer | 14.727 GB | 24.866 GB | Prior full publication control |
| Main shared directory writer | 4.534 GB | 11.006 GB | 646.18 s for complete publication including stored readback and verification |
| Signed native SQLite archive | 54.542 MB | — | Retained compact data, lookup blocks and native grants. Excludes input artifacts, scratch and compatibility caches. |
| New compact PostgreSQL harness | 76.005 MB | 100.049 MB | Seven test relations including indexes and TOAST. Existing validated data imported. Includes fault operations in WAL. |
| Public module btree, extra | 0.418 MB | 0.530 MB | 4 × 435 rows. Other public-ID reverse mappings excluded. |

The first storage ratio is **83.1×** between the main directory writer and the signed local archive. About **59.7×** separates the main writer and the smaller test database before the optional btree. These are footprint comparisons across different guarantees. No production speedup or equivalent all-in database cost follows. [Crosswalk](evidence/comparison.json) matches every main historical public snapshot to the full reference by actual draft.4 digest. The shadow's separate alias is used on both sides of the reader comparison.

## A • Navigation

[Generated measurements](evidence/a.jsonl) used one catalog block per synthetic module, a 12-item page, the actual engine and generated minimal source/provenance responses. A invokes the retained catalog. B uses the v1 engine. C is a versioned private order fork. The first page in A counts block misses after the manifest read. At 435 the total is 453. At 4,350 it is 4,631 in this independent layout. Failed A attempts stopped on the 8,193rd fetch. No cap was raised.

| Modules | A first, excluding manifest | B first | C first | B new pages on revision only | C new pages | C rename |
|---:|---:|---:|---:|---:|---:|---:|
| 435 | 452 | 2 | 2 | 17 | 0 | 3 |
| 1,000 | 1,017 | 2 | 2 | 17 | 0 | 2 |
| 4,350 | 4,630 | 3 | 3 | 273 | 0 | 5 |
| 10,000 | limit | 3 | 3 | 273 | 0 | 5 |
| 17,000 | limit | 3 | 3 | 273 | 0 | 5 |
| 50,000 | limit | 5 | 4 | 4,369 | 0 | 7 |
| 100,000 | limit | 4 | 4 | 4,369 | 0 | 7 |

- B and C matched independently sorted IDs and file locations through every page, middle, last, resume, prior roots and clean rename rebuilds. Tests rejected stale and altered cursors and foreign orders. Seven new blocks on the 50k rename reflects the actual shared prefix in this run. Both indexes had 336 seeded point probes. C requires a locator and rejects a wrong one. B here is a **module** lookup. Neither is a general public reverse index.
- At 100k, B preparation took 196 ms and C 271 ms, before serving. Rekeying B added 4.49 MB. On the [four genuine pins](evidence/pins-repeat.jsonl) index preparation read 1,216 blocks per pin, even with zero new stable pages. All 435 modules per pin matched. B matched 16 retained full page digests. C changed order and preserved the public record set. Locations were present. Other scopes retain their original ordering.
- `reference/routes.cjs` still reconstructs whole catalogs, order ranks and high-degree neighborhoods. Catalog retention cuts off above 16,384 entries. We did not remove the cap to measure a 17k second page. The simultaneous prefix lanes deactivated at insertion 786,431. The separate [bare-ID fallback](reference/public-ids.cjs) can rebuild a larger map by scanning all addresses. The four real maps took 1.64–1.65 s each and 5.45–5.48 MB of arrays. They are excluded from fast page latencies.
- [308 direct requests](evidence/real.jsonl) matched full response digests, logical work charges and traces including negative outcomes. [78 inspector selections](evidence/inspect.jsonl) matched, 57 verified and 21 unavailable. [80 extra comparisons](evidence/oracle.jsonl) matched fresh full extraction across 32 branches, 32 workflow queries and 16 caller queries. All 32 workflow samples had zero positive SQL effects, which prompted a new control.
- **Counterexample.** The current compact writer rejects a valid, source-backed SQLite read and update. The generic occurrence encoder looks for an ID at slot zero, where a SQL target reference stores its type name. A [typed alternative](prototype/variant.cjs) in a private copy fixes five tuple layouts. Full and compact admission then produced the same assembly and [one read plus one write](evidence/effects.jsonl). With `total=total+1`, both omit the write. That original failure is preserved [here](evidence/effects-arithmetic.jsonl). The current SQLite parser supports a narrower value grammar. Equal answers can both be incomplete.

| Elapsed ms, nearest rank | n | p50 | p95 | p99 |
|---|---:|---:|---:|---:|
| Synthetic A, successful cold opens only | 9 | 67.96 | 634.67 | 634.67 |
| Synthetic B, cold opens | 21 | 3.75 | 533.35 | 537.61 |
| Synthetic C, cold opens | 21 | 3.89 | 526.96 | 536.22 |
| Synthetic B, warm first page | 21 | 3.34 | 6.39 | 25.50 |
| Synthetic C, warm first page | 21 | 3.45 | 7.94 | 23.99 |
| Real B, reopen per page | 220 | 10.22 | 17.80 | 24.04 |
| Real C, reopen per page | 220 | 10.18 | 15.35 | 18.66 |

The real pages used up to three ordered index reads, **132 and 129 total block reads** respectively including evidence and binding. Small samples mix first-use initialization and warm runtime. Fresh application readers share operating system caches. The engine is imported before timing. A runs first and B can benefit from its initialization. The first real B and C maxima exceeded 700 ms in this repeat. The cold latency gate is open. A low block count does not guarantee low latency.

## B • Work avoided before events

The [planner](prototype/scheduler.cjs) fingerprints selected bytes, inventory, roots, producer, TypeScript, policy and dependency versions. It compares complete manifests, guarding absent paths. It reuses body syntax only through the worker's existing cache, rebinds symbols against the current program and explicitly declines custom project input. It has no complete per-symbol reverse dependency index. It avoids analysis entirely on an identical tested contextless input. It does not grant admission.

| Revision | New / replayed bodies | Programs / parses / digest visits | Records emitted | Event MB | Content / index blocks added | Two runs, seconds |
|---|---:|---:|---:|---:|---:|---:|
| 4c7f0ab | 7,194 / 0 | 21 / 3,450 / 2,370 | 491,658 | 413.55 | 28,641 / 4,535 | 29.72 / 35.48 |
| 0355fa0 | 634 / 6,581 | 21 / 3,450 / 2,370 | 493,225 | 338.09 | 3,796 / 379 | 32.87 / 37.87 |
| 521ffd9 | 216 / 7,005 | 21 / 3,450 / 2,370 | 493,944 | 332.47 | 1,829 / 118 | 36.42 / 42.81 |
| a3aca3a | 0 / 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 | 0.0055 / 0.0064 |

[First](evidence/history.jsonl) and [second](evidence/history-repeat.jsonl) runs reproduced all four native content and index roots. The original unchanged pass visited 7,221 bodies and sent about 416 MB. The new pass wrote a 512-byte private staging receipt. Input acquisition was timed separately, 47 ms on the last repeat. Signing and validating a new public revision are outside these times. The 44.3 MB replay cache is disposable. Keeping copies per revision would erase the storage advantage.

[15 generated controls](evidence/b-repeat.jsonl) matched fresh complete candidates and assembly IDs. Comments, local expressions, signatures and a shared interface each rebuilt one body and replayed 16. Introducing a missing module rebuilt one and replayed 17. Renaming, deletion, retargeting imports and config changes recomputed the current program. Dependency and producer changes rebuilt all 18. The shared type change tested one contract with 12 consumers. It does not establish a general inferred-type invalidator. Policy-only switches dirty separate model and validation scopes. Model metadata in that sequence is synthetic. [Matching and conflicting proposals](evidence/support.jsonl) were also tested through the real fact reconciler.

**Unsafe reuse found.** A new revision with identical selected bytes and two compiler contexts changed both context IDs, call sites and target bindings. Rebinding only the receipt [failed](evidence/context-first.jsonl). The [fallback](evidence/context-final.jsonl) reanalyzes this case. This is a conservative repair for the observed failure, with no universal reuse proof.

## C • Admission

The full reference and the candidate agreed on [111 cases](evidence/c.jsonl), six accepted and 105 rejected, including 90 seeded mutations. We rehashed mutated payloads. Missing evidence, references, polarity, fallthrough, provenance, cycles crossing owners, duplicate owners, absent matches, stale receipts, lost completeness, omitted partitions, changed policy and corrupt index cases failed closed. Some failed an earlier conjunct, so this is not isolated proof of each rule. Both arms share official validators and a coverage precheck.

The candidate saves exact positive results in one process. It also caches immutable Ajv record and UTF-8 checks. Rechecking an exact retry took 0.53–0.60 ms against 2.21–2.36 s cold. Across this deliberately mixed workload the full arm took 14.97 s and the candidate 11.26 s. Six versus four Jena invocations. A valid edit still took **2.97 s** versus 2.41 s cold. On any non-exact candidate the mandatory global verifier still runs unless a prior condition rejected it. Reading the full cache key remains linear. [Actual Jena shape changes](evidence/rules.jsonl) rejected the unchanged RDF after changing the rule and safely reused the previous successful rule on restoration.

The four retained independent native gates took 315.7 s in total, including 137.0 s of ontology work. Cold and compact controls agree on the ordered digests for **all seven collections**, v1 assemblies, triple counts, 695,555 verified spans and 383,760 retained excerpts across the four revisions. The current native gate assumes one deterministic producer, no dependency revisions and generated local support. It rejects a second run and another origin. Main's separate retained mixed replay had nine bound and 32 withheld findings. No successful mixed native admission, distributed receipt or universal absence proof has been demonstrated.

[Continue to scale, recovery and migration](OPERATIONS.md)
