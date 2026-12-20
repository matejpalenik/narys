# Direct caller windows

[Qualification plan](PLAN.md) · [Unpaged comparison](../independent/RERUN.md) · [Fixed public inputs](../cross-repository/targets.txt)

## Result on 20 December 2026

**Pass for the private caller protocol. Keep the primary reader.** The [original gate](results/summary.json) still refused ten unpaged requests. The [window comparison](results/callers.json) matched all 1,257 logical requests per session when the 50 caller questions used pagination. This consists of 1,207 other matched responses and 50 complete caller comparisons. Each session used 1,268 caller pages to answer those 50 questions. All 40 successfully served unpaged caller results also matched independently.

| Ten revisions per public history | Caller groups | Sites and citations | Pages per session | Unpaged refusals | Index bytes |
| -------------------------------- | ------------: | ------------------: | ----------------: | ---------------: | ----------: |
| Redux                            |           520 |                 560 |                70 |                0 |     241,832 |
| Zustand                          |           123 |                 453 |                58 |                0 |     156,482 |
| Zod                              |         5,140 |               8,300 |             1,040 |               10 |   1,346,273 |
| Changesets                       |           510 |                 660 |                90 |                0 |     443,020 |
| NestJS RealWorld                 |            30 |                  30 |                10 |                0 |      27,921 |
| Total                            |         6,323 |              10,003 |             1,268 |               10 |   2,215,528 |

Counts include each revision. Two independent native builds from local Git mirrors and fresh full producer candidates reproduced the [50 original draft.4 exports](results/bytes.jsonl), including all 6,485,657,093 JSON bytes. The full control also checked the pinned witnesses from the earlier cold admission trial. The worker comparisons preserved the original counts and digests for 629,821 verified spans and 407,466 retained excerpts. The existing workspace passed five Chromium journeys and 200 application endpoint checks. These journeys cover the existing application surfaces. No caller pagination control was added to the frontend.

The [independent full projection](control.cjs) selected the same busiest target per revision as the prior trial. It computed the complete result before the reader received the query. Only query coordinates entered each fresh reader process. The [per-revision checks](results/callers.jsonl) match the ordered candidate keys, reconstructed complete engine output and ordered span and source-byte digests. Source checks used retained bytes obtained through the authorized application store, with independent Git bytes on the control side. No call site, contribution, binding or citation differed. The real sample included 70 branch qualifiers and no operation aliases. [Additional tests](equivalence.test.cjs) exercised a nested call, same-name shadowing, multiple binding levels, unsupported sites, lost evidence and duplicate binding candidates. The second binding level is a projection-only mutation.

### Measured cost

Each fresh session started after PostgreSQL restart. Timings are local to this machine under shared load. Nearest-rank page latency includes authorization, resolution, the authenticated tree, projection and response encoding. The harness separately times retrieval of all source bytes. Fresh processes can still benefit from OS and database caches.

| First database                                       | Session 1 | Session 2 |
| ---------------------------------------------------- | --------: | --------: |
| Median application reader setup per history          | 367.89 ms | 411.08 ms |
| Page p50                                             |  14.59 ms |  12.37 ms |
| Page p95                                             |  27.59 ms |  20.77 ms |
| Page p99                                             |  34.71 ms |  29.79 ms |
| Zod first page p50                                   |  16.54 ms |  13.06 ms |
| Zod all 104 pages p50                                |  1,570 ms |  1,286 ms |
| Independent verification of all 830 Zod excerpts p50 |  3,001 ms |  2,337 ms |

The [second independent database](results/replication.json) used a fresh signing key, the same two verified worker archives per history and the same full controls. It repeated publication and all read and recovery checks. It did not repeat extraction. The two additional sessions matched every ordered result, candidate sequence, citation digest, page count and maximum statement count per pin. Their page p95 values were 16.81 ms and 18.14 ms. Across the four sessions, all 5,072 pages fit the original budgets. The largest page byte charge was 421,154 bytes. Both disposable clusters were stopped. The [full report](results/callers.json) records setup and evidence-check durations separately.

Each Zod target had 514 direct callers across 830 sites. The old shadow query exhausted 400 statements. The old in-memory bounded query exhausted 24,000 rows. The new page maxima across the first database were 134 charged statements, 540 rows, 421,094 charged bytes, 1,395 items, 115 blocks and 2,210,429 decoded bytes. The [50,000-site single-caller regression](directory.test.cjs) read three cold directory blocks for each of the first, middle and last windows. Crossing a leaf or an internal boundary required four or five. This synthetic check isolates the directory only.

| Across 50 pins, decimal bytes                    | [Previous](../independent/results/after/summary.json) | With windows |
| ------------------------------------------------ | ----------------------------------------------------: | -----------: |
| Native data and indexes                          |                                            17,236,268 |   17,236,268 |
| Compatibility blocks and keys                    |                                            17,702,169 |   19,917,697 |
| Signed manifests                                 |                                               115,872 |      123,122 |
| Total logical payload                            |                                            35,054,309 |   37,277,087 |
| Allocated PostgreSQL relations including indexes |                                            46,874,624 |   49,512,448 |
| Measured publication WAL                         |                                            43,204,112 |   45,764,304 |

The extra 580 blocks and 7,250 manifest bytes raised logical payload by 6.34%. Across the 17 unchanged selected inputs, native additions were zero. The caller directory alone added 1,040,866 bytes on those pins. Preparing all compatibility indexes took 12.36 seconds in aggregate. Publication took 1.79 seconds. WAL, allocated relations and payload measure different things and must not be added together.

Both sessions rejected all 36 stale continuations available between revisions. The [recovery trial](recovery.cjs) resumed a single-site page, denied the same cursor during revocation, rejected corrupted index bytes and returned the identical page after restoration. The wider trial also repeated interruption at four publication stages, concurrent delivery, historical rebuilds and scope isolation. See [measurements and refusal details](results/summary.json).

## Request and trust boundary

A large inverse relation can exceed a single read budget even if the final response would fit. The unit of pagination is one candidate call site. A caller with 1,000 sites can therefore span 125 windows of eight sites. Grouping by caller alone would leave that query unbounded.

During the [compatibility pass](../independent/bundle.cjs), the [builder](directory.cjs) follows each call site's applicable binding references and requires the same written reference. Each distinct target, caller and site contributes one candidate key. The key contains three complete public IDs with their fixed prefixes removed. The index covers every eligible target. It contains no rendered caller relationships, source copies or target-specific rankings.

The builder orders these keys on disk, then writes a tree with 64 entries per block. A parent stores the inclusive maximum key and digest of each child. The signed snapshot manifest binds the root. The existing compatibility store checks every block on ingestion and access. Rebuilding the index on a historical snapshot must produce exactly the same root. Older manifests without a caller index retain the original unpaged path. A request for a window on those manifests fails.

[The reader](page.cjs) authenticates the exact snapshot and seeks strictly after the prior caller and site. A continuation binds the ordering version, policy, workspace, session, signed header digest, snapshot, target, context and limit. It authenticates position only. The reader repeats authorization and checks the historical binding on each request. Losing access denies a continuation. A new session key requires a new traversal.

Within one private window the Projection Engine receives its complete set of candidates. The scoped adapter never calls the unbounded inverse lookup. The engine resolves witnesses, support, qualifiers, modality and operation aliases from the native records. An enclosing call can enter the proof as a lexical parent. Only sites keyed to this window may enter its groups. No production API accepts this private result.

The envelope contains the target, caller fragments, count of scanned keys and an explicit continuation when more candidates exist. A page may be empty after filtering. Continue while `hasMore` is true. Merge adjacent groups with the same caller ID only when the name and operation aliases agree. Keep the site order and all contributions. The [test consumer](replay.cjs) is the only layer that combines the full result.

## Cost and limits

For `K` distinct candidate keys, sorting and construction take `O(K log K)` work for one insertion per key and `O(K)` temporary disk. Repeated applicable bindings incur additional insert attempts. The tree builder holds one unfinished block per level plus a bounded SQLite cache. A seek and a page of `L` candidates read `O(log₆₄ K + L/64 + 1)` directory blocks. The reader also pays for the actual proof closure and lookup indexes. The local synchronous transport still issues many round trips. Test batched reads under network latency before adopting this path. The original per-request work limits remain in force. A single exceptionally large proof can still return a resource refusal. Reading all sites still requires work proportional to their number.

The compatibility index uses revision-dependent IDs to preserve the original order. Unchanged inputs still create new keys. Reusing the index across revisions would require a separately agreed ordering and cursor contract. This trial covers deterministic, contextless analysis only. It cannot certify mixed producers, all possible evidence shapes, provider authorization, network latency or capacity at ten million lines.

## Reproduce

Run from the repository root with the [independent trial prerequisites](../independent/README.md#reproduce). The test requires the workspace dependencies. The complete run also needs PostgreSQL, Jena, Chromium and the Playwright CLI.

```sh
bash experiments/sir-shadow/callers/check.sh
bash experiments/sir-shadow/independent/run.sh verify
bash experiments/sir-shadow/independent/run.sh run "$prior" --callers
```

Set `prior` to a private run with the pinned public Git mirrors in `repos`. Use an empty second argument to fetch those public pins. To repeat database publication and verification using prepared workers and full controls, select `replay` and pass the private directory of a run that included caller windows. The runner creates a new private cluster, restarts it after publication and stops it on exit.

To compare two publications, run the following commands after the first cluster stops. Set `first` to the first private run with caller controls, then set `second` to the new directory printed by the replay.

```sh
bash experiments/sir-shadow/independent/run.sh replay "$first" --callers
node experiments/sir-shadow/callers/replicate.cjs "$first/results" "$second/results"
```

The unpaged gate keeps its own nonzero exit on refused requests. A nonzero exit alone never establishes the expected result. Require the exact historical refusal set, complete browser and recovery checks, and successful completion of the separate [window comparison](qualify.cjs). A missing or partial report is a failure.
