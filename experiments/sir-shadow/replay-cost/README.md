# Independent replay with a private address ledger

**Keep the control as the reference. The candidate reduced scratch storage and missed the speed target in both full comparisons.** This is an opt-in shadow experiment. No production imports, policy, SIR, public ID or persisted snapshot format changed.

[Protocol](PLAN.md) · [Verification](verify.cjs) · [Production assessment and next repository study](READINESS.md)

## What changes

The [control](../graph-delta/replay.cjs) reads the selected source independently, compiles it, rebuilds the content and posting trees, and writes another compressed database. It checks every newly derived address against the closed candidate archive. The extra database is temporary. Its size must not be counted as a saving in historical snapshot storage.

The [new replay](replay.cjs) makes two changes.

1. For each page the [private ledger](blocks.cjs) hashes the independently generated type and uncompressed bytes using the pinned compact encoding. It inserts the key into a private transaction and checks the corresponding archive page on first insertion, including leaves never visited later. The pinned [reader](../qualification/reference/blocks.cjs) verifies type and digest on decode. Its bounded cache holds verified pages from the same immutable view. A read during construction also requires membership in the private ledger. Even an authentic page from a future revision cannot supply a missing input to replay. Private revision rows and root bindings still belong to the verifier.
2. The [position table](positions.cjs) keeps full 32-byte keys, file numbers and ordinals in packed arrays. Two chains support lookup and per-file removal. A free list recycles removed positions. After 524,288 entries, 32 links in a bucket or an integer outside unsigned 32-bit range, the original SQLite table takes the excess. Occupancy flags can overestimate which buckets have overflow. They cannot authorize a value. Both stores enforce one position per key.

The [session](session.cjs) binds the implementation to its own release. It still runs the complete first check, derives both roots from source on edits, checks producer metadata and applies the same declaration, schema, provenance and ontology rules. On a failed check it discards this generation. An exact unchanged selection can reuse the checked content under a new revision binding. Historical export still requires a valid ticket, authorization over the chain and the unchanged batch.

**Independence boundary.** The compiler, content encoding and posting algorithms are shared with the writer in both arms. The verifier derives its own inputs, positions, changes and expected roots. It never uses an asserted affected set or trusts a claimed digest. Reading by a derived key relies on the closed, immutable, authorized archive and the existing content-address checks. A common compiler defect can survive replay. Keep the independent full analysis, complete admission and canonical export checks. This experiment supplies no new publication authority.

## Private storage and I/O

The [writer](results/history.jsonl) took 234.71 s for the four builds plus 1.11 s for release setup and acquisition. All arms used the same original 54,722,560-byte archive. Only verifier-private files changed.

| Checkpoint or work                                              | Original replay |     Candidate |
| --------------------------------------------------------------- | --------------: | ------------: |
| Final private archive                                           |    54,722,560 B |   1,703,936 B |
| Final private fragment and position database                    |   146,538,496 B | 100,999,168 B |
| Largest verifier scratch sample                                 |   263,985,414 B | 174,057,734 B |
| New compact page payload copied into private storage            |    37,331,602 B |           0 B |
| Private page keys, excluding database overhead                  |          39,298 |        39,298 |
| SQLite statements for positions on the two edits                |         368,088 |             0 |
| Original archive cache misses on the two edits                  |          13,610 |        15,973 |
| Compressed member bytes fetched across both stores on the edits |      18,319,229 |    18,420,783 |

The private archive shrank 96.9%, the fragment database 31.1% and the largest scratch sample 34.1%. Scratch is a checkpoint observation and excludes some transient files, journals and peaks. The reference uses one SQL statement per position operation. All 493,944 final positions fit the new arrays. Replay still wrote 1,257,536 bytes of raw key material. The builder's `payloadBytes` counter includes the 32-byte key per new page. Subtract the key bytes to isolate duplicated compressed content. Intermediate fragments, relationship runs and revision metadata still cost space.

The verifier made 17.4% more reads of the original archive on the edits. The counter measures block cache misses, including repeated loads. A read against the candidate ledger checks key membership only. The old replay's private reads fetch compressed values. The cross-store member measure includes both. Member slots and semantic work matched on both edits.

## Timing result

[The two arms](trial.cjs) ran serially on one Darwin arm64 host with Node 26.14.0. Use seconds for times and MiB for peak RSS. Each row starts a fresh process. The operating system cache was uncontrolled. The four commit columns are total verifier times excluding input acquisition and subsequent export. Replay and CPU columns sum the two edits. Node CPU and peak RSS exclude the JVM. Builder CPU includes page availability checks only in the candidate. The replay wall interval includes those checks in both arms.

| Run                                 | `4c7f0ab` | `0355fa0` | `521ffd9` | `a3aca3a` | Replay | Builder CPU |  Edits | Edit CPU | All pins | Peak RSS |
| ----------------------------------- | --------: | --------: | --------: | --------: | -----: | ----------: | -----: | -------: | -------: | -------: |
| [Candidate 1](results/first.jsonl)  |    343.08 |    102.48 |     46.40 |      0.36 |  75.27 |       88.39 | 148.89 |   157.61 |   492.33 |  2772.41 |
| [Control 1](results/control1.jsonl) |    146.33 |     51.95 |     22.98 |      0.35 |  35.27 |       46.69 |  74.93 |    84.17 |   221.61 |  2854.78 |
| [Control 2](results/control2.jsonl) |    179.35 |     58.47 |     18.42 |      0.28 |  35.49 |       46.89 |  76.89 |    85.62 |   256.52 |  3316.56 |
| [Candidate 2](results/second.jsonl) |    191.67 |     83.34 |     27.30 |      0.37 |  52.13 |       69.75 | 110.63 |   129.22 |   302.68 |  2611.98 |

The frozen criterion required the slower candidate replay to beat the faster control and both paired verifier CPU totals to fall. Both requirements failed. Host load varied. One-minute averages at the four starts were 17.32, 9.26, 3.41 and 4.65. Compilation alone took 48.62 and 32.37 s in the candidate edit pairs and 20.28 and 19.62 s in the controls. Ontology checks also varied. These runs cannot identify the cause of the regression. Keep both pairs. No latency or CPU saving is established.

Both edits still constructed seven compiler programs each. The verifier visited 7,215 and 7,221 callable bodies, built 634 and 216, and checked 243,313 and 27,633 graph subjects. The revision-only change constructed no programs, loaded no member pages and made no ontology calls. Rebinding privately does not compute the public snapshot identity.

### Isolated replay

After the first failed pair, we froze a [second comparison](DIAGNOSTIC.md) before running it. The [diagnostic](diagnostic.cjs) starts a fresh reader for each revision and measures the entire replay call with a new process per arm. It excludes admission and export. Wall, total Node CPU, compilation, composition, original archive reads and compressed input bytes cover both edits. The peak covers the whole process. Run order is shown below.

| Arm                               | Seed s | Wall s | CPU s | Compile s | Compose s | Archive reads | Archive bytes | Peak MiB |
| --------------------------------- | -----: | -----: | ----: | --------: | --------: | ------------: | ------------: | -------: |
| [Control 1](results/old1.jsonl)   |  90.32 |  49.73 | 64.99 |     30.49 |     18.28 |         6,122 |     5,666,762 |  1486.78 |
| [Candidate 1](results/new1.jsonl) |  64.61 |  43.28 | 54.89 |     29.14 |     13.55 |         8,792 |    12,114,411 |  1788.09 |
| [Candidate 2](results/new2.jsonl) |  48.00 |  39.13 | 49.91 |     25.80 |     12.94 |         8,792 |    12,114,411 |  2274.02 |
| [Control 2](results/old2.jsonl)   |  57.72 |  56.67 | 71.75 |     36.99 |     18.53 |         6,122 |     5,666,762 |  1440.38 |

Both isolated pairs favored the new replay. Edit wall time fell by 13.0% and 31.0%, with Node CPU down 15.5% and 30.4%. One-minute host load averages at startup were 20.37, 12.45, 8.95 and 7.79. The same compiler work took different amounts of time across runs. The extra archive reads more than doubled compressed bytes from that store and both candidate processes had higher peak RSS. The original replay also read a private database. The archive metric cannot establish total physical disk or network traffic. Do not extrapolate the isolated result to an end-to-end speedup.

### When the position table fills

The [pressure probe](PRESSURE.md) used the same code at 4,096 slots and compared every position against the original SQLite table. Two runs agreed exactly. [The measured implementation](results/pressure.jsonl) did extra queries when the affected bucket had overflowed. A [separate follow-up](OVERFLOW.md) let SQLite enforce uniqueness on disk inserts and retained the cross-store check on memory inserts. The [alternative](overflow.cjs) rejected duplicate keys with and without a free slot and matched the reference after removals. [Statement counts](results/overflow.jsonl) include actual SQL lookups and writes, excluding measurement queries.

| Stage                   | Original SQL | Timed implementation | Follow-up |
| ----------------------- | -----------: | -------------------: | --------: |
| Reinsert at 2× capacity |        4,096 |                5,335 |     3,287 |
| Insert at 8× capacity   |       32,768 |               53,249 |    28,672 |
| Reinsert at 8× capacity |       16,384 |               30,718 |    16,382 |

The follow-up executed at most one SQL statement per operation in all 18 stages. Use it as the next overflow candidate. It has only been checked at the table boundary. The timed Narys sessions did not spill and did not use this change. Neither version has established performance on a real oversize repository.

## Semantic checks

All four signed revision bindings were read again. The checker compares the two candidate and two control runs with the prior [declaration checks](../declaration-validation/results/first.jsonl), the original [full analysis](../reuse/results/history-full.jsonl), [cold admission proofs](../admission/results/cold.jsonl) and [wire digests](../export-split/results/prior-wire.jsonl). These independent full controls were retained from earlier runs. The last candidate exported all four [canonical documents](results/history-wire.jsonl) and reread their bytes after timing. Historical comparison uses byte lengths and digests. The ten [generated revisions](results/generated-wire.jsonl) also went through full decode and reconstruction.

| Revision | Records | Associations | Statements | Verified spans | Retained excerpts | Canonical bytes | Export s |
| -------- | ------: | -----------: | ---------: | -------------: | ----------------: | --------------: | -------: |
| 4c7f0ab  | 491,658 |       19,219 |  2,916,685 |        173,423 |            95,632 |   1,634,113,263 |   111.05 |
| 0355fa0  | 493,225 |       19,265 |  2,925,952 |        173,920 |            95,942 |   1,639,367,149 |    99.35 |
| 521ffd9  | 493,944 |       19,278 |  2,930,235 |        174,106 |            96,093 |   1,641,839,421 |    87.51 |
| a3aca3a  | 493,944 |       19,278 |  2,930,235 |        174,106 |            96,093 |   1,641,839,421 |    87.32 |

The [session suite](session.test.cjs) runs 35 inherited checks and five new ones. [Results](results/checks.txt) include an independent full comparison on a changing dependency graph, missing evidence, reversed branch polarity, stale indexes, substituted pages, denial, corruption and recovery. The position model uses 250 generated sequences. Negative reads include an authentic but unearned page and a missing terminal page that must abort the marker transaction. An initial five-test invocation ran before its isolated trust directory existed and failed in setup. After initialization all five passed. The full 40-test suite passed twice, including a clean run of the packaged generated workload. The [report checker challenge](mutations.cjs) rejected 48 altered observations and accepted the restored results.

Workspace typecheck, unit tests, boundaries, build and lint used passing Turbo cache entries. Formatting passed. Fresh runs covered 130 worker tests in seven files and four selected app ontology tests. The filter excluded ten other ontology cases. The experiment has no production database, application or UI dependency. No new end-to-end application, live authorization or multiworker test ran here. Independent integration review remains outstanding.

## Scaling limits

For `N` active positions, capacity `C` and `B` distinct blocks in the batch, private address storage is `O(B)`, plus roots and revision rows. The packed buffers use `O(C)` space, about 26.5 MiB at the default capacity, with one map entry per resident owner. Spill storage remains proportional to the number of overflow positions. The in-memory chain has a fixed limit. SQL operations cost up to logarithmic work in the spill table plus deleted rows. The directory cannot bound TypeScript program memory, dependency resolution, staging fragments or graph shape. Replay hashes all bytes it derives. Reusing the original archive removes duplicate compression and page writes. It leaves whole-source planning, compiler construction, relationship work and global checks in place. A restart loses the private generation.

## Reproduce

From the repository root, verify committed observations without application services.

```sh
trial=experiments/sir-shadow/replay-cost
bash "$trial/run.sh" verify
node "$trial/mutations.cjs"
```

Fresh runs need the locked dependencies, Node with SQLite and Zstandard, and the matching `NARYS_JENA_BIN`. History also needs the original Git objects, authorized `PIN` acquisition and signed `NATIVE_CONTROL` store. The runner verifies the controls, prints the ignored private directory and checks archive hashes around the arms. Remove the private directory after inspection. Keep source, grants, trust material and raw logs out of the report.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```
