# Separate member storage and incremental declaration verification

**Keep the implementation in the shadow.** The verifier rechecked fewer declarations and loaded fewer distinct member slots on both real edits. It missed the predeclared timing criterion. The physical change adds requests on the larger edit and at cold start. Keep the declaration checks for further qualification. Do not select this physical layout for production on this evidence.

The [plan](PLAN.md) precedes implementation. The experiment is isolated under `experiments/sir-shadow`. It uses the same deterministic TypeScript profile, revision selection and private checks as the [mixed-page control](../graph-delta/README.md). There are no changes to application imports, schemas, public references, the Projection Engine or publication authority.

## How much work changed

Both candidate processes produced identical proof values, partition decisions and member fetch counts. The declaration count includes the spans required to support those declarations. All counts below cover the same input revision on each side.

| Measure                                 | `0355fa0` mixed |   Split | `521ffd9` mixed |  Split |
| --------------------------------------- | --------------: | ------: | --------------: | -----: |
| Declaration and support records checked |          63,667 |  29,351 |          63,704 |  2,897 |
| Complete declaration groups checked     |             437 |      97 |             437 |     20 |
| Owners with no selected records         |               0 |     217 |               0 |    388 |
| Subjects sent to graph validation       |         277,629 | 243,313 |          88,440 | 27,633 |
| Associations checked                    |          19,265 |   8,753 |          19,278 |    959 |
| Distinct physical member slots fetched  |         410,680 | 254,740 |         315,284 | 30,878 |
| Archive block reads                     |          13,687 |  21,543 |           7,079 |  3,432 |

The planner kept the old body selection. It reopened 48 changed owners and 34 dependent owners for the first edit, then 6 and 3. The second edit reused 338,698 declaration assertions and checked 177 individual endpoints and spans outside the 20 selected groups. The larger edit reused 191,942 declaration assertions and checked 907 such endpoints. Every checked step ran all three Jena queries. Each edited step built seven compiler programs and analyzed 634 or 216 bodies. The private rebind `a3aca3a` read two blocks, analyzed no bodies, loaded no members, wrote no new payload and ran no ontology checks.

`memberSlots` sums the lengths of distinct physical member payloads opened in the archive and replay, deduplicated by typed content digest across both stores as in the control. This is a measure of payload selection. It excludes index, directory and other block types and repeated loads. It is not disk I/O. For example, 491,658 seed records used 491,641 unique split slots due to sharing. The candidate observations also report unique slots by store, actual payload fetches, compressed bytes and reloaded slots by class. `reads` counts archive block cache misses including directory reads. Smaller payloads can require more of them.

## Local measurements

Each row is a fresh verifier process. The columns use seconds except for peak process RSS and sampled scratch in MiB. CPU is the Node process and excludes the Jena process. The runs use the same local resource ceilings, fixtures and code pins. Each process starts without the predecessor's private cache. OS caches and competing host activity were uncontrolled.

| Verifier                               | Seed `4c7f0ab` | Edit `0355fa0` | Edit `521ffd9` | Rebind `a3aca3a` | Edit pair | Edit CPU | All four | Peak RSS | Scratch |
| -------------------------------------- | -------------: | -------------: | -------------: | ---------------: | --------: | -------: | -------: | -------: | ------: |
| [Mixed](results/matched.jsonl)         |         107.59 |          48.99 |          27.16 |             0.29 |     76.16 |    80.25 |   184.04 |    2,941 |     252 |
| [Split 1](results/first.jsonl)         |         203.97 |          66.01 |          22.85 |             0.27 |     88.86 |   104.01 |   293.11 |    2,781 |     253 |
| [Split 2](results/second.jsonl)        |         172.72 |          68.07 |          23.24 |             0.31 |     91.31 |   106.78 |   264.34 |    3,129 |     253 |
| [Mixed repeat](results/repeated.jsonl) |         111.90 |          48.81 |          23.49 |             0.21 |     72.30 |    78.49 |   184.41 |    2,967 |     252 |

The two candidate edit pairs took 16.7% and 19.9% longer than the first control. Both missed the [secondary comparison](REPEAT.md) too. There is no consistent memory improvement. Input acquisition added 0.19–0.26 seconds per verifier. The first cold verifier rebuilt 7,194 bodies twice, once in the monolithic control and once for independent replay. Each split run made 156,202 cold archive reads compared to 80,815 in each mixed run.

The writer and verifier use separate temporary stores. The following table measures the writer alone. Wall and Node CPU times sum the four build stages and exclude input acquisition, setup and explicit garbage collection. Storage is the complete closed SQLite archive in bytes.

| Writer                                             | Seed (s) | Edit pair (s) | All four (s) | CPU (s) | Peak RSS (MiB) | Retained bytes |
| -------------------------------------------------- | -------: | ------------: | -----------: | ------: | -------------: | -------------: |
| [Mixed](results/history.jsonl)                     |    27.14 |         21.67 |        48.82 |   63.21 |          1,507 |     54,722,560 |
| [Split](results/history-split.jsonl)               |    75.42 |         60.10 |       135.54 |  168.91 |          1,595 |     55,525,376 |
| [Mixed repeat](results/history-repeat.jsonl)       |    29.64 |         28.66 |        58.31 |   75.02 |          2,029 |     54,722,560 |
| [Split repeat](results/history-split-repeat.jsonl) |    30.84 |         24.08 |        54.94 |   70.66 |          2,210 |     55,525,376 |

The repeat build order reversed the wall-time result. The split archive added 802,816 bytes (1.47%). The first split build's compiler alone took 22.17 seconds compared with 9.26 in the first control. The cold analysis time also varied between verifier runs. These are measurements of the whole candidate on this host. They do not isolate an exact penalty for routing or compression.

## Which change reduced the work?

The [additional diagnostic](ISOLATION.md) held the new declaration selection constant. It used the prior mixed layout first and the split layout second. Both runs matched the original candidate on selected graph witnesses, full inventories, dependencies, validation counts, queries, roots and historical bindings. This extra control has no export or publication authority.

| New selection                              | Cold (s) | Edits (s) | Edit CPU (s) | Distinct slots on `0355fa0` | Distinct slots on `521ffd9` | Member bytes loaded across both edits |
| ------------------------------------------ | -------: | --------: | -----------: | --------------------------: | --------------------------: | ------------------------------------: |
| [Mixed pages](results/compare-mixed.jsonl) |   102.64 |     59.37 |        67.63 |                     257,840 |                      32,262 |                            18,319,229 |
| [Split pages](results/compare-split.jsonl) |   133.03 |     71.12 |        85.26 |                     254,740 |                      30,878 |                            24,284,120 |

Relative to the original mixed verifier, the selector alone accounted for 98.0% and 99.5% of the reduction in distinct slots. Splitting the physical pages removed a further 3,100 and 1,384 slots. Across the two stores, split reads loaded 812,276 slots with repetitions versus 712,782 for mixed pages. Compressed member payloads plus routing directories cost 32.6% more bytes in the split run. The measure excludes unrelated blocks, filesystem caching and database page overhead.

**Qualify the selector on mixed pages next.** It is the strongest candidate for follow-up. The diagnostic has a single pair and uncontrolled host load. It cannot establish a durable latency gain. Leave this physical layout experimental. A future design needs to preserve the same logical integrity checks while reducing the number of fetches and repeated decompressions for complete leaves.

The diagnostic and regression suite each had one setup failure before measurement or testing. Their adapters matched ambiguous import text in a pinned source file. Both stopped before doing work. The corrected adapters match the declaration line exactly. The report retains the original timing misses.

## Equivalence and failure controls

The [closed consumer](results/history-wire.jsonl) wrote and read back 6,557,159,254 bytes across four historical documents. Each byte count and SHA-256 digest matched its [predecessor](../graph-delta/results/history-wire.jsonl). The complete checks also compare the [cold proofs](../admission/results/cold.jsonl), [original bindings](results/bindings.jsonl) and [full analyses](../reuse/results/history-full.jsonl). They cover the public snapshot and assembly identities, lookup roots, ordered records, associations and their supports, runs, coverage, intrinsic facts, source spans and retained excerpts. Export consumed 268.56 seconds of wall time, 319.71 seconds of Node CPU time and up to 2,017 MiB of sampled scratch. These figures are separate from verification.

| Revision  | Records | Intrinsic assertions | Verified spans | Retained excerpts |  Export bytes | SHA-256 prefix |
| --------- | ------: | -------------------: | -------------: | ----------------: | ------------: | -------------- |
| `4c7f0ab` | 491,658 |            2,916,685 |        173,423 |            95,632 | 1,634,113,263 | `427be500c1d5` |
| `0355fa0` | 493,225 |            2,925,952 |        173,920 |            95,942 | 1,639,367,149 | `14a4bd1a92b3` |
| `521ffd9` | 493,944 |            2,930,235 |        174,106 |            96,093 | 1,641,839,421 | `3d1fb5c8e0e4` |
| `a3aca3a` | 493,944 |            2,930,235 |        174,106 |            96,093 | 1,641,839,421 | `5e4e7d78e247` |

The last two revisions have identical compact roots and different revision bindings, excerpts bound to those revisions, canonical identities and byte digests. This is the intended historical behavior.

The [generated history](results/generated-wire.jsonl) includes a local edit, a changed signature, a shared interface, a newly available implementation, changed resolution, a rename, deletion, an ambient declaration and a comment. All ten documents pass a full decode and match the pinned controls. A deletion can restore a previously stored member leaf with no new directory or stripe. A selection with only direct statements can legitimately have zero nonlocal subjects. The [evidence checker](verify.cjs) requires all associations to be outside that selection and no body subjects in it.

The [failure suite](results/checks.txt) replays the prior tests against the split store. Additional checks cover role swaps, replaced or missing stripes, ambiguous directories, hidden declaration evidence, module key conflicts and a type-only re-export chain compared to a fresh full check. The generated properties use 120 interleaved page layouts and 500 directed dependency graphs with an independent fixed-point calculation. The [observation mutations](mutations.cjs) check that falsified measurement files cannot claim a match.

The first generated preflight stopped at the first edit. A local callback name in the pinned body planner shadowed the new declaration classifier. The corrected classifier completed a second preflight. A review of the pinned shapes then identified the graph-wide module key check. The final candidate adds that check before reuse and repeats the generated history. The writer was unchanged across these preflights. No failed pass contributes to the timing comparison.

## Repository checks

The [36 shadow tests](results/checks.txt) passed. The packaged generated runner repeated all ten history steps and the failure suite. The offline checks matched all historical results and rejected 33 altered observations. Prior experiments still passed their recorded-result checks. The old and new timing verdicts stay separate.

The root type check, unit tests, boundary checks, builds and lint passed with cached Turbo results. The root format check, direct shadow Prettier, shell and Node syntax checks passed. Fresh targeted runs passed 130 worker tests in seven files and four selected app ontology integration tests. The name filter excluded ten others. No production API, UI, SQL, external model, deployment or publication path was exercised or changed. This evidence does not authorize promotion.

## What changed

The [writer](builder.cjs) uses a private [store](store.cjs) for both the candidate and the separate replay. Each original member leaf covers up to 128 consecutive slots. Its logical address stays the hash of the typed, uncompressed sequence. The value at that address now holds a routing string and up to four content addresses. Each position in the string selects a storage class. Its rank within that class selects the row. The classes are declarations, body statements and expressions, source spans, and the bindings and gaps that can occur on either side. Each class has its own typed, independently compressed payload. The directory replaces the mixed payload. An unchanged class in a changed leaf can reuse its prior address.

The writer still uses the original temporary compiler and layout tables. No intermediate conversion of a mixed archive is required. The durable tables and full reader here are specific to this experiment. A predecessor reader cannot open the changed leaf format. The original signed inputs, predecessors and mixed controls stay separate.

The physical address of a payload binds its type and bytes. A logical address alone cannot authenticate a new routing string on a point read. The first check and independent replay reassemble every newly introduced logical leaf. They check the directory representation, cardinalities, slot roles, payload digests and complete ordered page against the expected address. Inherited pages require the same closed, stamped database and live checked generation. Only then can [selection](slice.cjs) resolve an individual declaration and the references needed for its public ID without loading the other classes. An arbitrary external caller cannot use this as a verified random-access protocol. Export reassembles the logical pages again.

## Verification scope

1. Preserve the [previous body checks](../graph-delta/README.md), independent source replay, new block checks and full fallback. The policy gate pins the actual schema, ontology, mapping, domain code, runtime and producer profile. The writer supplies no trusted dirty list or validation proof.
2. On classification of a changed file, record which declaration endpoints have a closed set of local supporting spans. Use the complete file identity, vectors, evidence, source digest, incoming citations and extra spans to decide whether prior obligations can apply. Recheck all declarations in a changed owner, an owner with a reopened body or a direct consumer of a changed target.
3. [Close the set](partition.cjs) in both directions across nonterminal references. This keeps module-resolution chains, including cycles, in one check. Keep registration and other specialized owners, cross-file associations and their source owners in the selection. Local structural links, assessments, gaps and association supports travel with their file. A dependency on a simple type, callable or module can stop at the exact current endpoint and its local evidence. Include the primary source revision in every slice.
4. Check the [module identity and uniqueness rules](../../../packages/ontology/software/shapes.ttl) across the entire owner roster. Each eligible module needs local evidence for the same path. The current repository and revision are fixed for the generation step. Missing local ownership or a repeated key selects a full check. An unsupported profile never receives an incremental proof.
5. Apply the original schema, control-flow, graph, provenance and Jena checks to the resulting selection, in producer order, with a fresh ontology scope. Reuse closed obligations only within the earlier checked generation. Subtract the intrinsic assertions of any reopened endpoint from the stored declaration total. Count the body link on its callable with the body root. Account for relationships and their supports separately. Totals detect loss during export. They cannot establish semantic correctness on their own.
6. Retain the [private session](session.cjs) with current access checks for all inputs, cancellation, failure invalidation and a sealed, process-local export ticket. The [full consumer](export.cjs) still determines both canonical identities. Only the original production protocol can admit or publish. [ADR-0029](../../../docs/adr/adr-0029-immutable-revision-comparison.md) still applies.

## Limits and rollback

Let `F` count owners, `E` cross-owner dependency entries, `D` records in reclassified files, and `S` checked subjects, links and assessments. The declaration planner uses `O(F + E + D)` plus the cost of reading changed references and evidence. The graph closure uses `O(F + E)` time and temporary space. An edit checks `S` items with up to `O(S log S)` work for their relative order, plus RDF terms, evidence bytes and the cost of the selected shapes and queries. A connected change can still reopen everything. An individual point read follows the vector directory and reads one compressed class in a bounded leaf. Verification of a new leaf still reads it in full.

Storage sharing depends on stable local positions and page boundaries. Inserting a record can shift later slots. The current producer, file-level invalidation, dependency inventory, compiler programs, initial check, scratch, history authorization chain and full canonical export remain material costs. The graph proof is specific to the audited deterministic profile. Other producers, contexts, a new policy, persistent validation across restarts, multiple workers, production publication and capacity at ten million lines remain unqualified. The writer and replay share algorithms, so a common defect is possible. Keep the independent full controls.

Rollback consists of closing the private session and using the [previous mixed writer and verifier](../graph-delta/run.sh) with their own archive. There is no production migration.

## Reproduce

From the repository root, verify the recorded observations, then exercise the evidence mutations.

```sh
trial=experiments/sir-shadow/declarations
bash "$trial/run.sh" verify
node "$trial/mutations.cjs"
```

For fresh runs use the locked dependencies, Node with SQLite and Zstandard, and the pinned `NARYS_JENA_BIN` installation. History also needs the original authorized `PIN` acquisition, Git objects and `NATIVE_CONTROL`. The runner prints an ignored private directory. Keep source, databases, keys and raw logs there. Remove it after inspection.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```
