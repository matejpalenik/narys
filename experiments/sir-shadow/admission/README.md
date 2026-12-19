# Incremental native admission checks

**Keep the validator in the shadow.** It independently checked a new writer archive against the acquired inputs. It reused work on both real edits and reproduced the historical identities and ordered semantics. No grant was issued. A new revision cannot be served on this result.

See the [frozen plan](PLAN.md) and [writer](../assembly/README.md). Production code, ADR-0029, the projection reader, public references and authorization policy remain unchanged.

## Results

The two incremental passes and cold control used the same closed archive. The first commit starts the validator. Two commits change selected inputs. The final commit changes the revision only.

| Commit    | Bodies analyzed / total | Records checked for postings | Files with recomputed adjacency | Local SHACL evaluated / reused | RDF triples sent to Jena |
| --------- | ----------------------: | ---------------------------: | ------------------------------: | -----------------------------: | -----------------------: |
| `4c7f0ab` |           7,194 / 7,194 |                      491,658 |                             437 |                  1,757,873 / 0 |                3,394,009 |
| `0355fa0` |             634 / 7,215 |                       44,331 |                              53 |             19,223 / 1,744,396 |                  255,131 |
| `521ffd9` |             216 / 7,221 |                       15,426 |                              16 |              9,804 / 1,756,521 |                   78,616 |
| `a3aca3a` |               0 / 7,221 |                            0 |                               0 |           No new ontology work |                        0 |

The table shows incremental work. The body totals come from the cold control. For the two edits together, each incremental pass analyzed 850 of 14,436 bodies and recomputed postings for 59,757 of 987,169 records. Jena reused 3,500,917 of 3,529,944 eligible local checks (99.18%). Both edits still ran all 51 global shapes and two of the three integrity queries. The warm graph received 333,747 triples across the edits. The corresponding complete graphs contained 6,814,162 triples in total. These reductions apply only to the named operations.

### Timing and resources

Wall and CPU times are in seconds. Peak Node memory and largest scratch samples are in MiB for each four-revision session.

| Mode                                  |  First | Edit 1 | Edit 2 | Revision only | Both edits | Edit CPU | Peak RSS | Scratch |
| ------------------------------------- | -----: | -----: | -----: | ------------: | ---------: | -------: | -------: | ------: |
| [Incremental 1](results/first.jsonl)  | 146.92 |  94.71 |  77.50 |          0.19 |     172.21 |   226.87 |   3280.0 |   351.9 |
| [Cold](results/cold.jsonl)            |  92.41 | 105.87 | 100.87 |        115.75 |     206.74 |   230.08 |   3013.1 |   281.6 |
| [Incremental 2](results/second.jsonl) | 177.52 | 149.50 | 107.08 |          0.30 |     256.58 |   321.25 |   3339.3 |   351.9 |

**No consistent wall time improvement.** Compared with the single cold control, the two edits took 16.7% less time in the first run and 24.1% more in the second. The cold run clears cross-revision state before each check in a single process. Execution order was incremental, cold, incremental. The host had ten logical CPUs. Its one-minute load average sampled around 5–7 during the cold control and reached 29.95 during the second incremental session. The incremental sessions initialize an edge cache. The cold control uses a global sorter. The difference in host load prevents isolating the reason for the regression. Reuse counts were repeatable. Treat the timings as observations on this host. Keeping reusable edge contributions used extra scratch space. The validator still pays for the full structural graph on edits.

| Work on the two edits (seconds) | Incremental 1 |  Cold | Incremental 2 |
| ------------------------------- | ------------: | ----: | ------------: |
| Producer                        |         25.51 | 23.09 |         38.14 |
| Graph and provenance            |         55.53 | 50.36 |         84.21 |
| Public snapshot digest          |         17.87 | 16.01 |         25.33 |
| Native record comparison        |         22.10 | 21.38 |         33.43 |
| Derived index verification      |          3.95 | 17.68 |          6.02 |
| Ontology                        |         31.89 | 62.30 |         47.03 |

All three runs wrote 409.5 MiB of compressed sort data over the edits. The table shows selected phases. Timings include local validation, forced collection and waiting for Jena. They exclude acquisition, staging, process startup, the external comparisons and any publication. CPU and RSS cover only Node. Scratch is a sample before cleanup with no allowance for earlier peaks. Cold work is timed with the same heap limits and Node v26.14.0. No application latency or aggregate memory claim follows.

## How the check works

1. **Bind the batch.** The [session](session.cjs) takes a private read-only SQLite archive, ordered source inputs and a local authorization callback. It checks revision, repository, runtime, compiler, schema, policy, validator and ontology identities. The same file must remain in place and unchanged. Read access is checked for the target, previous revision and content basis, including before success. Input mutation during a check, failure, cancellation or late denial closes the session and drops its caches.
2. **Reproduce the structure.** The [native check](native.cjs) uses the real TypeScript scheduler with a separate body cache. The writer gives it no previous decisions or intermediate fragments. It intercepts the deterministic producer before draft construction. The [reference integrity checks](../qualification/reference/structural.cjs) verify identities, source intervals, associations, control flow, graph integrity and generated provenance, including duplicates. Facts are validated as a stream. The large arrays used for the draft.4 identity are sorted on local disk. The complete structural records remain in memory.
3. **Compare the ordered lanes.** The [reference archive checker](../qualification/reference/audit-native.cjs) compares every native record, relation, support, assessment and context with independent producer output. It verifies retained bytes and citation membership and recomputes the v1 assembly root. The adapter passes the computed draft.4 ID to the envelope validator. It taps the checked fact stream and substitutes the index check at exact, pinned reference boundaries. A moved boundary fails the trial.
4. **Verify derived pages.** The [index check](indexes.cjs) recovers owners and positions from the independent records and checks the order directories. A read-only adapter requires each recomputed block to be present with the expected bytes. The cold control uses the global reference edge sorter and an empty index. The incremental pass reuses contributions for identical member and relationship vectors. Encoded references identify the local or remote positions. Source movement, removed contributions and changes in relative order can invalidate a target even when its own input is unchanged. The validator compares adjacency vectors, the type directory and the complete lookup root. It never trusts a list of changes from the writer.
5. **Run the ontology gates.** Reuse the production worker's scoped Jena process, graph updates, SHACL dependency checks and query receipts. The control discards its generation after every revision. Only a completed pass may seed another check. Changes to unsupported inputs require a new session or the existing full path.
6. **Keep the authority separate.** A checked result contains the two IDs and ordered fingerprints. For identical eligible inputs, only equal content and index roots with matching producer metadata qualify for a private rebind. It returns the new revision binding and its checked basis. It has no snapshot ID or new approval. The cold pass and earlier independent exports check the actual revision-specific IDs separately. The application cannot use either experimental result as an admission grant.

## Evidence and limits

- [Offline comparisons](verify.cjs) reconcile both histories with [the independent full analysis](../reuse/results/history-full.jsonl), [the earlier export](../assembly/results/audit.jsonl) and the [historical admission reports](reference.cjs). The cold pass reproduced both IDs for all four revisions. Each changed revision matched it for every ordered lane, both IDs, both roots and the excerpt digest. The four checks cover 1,972,771 records, 77,040 associations, 59,887 coverage assessments, 77,040 association support entries, four producer runs and 11,703,107 intrinsic assertions. They checked 695,555 source spans including 383,760 retained excerpts. Totals count repeated content at each revision. The two rebind results carry no public IDs. Each required two native block fetches.
- The [generated history](../dependencies/cases.cjs) changes an expression, signature, shared declaration, missing provider, resolution, name, deletion, ambient declaration and comment. It matched the cold pass and earlier controls. The [incremental pass](results/small.jsonl) took 34.74 s across all ten inputs versus 42.10 s for the [cold pass](results/base.jsonl). It analyzed 15 of 93 bodies and checked 816 of 2804 records for postings.
- [Rejection and recovery tests](admission.test.cjs) cover missing evidence and member pages, branch polarity, provenance, incoming edges, stale type and posting directories, changed roots, input order, cancellation, unsupported inputs, concurrent use, archive changes, denial after Jena, a fresh retry and refusal by the ordinary reader. See the [outcomes](results/checks.txt). A setup attempt using the historical release with a smaller JVM budget failed the runtime identity check. The generated run uses a separate matching release.
- The validator starts from source and a private archive. The writer and validator use the same domain rules, stable posting algorithm and optimized contribution join. An independent global sorter in the cold control and the pinned exports can detect disagreement on these inputs. They cannot exclude a shared defect. The cold control discards previous validation state and uses the same scoped Jena implementation. This trial did not rerun unscoped Jena on every snapshot.
- The normal draft schema and evidence entry points are absent from this path. Their counters stay zero. The reference checks validate the envelope, facts, citation set, span coordinates and exact bytes separately. The [facts](../qualification/reference/structural.cjs) follow the deterministic producer recipe. This profile excludes contexts, mixed producers, model contributions, dependency origins and frontend semantics.
- The process assumes a closed, immutable batch and trusted local installation. A local callback exercises authorization checks. It does not qualify revocation across services, untrusted concurrent storage, independent issuance, recovery after a crash, publication, projection serving or multiple workers. No repository at ten million lines was tested.

### Remaining work

An input hit still hashes all selected bytes, inventory and release inputs. On an edit the validator still builds the program, visits body dependencies, holds the structural records and slot map, compares all lanes and checks the global graph. The incremental joins depend on changed emitters and every contributor to an affected target. High fan-in can erase the advantage. Ordered draft.4 hashing still needs a global external sort and linear scratch in serialized input size.

**Next experiment.** Measure how much of per-subject provenance and schema verification can be reused with exact dependency and completeness checks. Keep graph-wide checks and independent canonical export as controls. A different public identity or admission policy needs a separate decision.

## Reproduce

From the repository root, verify the recorded digests and comparisons offline.

```sh
trial=experiments/sir-shadow/admission
bash "$trial/run.sh" verify
```

For new runs use the locked dependencies, Node with SQLite and Zstandard, and the original `NARYS_JENA_BIN`. The historical comparison also needs the authorized `PIN` acquisition, original Git objects and `NATIVE_CONTROL` directory. The generated run creates disposable local verification material and discards the private key before analysis. The [runner](run.sh) prints the ignored trial directory. Keep source, grants, databases and diagnostics private. Remove the trial directory after inspection.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```

To roll back, discard the private session and archive. No migration or production rollback is necessary.
