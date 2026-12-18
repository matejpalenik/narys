# Comparing a compact read replica with the primary

**Keep the replica private.** This experiment uses the existing draft.4 snapshot ID, records, associations, evidence and v1 ordering from a real admitted snapshot. The harness always returns the primary answer after the final permission check. Only the local harness opens a replica. A match permits further testing only.

[Experiment plan](PLAN.md) · [Page-size comparison](PAGES.md) · [Initial qualification](../qualification/REPORT.md)

## How the check works

1. [Admit the primary](oracle.cjs) with the worker's TypeScript analyzer, native assembly, schema and Jena. Verify the derived assembly and snapshot against an independent extraction for generated inputs or an archived full analysis for historical inputs. Serve the reference with the unmodified in-memory reader and Projection Engine.
2. [Pair the archives](trial.cjs). Require an admitted draft.4 primary, one origin, one run, no contexts and an independently signed compact grant. Check the release, input scope, repository, revision, assembly, ordered header and seven collection fingerprints. Compare every retained excerpt byte for byte and verify every record and association position. Fail closed if any check fails. The controller keeps the trusted directory root in memory. The directory cannot grant access.
3. [Build the lookup directory](directory.cjs) into a private SQLite file. Sort through temporary SQLite tables. Store full public IDs for ordered module and boundary pages. For arbitrary record and association lookups, keep the first 32 bits of each digest, a shard ordinal and a slot. Search the last key of each page, visit every possible matching page and compare the entire reconstructed public ID. A prefix alone can never establish identity.
4. [Run both readers](compare.cjs). Each comparison opens new handles and caches. Ordinary ordered catalog reads use the directory. Requests never allocate a whole reverse map. The compact alias stays inside the adapter. The v1 engine, source retrieval and inspector receive the original primary ID. The controller compares exact result objects and inspector digests, including ordered IDs, qualifiers and cursors. It independently checks module traversal against every sorted primary module.
5. The controller rechecks local permission before the primary, after it and before returning a comparison. Only a ready primary answer can trigger a shadow read. Denials and unknown states stay on the primary. A mismatch or corrupt data disables this binding. A budget failure can retry. A revocation withholds the answer. The callback and isolated cursor context are test controls. They do not establish end-to-end authorization.

## Reproduce

Run from the root with Node 26.14.0 and the frozen pnpm dependencies. The verification command checks stored files and metrics offline. The points command builds fresh million-entry indexes and a separate catalog. The check command needs the configured `NARYS_JENA_BIN` and creates a disposable test signing key, three signed revisions in a fresh archive and three fresh primary analyses. The preparation process discards its signing key before the comparison reader starts.

```sh
bash experiments/sir-shadow/qualification/prototype/run.sh verify
bash experiments/sir-shadow/replica/run.sh verify
bash experiments/sir-shadow/replica/run.sh points
bash experiments/sir-shadow/replica/run.sh check
```

The historical check additionally requires authorized local acquisition artifacts in `PIN` and the signed native admission study directory in `NATIVE_CONTROL`. Use the original Node, TypeScript, Jena and implementation pins. Each command creates its own directory under ignored `experiments/sir-shadow/private`. Keep private data, trust files, databases and temporary logs out of Git.

```sh
bash experiments/sir-shadow/replica/run.sh history 512
bash experiments/sir-shadow/replica/run.sh history 224
```

The historical replay checks the four archived revisions newest first. The initial attempt used a different Jena heap configuration and failed the implementation binding. The rerun restored the pinned `-Xmx8500m`. The runner now checks the release before starting full analysis. The initial 512-row replay preceded the additional explicit input-scope comparison and context exclusion. Both layouts use the same signed archive, canonical primary and reader budgets.

An [earlier 224-entry attempt](results/history-incomplete-runner.jsonl) wrote four result rows, then exited with a shell parse error because the script changed during the run. Exclude these numbers from the comparison. The replacement run checks the executable files against hashes recorded before launch.

## What was measured

[Small cases](results/cases.jsonl) cover two commits with the same bytes and one local expression edit. All 132 successful responses matched. Twelve refusals remained on the primary. Nineteen controls cover historical pagination, invalid bindings, missing evidence, permission changes, divergence, corruption, quarantine and retry.

[Point probes](results/points.jsonl) compared two runs per layout with fresh databases. The million-entry file shrank from 37,240,832 to 11,698,176 bytes. A point leaf of 224 entries saved 68.6% on disk while increasing maximum cold index reads from 9 to 12. The concentrated collision returned 546 candidates in one lane. All 106 probes per run found exactly one correct identity after full comparison. These probes exclude record decoding. [Catalog controls](results/catalog.jsonl) traversed 16,754 pages over 100,000 generated module IDs and 1,029 system IDs. The 13 reopened probes included a leaf boundary and the end of the catalog. At most seven block reads were needed. These are isolated directory tests.

[Historical replay](results/history.jsonl) used all four public snapshot IDs on the same host as the [qualification](../qualification/OPERATIONS.md). All 500 successful reads matched, including ordered traversal of 435 modules per revision. The primary rejected 28 negative queries before any replica access. Preparation compared 383,760 retained excerpts across the four snapshots. The selected inspections verified 51 source selections. Each scope keeps its original coverage limits.

| Revision  | Primary admission (s) | Prepare (s) | Retained excerpts | Max statements | Module p50 / p95 / p99 (ms) | Cumulative MB |
| --------- | --------------------: | ----------: | ----------------: | -------------: | --------------------------: | ------------: |
| `a3aca3a` |                 54.19 |       13.32 |             96093 |            270 |          16.4 / 27.8 / 36.6 |          6.00 |
| `521ffd9` |                 64.84 |       12.61 |             96093 |            197 |          17.9 / 36.3 / 83.6 |         11.89 |
| `0355fa0` |                 77.42 |       12.80 |             95942 |            270 |          11.6 / 24.4 / 55.2 |         17.66 |
| `4c7f0ab` |                 76.20 |        9.32 |             95632 |            270 |          12.4 / 26.4 / 28.2 |         23.72 |

The [512-entry comparison](results/history-512.jsonl) used 75.86 MB of additional disk. The 224-entry layout used 23.72 MB, a 68.7% reduction in the file size. The smaller pages increased the sum of compressed block bytes. SQLite allocated much less unused space. Adding the measured file to the earlier 54.542 MB archive gives about 78.3 MB before the original input artifacts, control data, primary, logs and scratch. This is a calculation for a local replica. The extra lookup data still grows even on the two equal selected trees.

The [larger](results/layout-512.json) and [smaller](results/layout-224.json) directories use the same 16 KiB SQLite page size. Reducing the number of entries per compressed block lowered the count of SQLite overflow pages from 4,035 to 76. Unused bytes in those pages fell from 56,619,772 to 950,892. To reproduce the breakdown on each closed private directory, use a local SQLite CLI with `dbstat`.

```sh
sqlite3 -readonly -json "$DIRECTORY/blocks.sqlite" < experiments/sir-shadow/replica/layout.sql
```

The module latency includes opening handles, reading the compact grant and directory, Projection Engine work, response serialization, comparison and closing handles. Each pin has 41 module queries, including four 8-item workload pages and a complete 12-item traversal. OS pages can remain warm. Percentiles use nearest rank. A p99 over 41 queries is the maximum. These samples exclude the primary, preparation, network and browser. Shared host load varied. The runs do not establish a speedup over the primary.

The counters charge both logical statements and block fetches, plus five receipt, ledger and grant queries. SQLite setup and filesystem opens add elapsed time. The 400-statement and other reader caps remain in place. These counters do not measure PostgreSQL queries. Scratch reports temporary SQLite table pages. Peak temporary disk use remains unmeasured. Peak RSS covers the Node controller, including the primary, and excludes the Jena process.

## Limits and next decision

For N records plus associations, P pages, D vector depth, K requested entries and C candidates sharing a prefix, sorting costs O(N log N) and the compatibility index adds O(N) space per revision. Preparation still enumerates the archive and holds the primary, evidence set and page descriptors. Point lookup uses O(D log P + D C) directory work plus decoding. A single-kind catalog page uses O(D log P + K) work with fixed page size. A fixed number of kinds requires merging their bounded results. Adversarial collisions can exhaust the reader budget. Unpaged workflow and source-module methods retain their original scans. Large relation buckets can still require sorting all neighbors and reconstructing global producer ranks in the [original route reader](../qualification/reference/routes.cjs).

A promotion would also need a durable trusted binding, verified authorization through the real application, arbitrary producer and context coverage, multiworker recovery, and a cost test of full admission at scale. Keep the primary authoritative. Next, measure how often callers actually need arbitrary public IDs. Compare retained reverse maps with validated request locators and exact primary fallback for bare references. Preserve existing public links and v1 order until a separate contract decision.
