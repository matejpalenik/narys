# Can compact reads reuse the published PostgreSQL directory?

**Keep the primary authoritative.** The previous [locator experiment](../locators/README.md) built a synthetic PostgreSQL table. This trial uses actual positions written by the current publisher, the existing indexes and the scoped application reader. The additional index we measure here translates a published position to a compact address. The primary still pays to keep each public ID.

[Frozen plan](PLAN.md) · [Failed latency check and repeat plan](REPLAY.md) · [Generated publication](results/check-writes.jsonl) · [Generated reads](results/check-reads.jsonl) · [Historical publication](results/history-writes.jsonl) · [Historical reads](results/history-reads.jsonl)

The 19 December 2026 run passed the local read gates. The final revision added **842 bytes** of compressed translator metadata and **1.053 GB** of primary storage. This rules out constant additional storage for the combined system. Keep the **NO-GO** for primary promotion.

## What crossed the publication boundary

1. The controller runs TypeScript extraction and native admission with the existing schema, Jena, pinned inputs and independent [full result](../replica/oracle.cjs). Scope is draft.4, one repository, one producer run and no analysis contexts. The controller checks all seven ordered semantic collections and every retained excerpt against the signed archive. Unsupported inputs stay on the primary.
2. In a disposable cluster the [writer](writer.cjs) uses a separate login and the real store. An isolated [observer](capture.cjs) records the value already returned by each directory binding and restores the original method on exit. The array costs eight bytes per record. The observer never writes to the database. A second connection checks that the active snapshot stays put and the pending one stays hidden at both checkpoints.
3. After commit, the auditor checks the exact seal, record count and every public ID and position against PostgreSQL in batches of 8,192. Private offset files let the separate controller repeat the comparison against the same publication. They are disposable linear scratch. They have no authority to open a snapshot.
4. The [controller](read.cjs) independently repeats full admission for each pin. Preparation verifies public identities, evidence and position ranges before it commits a compact address table. The current directory pads groups to 128 records. A mismatched layout stops the experiment. A real integration would need a versioned layout contract or an equally strict runtime check.
5. The [scoped service](service.cjs) calls the real application for overview, body, inspection and source. Lower-level engine queries use the application's exact-snapshot authorization. The shadow checks the primary's scene registration and never writes a second one. The [lookup](lookup.cjs) checks the seal inside a read-only repeatable-read transaction. The compact reader must reconstruct the requested public ID. Access is checked again after the comparison. The only possible delivered answer is the authorized primary's.
6. Each [journey](journey.cjs) visits the complete module catalog in pages of nine. It then samples visible callables from the first sixteen module entries, follows selected nodes and control-flow edges, and compares source bytes with the pinned file. Disclosure of a long excerpt must follow the [scoped wire contract](../../../packages/projection/contract/scoped/wire.ts). It also checks branch, workflow, caller and record operations. A bare association ID and an absent record require primary fallback. A miss cannot establish absence. A conflicting position quarantines the binding.

## Historical publication

All 1,972,771 observed positions agreed with the independent post-commit join. Before every commit the scoped reader saw the prior state at two checkpoints. The two latest inputs have identical selected bytes. Their distinct public identities still require per-revision rows in the primary.

| Commit    | Records | Retained excerpts | Admission, s | Publish, s | Audit, s | Primary GB | New GB | WAL GB |
| --------- | ------: | ----------------: | -----------: | ---------: | -------: | ---------: | -----: | -----: |
| `4c7f0ab` | 491,658 |            95,632 |        69.77 |     156.13 |     9.91 |       1.35 |   1.35 |   2.51 |
| `0355fa0` | 493,225 |            95,942 |        58.10 |     138.58 |    10.25 |       2.42 |   1.07 |   2.65 |
| `521ffd9` | 493,944 |            96,093 |        54.56 |     181.24 |    17.65 |       3.48 |   1.06 |   3.02 |
| `a3aca3a` | 493,944 |            96,093 |        99.89 |     230.61 |    16.97 |       4.54 |   1.05 |   2.95 |

The four measured publication windows total 706.57 s and 11.133 GB of WAL. Admission took 282.31 s and the audits took 54.78 s. The peak writer process used 5.45 GiB. Final SIR relations occupy 4,540,137,472 bytes. Indexes account for 2,383,839,232 bytes, including 1,358,233,600 on `sir_record` alone. The older directory study measured 4.534 GB, 11.006 GB of WAL and 646.2 s. Different host load and checkpoint timing limit comparisons.

The observer needs O(R) temporary memory for R records in a snapshot. All four offset files total 15,782,168 bytes. Auditing every position costs at least O(R) work. Full preparation still visits R records, A associations and retained evidence. Position translation uses binary search over file ranges. A point or ordered page uses the existing primary index followed by translation and compact block reads for the selected neighborhood. A completely new database that had to recreate the primary index would lose the storage advantage of sharing it.

## Historical reads after the last publication

All 435 module IDs per snapshot matched the independently recorded order in both passes. Across 392 pages, 24 bodies, 24 caller reads, 16 branch reads and the other operations, **686 of 702** comparisons matched exactly. The other 16 were deliberate fallbacks, eight for absent records and eight for bare association IDs. Neither is counted as a match. All 72 historical negative and recovery controls passed, including altered cursors and continuations used against another snapshot.

The archive comparison checked 383,760 retained excerpts. Of 34 interactive citations, 16 verified byte for byte, 16 were unavailable with external fetch disabled and two exceeded the wire limit. The [first historical attempt](results/history-prefix.jsonl) stopped on the second revision after both readers agreed but the test rejected the source status. The [replay check](CITATIONS.md) confirmed one long span on each pass through that revision. No excerpt escaped the limit. The oldest snapshot gave the same answers as before.

Each row covers one snapshot. Requests are per pass. The full oracle runs separately from translator preparation and application wire setup. Added bytes include the compressed manifest. File bytes cover the cumulative SQLite translator. Primary p95 shows first and repeat module reads. Paired timings are p50/p95/p99 in ms, 49 module pages per pass.

| Commit    | Requests | Oracle, s | Prepare, s | Setup, s | New data blocks | Added bytes | File bytes | Primary p95, ms |   Paired first, ms |  Paired repeat, ms |
| --------- | -------: | --------: | ---------: | -------: | --------------: | ----------: | ---------: | --------------: | -----------------: | -----------------: |
| `4c7f0ab` |       88 |     84.90 |      15.30 |     1.17 |               5 |      19,833 |     81,920 |     51.5 / 36.6 | 54.6 / 67.8 / 83.5 | 49.1 / 70.1 / 82.4 |
| `0355fa0` |       90 |     92.87 |      13.16 |     0.89 |               5 |      19,835 |    163,840 |     30.0 / 27.0 | 29.9 / 48.7 / 58.4 | 40.6 / 45.5 / 46.8 |
| `521ffd9` |       91 |     96.29 |      11.90 |     0.60 |               4 |      14,381 |    196,608 |     24.1 / 25.1 | 25.4 / 33.4 / 36.3 | 32.1 / 44.3 / 68.7 |
| `a3aca3a` |       82 |     71.49 |       9.96 |     0.66 |               0 |         842 |    196,608 |     27.4 / 15.9 | 25.5 / 31.1 / 39.7 | 19.8 / 27.9 / 43.1 |

The observer's additional module p95 ranged from 12.5 to 34.2 ms, timed within each pair. The highest combined charges were 146 statements, 6,493 rows, 10,071 items and 2,007,045 logical bytes. No request reached the combined caps. The compact maximum was 106 blocks and 1,225,543 decoded bytes. The controller process peaked at 5.68 GiB.

The 694 extra position queries returned 4,158 rows, 477,566 bytes as JSON. This count excludes transaction and seal checks, which are charged in the budgets. All 20 PostgreSQL plan samples used `sir_record_pkey` or `sir_record_kind_idx`. Point and page probes touched at most 15 shared buffers per request. Other plans and cardinalities remain unverified. Replays registered primary scenes against the same database. The repeated read windows added 40,960 bytes to SIR relations. The first snapshot's earlier registration can be reused.

## Generated failures and repeat

Three revisions cover a new snapshot, the same source under a different revision, and a local expression change. The first setup attempt stopped on a package export and was rerun with the actual directory source in the isolated writer. All three interrupted publications rolled back. Retry, duplicate delivery, altered capture, missing offsets, swapped positions, stale seals, permission loss and the remaining [controls](controls.cjs) ran against the isolated publication.

The [failed comparison](results/check-recompile.jsonl) recompiled four validators on each shadow request. Six module requests took 251–296 ms each. With [one wire per arm](results/check-wire.jsonl), the same requests took 18–37 ms. The [citation replay](CITATIONS.md) repeated these requests in 16–35 ms. Application setup remains separately timed. Each run made 246 comparisons over two passes per revision, with 234 exact matches and 12 explicit fallbacks. Of 36 source selections, 26 excerpts matched the file bytes. Ten returned unavailable in both arms. These tiny revisions exercise one module page each and cannot establish tail latency.

## Limits of this evidence

- The primary and observer run sequentially. The baseline alternates before and after the pair between passes. Every request starts with a fresh reader. File and database caches can remain warm. Reported p50, p95 and p99 are nearest ranks per pin and pass. The local target is a paired module p95 below 150 ms. One writer ran on the same host as some generated trials and regression checks.
- Each arm enforces its own read limits. Reported aggregate maxima sum the two arms per request, including the additional position queries. The independent primary baseline is separate. An aggregate miss disqualifies synchronous comparison. Complete controller passes run outside bounded requests. The live reader has no full snapshot loader. Controller and reader share a process, so peak Node RSS includes analysis. It excludes PostgreSQL and Java.
- External repository access is simulated. The application receives fixed issuance time per comparison so opaque handles are comparable. Real read deadlines run normally. External source fetch is disabled. Browser regression tests exercise the supported primary. No shadow data goes to a browser. This exercise cannot establish live revocation, complete recovery, mixed producers, concurrent writers, sustained production latency or capacity at ten million lines.
- PostgreSQL footprints count `sir_` tables including indexes and storage overhead. WAL is the cluster insert-position difference during publication. The read window includes primary scene registration. SQLite files and compressed block additions are separate. No claim about observer overhead follows from comparing different runs. Rollback consists of stopping the isolated observer and discarding its private database and address table. Production imports and migrations are unchanged.

## Decision boundary

Keep this observer in qualification only. The shared lookup can reduce the cost of a **second** directory when PostgreSQL already hosts the authoritative one. It leaves the primary's linear per-revision storage, repeated full validation and sequential publication in place. The existing compact block store, historical sources, application registrations and PostgreSQL are additional to the translator.

The next storage experiment should remove the primary record table from the **experimental** read path. Use the existing [stable-order study](../qualification/REPORT.md) and try snapshot-bound, versioned references and continuations against these same admitted results. Price a separate legacy lookup explicitly. A stable key cannot reproduce the v1 public hash ordering for free. Keep all existing references and ordering in the primary until a contract and migration decision is approved. Include the cost of rebuilding or retaining legacy ordering when judging any unchanged-revision claim.

## Regression checks

The same feature checkout passed 129 Vitest checks in 24 application files against another PostgreSQL 19 cluster, including the integration suite, inspector and workspace reads. Four Chromium checks passed through `pnpm test:browser`. The 20 local observer, source and reconciliation tests include missing records, reordering, aborted output, stale identity, missing controls and cost regressions. The bounded continuity model and the real service have separate scopes. These checks do not prove correspondence or change the prior release decisions.

## Reproduce

From the repository root with Node 26 and dependencies installed, check the saved evidence, run the observer and verifier tests and check the application. The offline checks detect drift in the archive and reconcile recorded IDs and counts. Only a live rerun compares the actual answers.

```sh
P=experiments/sir-shadow/publication
bash "$P/run.sh" verify
node --import ./apps/worker/node_modules/tsx/dist/loader.mjs --test "$P"/*.test.cjs
```

For the live run, follow the [qualification setup](../qualification/REPRODUCE.md). Set `PGBIN` to the PostgreSQL 19.0 binary directory with pgvector 0.8.7 and `NARYS_JENA_BIN` to the installed Jena bin directory. Use a disposable machine with local loopback, enough memory for the controller and Jena, and at least 24 GiB free scratch. The runner creates a private SCRAM cluster, applies the repository migrations and stops the server on exit. Keep each run's output directory private. It contains the database, test login and source evidence. Do not copy it into a report.

```sh
unset WIRE_CONTROL
bash "$P/run.sh" build check
# Set OUTPUT to the absolute private run directory printed on stderr by build.
export OUTPUT
bash "$P/run.sh" read check
WIRE_CONTROL=recompile bash "$P/run.sh" read check
bash "$P/run.sh" properties
```

For authorized historical replay, set `PIN` to the original acquisition directory and `NATIVE_CONTROL` to the signed native admission store. Use `build history`, set `OUTPUT` to that build's printed path and run `read history`. Every replay creates a fresh translation store. Monitor scratch and stop at the frozen host budget. Clean up the disposable cluster and private run directory after verification. Do not reuse the published measurements for other inputs or policy versions.
