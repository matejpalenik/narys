# Draft.4 JSON compatibility

**The original byte comparison passes on all 50 revisions.** The previous shadow passed zero. Keep the primary architecture in place while the other qualification gates remain open.

[Criteria](WIRE.md) · [Per-file digests](results/after/bytes.jsonl) · [New run](results/after/summary.json) · [Historical baseline](README.md) · [Per-revision evidence](results/after/pins.jsonl)

## What failed

The [structural producer](../../../apps/worker/src/feature/semantic-model/domain/structural-knowledge.ts) emits `schemaVersion`, `sourceRevisionId`, `analysisMode` and `ontology` in that order. The original [shadow metadata](../qualification/reference/lanes.cjs) put the revision fourth. Equal JSON objects produced different byte streams. The old diagnostic could reconstruct the producer order during a second read, and the original PostgreSQL trial allowed a diagnostic match through. The new regression test failed on that trial's archived worker output before the change.

The [new shadow adapter](draft4.cjs) builds the draft.4 header in producer order before the first write. It preserves ontology ordering and run metadata, and rejects a different schema or header shape. It is preloaded only in the isolated benchmark and active only in the exporting child after sealing. It uses the frozen runner's lazy reducer boundary. A future integrated implementation should supply this header directly to the serializer. The historical harness and production code remain unchanged.

An initial attempt to select the adapter with a per-import resolver failed the file-prefix assertion. No history from that attempt qualified. The process-local provider then reproduced all ten exports from an existing closed archive. Both workers were subsequently rebuilt from pinned local Git objects for the main trial.

## How to reject a candidate

The [pre-ingest gate](repeat.cjs) requires zero raw mismatches against the previously frozen full-admission witnesses. Those witnesses include ordered semantic collections, evidence, identities and byte counts. The old reordered diagnostic cannot grant admission. The unchanged historical verifier also ran in strict mode with the new measured outputs and original independent cold files.

A separate [full producer control](oracle.cjs) regenerated each snapshot from source. For this bounded workload only, it used one native `JSON.stringify` call per candidate to cross-check the earlier row-at-a-time producer hashes. The shadow used the streaming serializer, fsync, a fresh file read and a separate prefix audit. The [report](report.cjs) requires every original file digest and length to agree. No whole snapshot is loaded by the compact reader. This control is unsuitable for a document larger than the JavaScript string limit.

The header change uses constant additional space for a fixed schema. Export and independent readback remain linear in the encoded bytes. The emitted files are temporary interchange data. Their cumulative size is not a storage comparison.

## Results

The input selection stayed fixed at ten consecutive commits from each of Redux, Zustand, Zod, Changesets and NestJS RealWorld. Both native builds used the same local mirrors. The worker compared all seven collections to the full-admission controls. The 50 exports totaled 6,485,657,093 bytes, with a maximum of 274,453,234. Median export time was 2.04 seconds and p95 was 6.63 seconds. Timing includes shared-host contention. This is a compatibility result, with no speedup claim.

| Check                                       | Measured result                                                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Raw JSON and independent readback           | 50 of 50 matched both controls                                                                                                       |
| Historical identity, inventory and evidence | 50 of 50 matched, including 629,821 verified spans and 407,466 retained excerpts counted across revisions                            |
| PostgreSQL                                  | Two fresh clusters, each restarted before two reader sessions                                                                        |
| Current Projection Engine                   | 1,247 of 1,257 requests served and equal per session. All 45 stale cursor checks rejected per session                                |
| Application                                 | 200 comparisons per cluster. Source responses preserved 22 verified and 28 unavailable results                                       |
| Browser                                     | Five of five latest-revision journeys per cluster through the shared workspace client in Chromium under Vite                         |
| Recovery                                    | Four interrupted stages, concurrent delivery, duplicate delivery, revocation during a read, corruption and restoration checks passed |
| Full request coverage                       | **Failed** on the same ten high-fan-in caller requests in every session                                                              |

Across four sessions the p95 for successful reads ranged from 43.39 to 64.30 ms on loopback. The ten refused queries were the most frequently referenced target in each Zod revision. The control exhausted 24,000 rows. The compact bridge exhausted 400 statements after returning 399 rows. No result was silently shortened. A matching refusal does not establish a correct caller list. Both replay commands reported failure, as required by the original gate. The first surrounding shell also tried to set zsh's read-only status variable after the benchmark had written its verdict. The second captured exit 1 directly.

The [second database](results/after/replication.json) used the same worker artifacts and fresh-control outputs. It repeated publication and reads independently. It did not repeat extraction. The first comparison of request counters across clusters rejected a 12-byte difference. The [signed row audit](results/after/frames.jsonl) checked all 50 signatures and matched the unsigned payload digests. Both signatures per pin have 64 binary bytes. The JSON charge for a Buffer depends on the number of decimal digits in those bytes. The failed caller request reads the pin during authorization, target resolution and checked access. Each of the ten differences exactly equaled three times the measured signature encoding difference. [Replication](replication.cjs) retains both sets of counters, checks every other byte and rejects a one-byte residual. The export comparison has no such adjustment.

## Storage

| Component                                  | Bytes across 50 pins |
| ------------------------------------------ | -------------------: |
| Native blocks and indexes                  |           17,236,268 |
| Version 1 lookup blocks                    |           17,702,169 |
| Signed manifests                           |              115,872 |
| **Logical total**                          |       **35,054,309** |
| Allocated PostgreSQL relations per cluster |           46,874,624 |
| Successful publication WAL per cluster     |           43,204,112 |

Logical sizes match the [previous PostgreSQL run](results/summary.json) exactly. Allocated relations include indexes and page slack. WAL is separate. Neither figure includes source mirrors, logs, backups, export scratch or the optional versioned directory. The earlier cluster allocation varied with page usage. There is no measured legacy PostgreSQL comparison here.

## Versioned module navigation

The [parallel design](PAGES.md) kept the v1 contract and all v1 tests in place. Each independent database supplied native content to the [existing v2 experiment](../references/README.md) using the [new adapter](stable.cjs). It uses a separate SQLite directory per workspace and a private issuer. Compatibility page reads are forbidden on this path. Every request rechecks the signed PostgreSQL pin and access. All appends finished before any historical traversal.

The [full control](windows.cjs) calculated the private ordering from producer identities and selected windows of 12 modules. The existing engine receives each selected window in public ID order. A private envelope carries display order, references and continuation. A versioned window can contain different records from the same numbered v1 page. These are separate comparisons.

| Per cluster                                          |     Result |
| ---------------------------------------------------- | ---------: |
| Module entries visited across 50 pins                |      3,030 |
| Ordered windows and full engine response comparisons | 280 of 280 |
| First and last module lookups by returned reference  | 100 of 100 |
| Stale references and cursors rejected                |    45 each |
| New directory bytes including roots                  |  2,400,892 |
| Serialized ticket lengths                            |     40,490 |
| SQLite file sizes                                    |  3,375,104 |

The [per-pin measurements](results/after/windows.jsonl) include offline preparation. The first cluster read 11,052 native blocks during preparation. It took about 10.46 seconds in total. The largest module read consumed 365 of 400 statements. The directory reused its root for 29 revisions, including all 17 with unchanged selected inputs. Those 17 added no directory data blocks, 12,483 bytes of directory manifests and 13,739 bytes of tickets. The unmodified v1 indexes still added 6,709,258 bytes for those same revisions.

Changed directories can still require a full preparation pass. Only module paging and the tested point lookups qualified here. The private directory does not replace v1, a production database migration, or a durable reference authority. No public cursor, application, ADR or policy changed.

## Decision and reproduction

Keep the shadow. The raw JSON issue is resolved for the tested deterministic draft.4 data. Prioritize a bounded, evidence-preserving direct caller query next. Compare against the complete admitted caller set and count every page and every site. Keep the existing budgets. Capacity at ten million lines, live authorization, mixed producers, recovery under distributed workloads and safe retirement of historical references remain unverified.

See the [runner instructions](README.md#reproduce). The retained run used the worker and full-control phases directly, then two invocations of the replay command with separate private PostgreSQL installations. The extra signed-row diagnostic ran separately on those installations. The runner now invokes that same diagnostic during collection. The combined fresh-fetch path was not exercised. Both clusters stopped. No merge, production rollout or external model call occurred.

From the repository root, `bash experiments/sir-shadow/independent/run.sh verify` checks the saved evidence, previous baselines, regressions and integrity digests. The old cross-repository strict command deliberately reproduces the original failure. To check a new worker run with the historical strict CLI, provide its six measured JSONL series plus the matching frozen cold series in each numbered directory and run `node experiments/sir-shadow/cross-repository/verify.cjs <matrix> experiments/sir-shadow/cross-repository/targets.txt 10 --require-exact`. The current worker already enforces this raw comparison before database ingestion.
