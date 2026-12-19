# Dependency-aware analysis and validation

**Keep the shadow isolated.** The change avoids work for real edits. It still builds a full candidate on a miss, and every record passes through parts of assembly and admission. No production code, public contract, schema, policy pin or published snapshot changed.

## Four-revision results

Both runs use the authorized inputs from the [prior trial](../reuse/README.md) at `5235cd3`. The full and previous shadow timings below come from that trial. The first revision initializes the worker. The next two change selected inputs. The last revision changes the commit with identical selected inputs.

| Revision  | Bodies analyzed / available | Full control | Previous shadow | New run 1 | New run 2 |
| --------- | --------------------------: | -----------: | --------------: | --------: | --------: |
| `4c7f0ab` |               7,194 / 7,194 |     148.28 s |        183.83 s |  169.10 s |  122.88 s |
| `0355fa0` |                 634 / 7,215 |     290.69 s |        134.46 s |  155.46 s |  101.25 s |
| `521ffd9` |                 216 / 7,221 |     142.08 s |        152.82 s |  129.67 s |  129.60 s |
| `a3aca3a` |                   0 / 7,221 |     263.75 s |        17.70 ms | 147.37 ms | 226.05 ms |

For the two edits together, [run 1](results/first.jsonl) took **285.13 s** and [run 2](results/second.jsonl) took **230.85 s**. The prior whole-input shadow took 287.28 s and full analysis took 432.77 s. The two reductions relative to the prior shadow were 0.75% and 19.64%. Node CPU time for the edits was 311.05 s and 249.63 s against 265.97 s previously. Peak Node memory over the complete histories was 3,973 and 4,518 MiB. The cold build alone varied by 46 s between runs. These observations establish a reduction in repeated work. They do not establish a reliable latency or memory gain.

The unchanged request still needed zero compiler or validator calls. It took longer than the prior 17.70 ms. Both timings here include a forced garbage collection on a worker that still holds the previous analysis. The earlier trial used a fresh process for each request.

### Work avoided

The two changed revisions required 850 body analyses out of 14,436. The worker replayed **94.1%** of the local plans. The raw rows retain the earlier label `full` for any whole-input miss. Read `metrics.body` to distinguish a cold build from an incremental update. The worker still visited the callables and resolved current semantic targets. Its optional assembly cache reused 1,560,195 and 1,619,984 assertion terms, respectively. Neither update reused a whole integrity subject.

| Changed revision | Local shape checks executed / eligible | Graph triples written / current | Compact excerpts checked / retained | Shards visited / total |
| ---------------- | -------------------------------------: | ------------------------------: | ----------------------------------: | ---------------------: |
| `0355fa0`        |                     19,223 / 1,763,619 |             255,131 / 3,404,670 |                     18,531 / 95,942 |               48 / 437 |
| `521ffd9`        |                      9,804 / 1,766,325 |              78,616 / 3,409,492 |                      6,455 / 96,093 |               16 / 437 |

Across the edits, **99.18%** of eligible local SHACL checks reused prior validation. All 51 global shapes remained active. Two of three integrity queries ran on each change. The worker examined all 6,814,162 current graph triples across the updates. It only sent 333,747 of them to Jena, a 95.1% reduction in triples written. The signed compact store's local check reused 167,049 of 192,035 excerpt comparisons. Ordinary source verification on each changed candidate still ran.

### Equivalence and repeat reads

The [complete replays](results/audit.jsonl) matched both snapshot identities, input scope, ordered content and all seven collections against independent full results on each revision. This covers 1,972,771 record occurrences, 11,703,107 provenance assertions, 695,555 spans and 383,760 retained excerpts, counting the same content again on each revision. Comparison included the revision and hash of the exact source bytes. The last revision matched without the target grant or target entry in the copied archive.

A reader process per revision selected each saved receipt 21 times. None of the 84 requests invoked analysis or validation. After removing the first request per process, the 80 warm selections took **8.13 ms p50, 10.77 ms p95 and 13.84 ms p99** using nearest ranks. These timings include matching the acquired inputs and opening the signed roots. They exclude acquisition, installation and the separate full export. Each set of 21 requests plus its export took 56.6–92.6 s. These measurements do not represent frontend latency.

## What changed

The [previous shadow](../reuse/README.md) already avoids the compiler and validators for eligible identical inputs. Its miss callback constructed a new producer, schema validator and ontology scope for each change. [The new session](session.cjs) gives that callback a single worker-owned generation. The original signed store and an independent derivation remain mandatory inputs to this experiment. Nothing in the application imports it.

| Work                                                                                                                                                                        | When reuse is valid                                                                                                                                             | Work still required                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [TypeScript bodies](../../../apps/worker/src/feature/semantic-model/infrastructure/analysis/typescript-body-cache.ts)                                                       | Same worker and authorized repository, compiler version, path, exact bytes, syntax, parse mode, body position and current symbol observations, including misses | Construct current programs and declarations. Resolve imports, binding candidates, contexts, SQL and routes again. Rebind body instructions to current evidence. An edit invalidates all bodies in the file. |
| [Assembly](../../../packages/semantic-model/src/domain/sir-assembly.ts) and [schema](../../../packages/semantic-model/src/infrastructure/serialization/sir-draft-schema.ts) | Identical local assertion plans and frozen terms accepted under the same implementation and policy                                                              | Check the complete current graph, ownership, references, inverse relationships, support and both revision identities. Run the existing native admission gate on every changed input.                        |
| [Ontology](../../../apps/worker/src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology.ts)                                                                    | Exact shape dependencies, applicable query inputs and closed graph subjects in the same scope                                                                   | Observe current graph terms and target membership. Apply changed triples, mandatory global shapes, changed or unsupported queries, and a complete fallback when eligibility fails.                          |
| [Stored evidence](evidence.cjs)                                                                                                                                             | Same authenticated file descriptor and input, primary locator, repository, schema, policy, ontology, producer and authority                                     | Walk changed prefixes of the file and input directories, remove deleted entries, and verify every retained range in a dirty shard against its current source.                                               |

The file directory includes members, edges, evidence ranges and byte chunks. The input directory also includes tracked names that supplied no bytes. The local proof covers the excerpt bytes and location. The existing grant still covers global citation membership, and normal admission still checks the candidate's source evidence in full. Immutability of stored blocks is a premise. As in the previous trial, the reader checks a deep block on access.

A new repository, release, policy or authority generation discards worker state. Permission is checked for current and prior work. The session rejects a second request while busy. Failure during the active request drops its generation, even after successful Jena verification. The local file cache is a disposable single-writer harness. It supplies no publishing, recovery or multi-worker coordination guarantees.

## How to interpret the experiment

- [Frozen plan](PLAN.md) and [measurement driver](history.cjs). The reference data is the preceding commit's [independent cold run](../reuse/results/history-full.jsonl) and [whole-input shadow](../reuse/results/history-trial.jsonl), checked with their original hashes. The present trial ran the four pins twice from empty worker state. It did not rerun the previous Narys baseline. Generated edits have fresh independent controls.
- [Stored result check](replay.cjs). A separate process for each first-run receipt receives the public verification files and acquisition metadata. The archive copy omits the final target revision and its grant. The process opens the result 21 times with analysis and validation calls forbidden, then streams a complete compatibility export. The second run checks the same signed grants on misses. The verifier compares revision witnesses, analysis counts and validation counts between runs. It does not duplicate the export.
- [Generated history](cases.cjs) and [independent comparison](compare.cjs). The generated signer's disposable key is removed before comparison. A fresh compiler, unscoped Jena and ordinary retention supply the control for each edit. The driver requires both identities, seven ordered semantic collections, every span and every excerpt to agree before recording each [result](results/generated.jsonl). Changing resolution moved six callers to a different declaration while replaying their local plans. Adding an ambient declaration invalidated a previously missing symbol in an unchanged body. Renaming and deleting removed targets. A second execution of the generated history matched all ten identities and work counts. These names and edit sequences exist only in the workload.
- [Failure tests](session.test.cjs) exercise rejected derivation after successful validation, permission loss, cancellation, overlap, dependency policy changes, a denied prior revision and independent input or evidence directory changes with corrupted bytes. [Small history](results/small.jsonl) and [replay](results/small-audit.jsonl) also exercise whole-input reuse between changes.
- The worker's optional assembly cache is enabled for this study. It can cost more to maintain than it saves. No isolated speedup can be assigned to any one layer. The first history run overlapped smaller checks. The second history ran separately. The later export phase overlapped other checks. Node RSS is the process high-water mark, excluding the Jena child. The two new history timings include explicit garbage collection, native admission where applicable, the signed content comparison, local range checks and receipt installation. Acquisition and environment setup are separate. The original compact archive was already present. Archive generation, PostgreSQL, publication and browser latency are outside the timing.

## Limits and next decision

The measured path still visits the selected inputs, current program and full semantic graph on a change. The work is at least linear in the input and materialized graph, plus compiler, identity sorting and global verifier work. Body replay still constructs records. The compact check visits changed directory prefixes and the retained excerpts of changed shards. It also copies one counter per prior shard and builds an input map. Cold admission needs the full current candidate in memory. Bounded caches preserve correctness by doing more work when they fill.

This is an isolated deterministic TypeScript profile with the original [eligibility restrictions](../reuse/README.md). The adapter accepts TypeScript configuration files in the selected input. Separate project metadata, model contributions and dependency origins remain outside the experiment. The trial does not qualify different repositories at scale, sustained history, distributed reuse or production promotion.

The next experiment should isolate the cost of constructing a full candidate on each change. The phase including extraction, assembly and component setup took 172.26 s and 122.65 s across the two edits. Measure compiler, record replay, identity generation and finalization separately before replacing any of them. Preserve the independent full verifier and keep the remaining global checks until an equivalent narrower check is demonstrated.

To roll back, discard the private working directory and use the existing whole-input fallback.

## Reproduce

Use the repository dependencies, Node with SQLite and Zstandard, and the original `NARYS_JENA_BIN` for live runs. Measurements used Darwin arm64, Node 26.14.0, TypeScript 5.9.3 and Apache Jena 6.3.0. History requires the original authorized `PIN` acquisition and `NATIVE_CONTROL` signed archive. The offline check needs neither.

```sh
trial=experiments/sir-shadow/dependencies
bash "$trial/run.sh" verify
bash "$trial/run.sh" check
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```

The [runner](run.sh) creates an isolated directory under the ignored private tree. Keep local stores, input metadata, signing material, receipts and raw identifiers private. Remove the trial directory after verification. [The offline verifier](verify.cjs) checks the saved observations against the pinned controls. All 130 focused worker tests and four selected Jena integration tests passed. Ten other tests in the integration file were outside that selection. Workspace typecheck, unit tests, boundaries, build and lint returned cached Turbo successes. Formatting ran directly. Run the focused checks with the ontology directory set to `$PWD/packages/ontology`.

```sh
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
pnpm --filter @narys/worker exec vitest run tests/unit/sir-incremental.test.ts tests/unit/sir-incremental-assembly.test.ts tests/unit/sir-incremental-validation.test.ts tests/unit/sir-typescript.test.ts tests/unit/sir-typescript-workspace.test.ts tests/unit/sir-shacl-dependencies.test.ts tests/unit/sir-jena-serialization.test.ts --maxWorkers=1
pnpm --filter @narys/app exec vitest run tests/integration/sir-ontology.test.ts --maxWorkers=1 -t 'rechecks changed sibling order|updates one graph across revisions|declines query reuse|preserves every canonical statement'
```
