# Checking a changed graph without enumerating every body

**Keep this as a shadow.** Both historical edits avoided a complete walk in the private verifier. The declaration graph, relation set, current compiler context and input inventory still require global work. A private result cannot authorize a read or a publication. [ADR-0029](../../../docs/adr/adr-0029-immutable-revision-comparison.md) remains in force. No public schema or production code changed.

## Local results

The [earlier verifier](../export-split/README.md) recomputes all public members and visits every term during a changed private check. The new path preserves the prior complete seed, replays the producer in separate scratch, and checks changed bodies plus the declaration graph. Both edit passes had lower combined wall time than the original control. The [additional unchanged control](REPEAT.md) tests sensitivity to machine load. Runs appear in measurement order. Times in seconds exclude canonical export. Peak Node RSS and sampled scratch use MiB.

| Verification                           | Initial `4c7f0ab` | Edit `0355fa0` | Edit `521ffd9` | Rebind `a3aca3a` | Both edits | Edit CPU | All four | Peak RSS | Scratch |
| -------------------------------------- | ----------------: | -------------: | -------------: | ---------------: | ---------: | -------: | -------: | -------: | ------: |
| [Prior](results/matched.jsonl)         |             70.83 |          49.10 |          74.32 |             0.73 |     123.42 |   148.11 |   194.98 |     3316 |     148 |
| [New 1](results/first.jsonl)           |            108.84 |          49.76 |          21.63 |             0.20 |      71.39 |    75.80 |   180.42 |     3127 |     252 |
| [New 2](results/second.jsonl)          |            122.50 |          45.86 |          22.86 |             0.19 |      68.72 |    73.31 |   191.41 |     3098 |     252 |
| [Prior repeat](results/repeated.jsonl) |             92.51 |          66.57 |         104.31 |             0.41 |     170.88 |   202.15 |   263.81 |     2875 |     148 |

The slower new edit pair took 42.2% less wall time than the faster prior pair. Both new runs used at least 48.8% less Node CPU for the edits. The four-revision wall-time improvement shrank to 1.8–7.5% against the faster prior run once setup was included. The controls differed by 47.46 seconds on the edits alone. Treat the size of the gain as provisional. There is no consistent peak-memory win.

The [writer](results/history.jsonl) staged the four revisions once in 49.36 seconds of build time, including 22.29 seconds for the two edits. Source acquisition was 0.19 seconds for staging, 0.14 and 0.18 seconds for the new passes. The seed includes two passes over 7,194 bodies. The private rebind performed two block reads, zero member fetches, zero body analyses and zero ontology invocations. Each edited revision still built seven TypeScript programs and ran all three Jena queries. The extra replay store and compiler scratch are temporary verifier costs. The stored archive still occupied 54,722,560 bytes across all four revisions.

All [four historical exports](results/history-wire.jsonl) reproduced the earlier byte lengths and SHA-256 digests, including the rebind. Ordered records, association supports, coverage, runs, intrinsic facts, span and retained evidence checks, lookup roots, bindings and both IDs matched the [cold proofs](../admission/results/cold.jsonl) and the [pinned full analyses](../reuse/results/history-full.jsonl). This covers 1,972,771 record instances and 11,703,107 intrinsic assertions across the four revisions, counting repeated content. Private export wrote, flushed and reread 6,557,159,254 bytes. It added 243.08 seconds, including 129.13 seconds on the edits, and sampled up to 2,017 MiB of export scratch. The second verification plus sealing, both rounds of acquisition and export took 434.87 seconds. The [ten generated exports](results/generated-wire.jsonl) also passed the ordinary schema decoder and reconstruction check. The large files were compared by digest and semantic inventory.

The local cost trade-off is clear. The first changed revision was slower than the first control in one trial. Cold setup and scratch space increased. The smaller edit benefited most. Two runs per path on one shared workstation cannot establish service latency, multi-worker behavior or production readiness. To reduce the remaining work, test independent declaration pages and incremental validation of the declaration graph against this same full control.

## What the edit path skipped

Both passes returned identical per-revision verification proofs and counters. A file can contain many bodies, and a call binding can reopen another file. Changed and dependent file counts refer to the current 437 partitions, including metadata.

| Observation                                  |             `0355fa0` |           `521ffd9` |
| -------------------------------------------- | --------------------: | ------------------: |
| Changed files plus referring files           |               48 + 34 |               6 + 3 |
| Files with omitted records                   |                   297 |                 370 |
| Classified member rows                       |               156,286 |              19,561 |
| Logical rows checked / total                 |     277,629 / 493,225 |    88,440 / 493,944 |
| Distinct compact page slots fetched          |       410,680 (83.3%) |     315,284 (63.8%) |
| Source spans checked / total                 |     100,574 / 173,920 |    37,041 / 174,106 |
| Retained excerpts revisited / total          |       47,593 / 95,942 |      5,244 / 96,093 |
| Current intrinsic assertions / total         | 1,634,702 / 2,925,952 | 502,313 / 2,930,235 |
| Reused inverse body links included in totals |                 3,692 |               6,953 |
| RDF triples sent to fresh Jena / full graph  | 1,884,916 / 3,404,670 | 554,505 / 3,409,492 |
| Body analyses / compiler owners visited      |           634 / 7,215 |         216 / 7,221 |
| Records read to regenerate posting lists     |                44,331 |              15,426 |
| Candidate + local replay block reads         |        13,687 + 2,092 |         7,079 + 390 |
| Prior candidate block reads                  |                37,239 |              36,829 |

The [trial](trial.cjs) counts distinct member-page contents returned by the compact block reader across both stores. This includes rows colocated with declarations, even when the validator never expands them. It excludes producer scratch and counts duplicate fetches of the same page only once. The prior graph engine already retained some triples. A smaller validation graph can still cause **more** Jena writes. For example, on `0355fa0` the prior engine wrote 255,131 triples. The shadow sent 1,884,916 to a fresh engine. These figures explain why fewer semantic checks alone cannot guarantee lower latency.

## Falsification and limits

The [frozen plan](PLAN.md) uses the authorized four-commit selection and the [ten generated inputs](../dependencies/cases.cjs). Both paths start with fresh processes against the same staged batch. Budgets were 7,850 MiB for Node and 8,500 MiB for Jena on history, 2,048 MiB for Jena on generated cases. The benchmark includes forced Node garbage collection and all per-request preparation. Startup, acquisition, staging and export are separate. CPU and peak RSS are for Node, excluding the JVM. Scratch is a sample before cleanup and can miss the high-water mark. No production service or database was changed.

Three development attempts are excluded from the final timing runs.

- The first generated run always used the full verifier because its JVM budget changed the installation identity. Separate the pinned rule-source fingerprint from the required full runtime check. The runtime is still verified before and after each request.
- The second attempt failed on an unfrozen selection. Freeze it with the same canonical utility as the full checker.
- The next attempt verified the selected graph but failed the first changed export. The first generated edit counted 1,580 intrinsic assertions instead of 1,582. Two callable-to-root relationships belonged to omitted bodies. All nine generated edit totals disagreed before correcting that boundary. The export comparison caught the error even though the reduced graph passed its own domain and ontology checks.

An earlier inspection also found operation implementation bindings that cross a naive body cutoff. The classification follows the referenced declaration or call occurrence. Unknown kinds or unqualified edges force a full check. The generated examples still fetched every small member page, even when the logical checks skipped many rows. They establish correctness cases only.

All [30 tests](results/checks.txt) passed. The [suite](session.test.cjs) exercises real sessions, mutations with internally consistent replacement headers, missing blocks, changes to a skipped body, profile invalidation, access loss, prior authorization, stale tickets, schema and fact mutations, export interruption and cleanup. The [offline verifier](verify.cjs) rejected all 24 [observation mutations](mutations.cjs). An inconclusive speed comparison does not hide a correctness failure.

## What gets checked

1. **Establish the baseline.** The first input goes through the [full private verifier](../export-split/native.cjs), including the monolithic TypeScript producer, exact order, spans and excerpts, control flow, coverage, provenance, assembly v1, adjacency and postings. Start a [second, private replay](replay.cjs) from the authorized source. It uses the pinned [streaming compiler and assembler](../assembly/build.cjs) with separate scratch and no writer cache, candidate edit hint or expected root. Compare the content root, lookup root and producer metadata. Read and verify every newly derived block in the read-only batch. A root by itself cannot establish availability.
2. **Reproduce the change.** On each edit the replay rechecks current declarations, symbols and resolution, including prior misses. Its ordered slots, associations, evidence retention, incoming contributions and indexes use the existing incremental algorithms. Check the roots and all new block bytes again. A previously read key can be reused only in the same sealed database generation. The original source, run and release checks still apply to every request.
3. **Establish the verification boundary.** [Partitioning](partition.cjs) retains the source revision, every declaration, module resolution, operation, registration, association and its supports, and the referenced spans. Bindings for declared operations belong in this set. A binding for a call in an executable body belongs to that body. Keep local placement, transition, cleanup and guard endpoints together. The only mapped inverse field, the control point's region, must stay inside. Keep each gap and its assessment with the subject. Check all cross-file destinations, including evidence slots. Revisit the entire file when its ordered content, compact vectors, input bytes, retained evidence or exposed spans change. A change to a file targeted by a call binding also reopens the referring file. This last rule is conservative.
4. **Validate the selected records.** [Read the selected slots](slice.cjs) directly, restore their relative producer order, compare fully revisited rows to compiler scratch, rederive public record references and check retained byte slices. Use the same frozen inputs, schema, domain checks, deterministic provenance mapping and structural checks as the reference. Run all selected Jena queries and shapes over this closed selection in a fresh scope. This avoids comparing a small graph with an old full fingerprint table. The previous successful check supplies the obligations for omitted bodies. Their outgoing boundary references end at checked declarations and spans. All structural containment, module topology and registration constraints remain global.
5. **Account for boundary facts.** The RDF mapper puts a body root on its owning callable. During a complete visit, confirm the actual inverse statement and count it with the local root for later reuse. Its owner, target and deterministic support are co-located and bound to the same file. On an edit combine these counts with current statement counts and previously checked local subjects. Counts are an additional consistency check. They cannot establish semantic identity.
6. **Keep the result private.** The [session](session.cjs) checks the source, trusted release, archive stamp and access to the target and prior inputs before and after the operation. Only one request can run at a time. Any validation failure destroys the generation. Export requires a sealed session, the original opaque ticket, a fresh authorization check and exact input. An unchanged input rechecks its binding and both roots without replaying the graph.

The private edit commitment covers the rederived compact roots, run, origin, environment, previous content root, inventory and current statement witness. The session owns the proof. A digest supplied by a caller has no authority. The [compatibility consumer](export.cjs) computes the complete ordered witness, assembly-v1 ID, public snapshot ID and full JSON from the closed store. Delta checks defer the revision-dependent assembly and whole-document sequence digests to this step. They never substitute a synthetic ID. Production admission would still need both identities and its full checks. The independent full controls remain a qualification requirement.

## Scope of the argument

The [policy gate](partition.cjs) pins the domain, ontology and schema and operates within the existing deterministic TypeScript profile. The release guard independently checks executable and runtime identity, including JVM configuration. Unsupported boundaries, changed profiles and absent reusable records require the full verifier. Contextual and frontend records, other producers and external origins remain outside this shadow. An input or release outside the existing session contract is rejected. No branch depends on repository name, path pattern, commit ID or benchmark size.

The isolation argument depends on the audited mappings, placement rules, coverage ownership and pinned shape and query dependencies. It is not a general rule for arbitrary SHACL or SPARQL. The replay shares compiler and storage algorithms with the writer. A common defect could affect both. The cold comparison, matched predecessor and independent wire results test those assumptions for these inputs. Do not substitute this experiment for the full verification protocol on other inputs.

## Work and storage limits

Let `N` be the number of records, `G` the global records and associations, `D` the records in reopened files, and `T` the selected RDF terms. A cold generation still covers `N` and pays for a second compiler pass. A qualified edit visits `O(G + D)` records and relationships in the semantic check. Restoring relative order costs up to `O((G + D) log(G + D))`. The mapper processes the selected terms and support bytes. The ontology engine receives the selected graph, with query cost dependent on its structure. A high-impact change can reopen all files.

The planner still reads the source selection, visits compiler owners, checks cross-file bindings and handles file and order descriptors. Index work includes changed posting pages, incoming relationships and global class-directory maintenance. Process-local state includes compiler caches, per-file boundary sets and compact scratch for the whole current generation. The authorization chain costs `O(history length)` per request in this experiment. Canonical export still visits every record and emitted fact. Shared pages can greatly exceed the selected slot count. None of these measurements establishes change-proportional total time, bounded worker memory or capacity at ten million lines.

## Repository checks

At the candidate worktree, the root type check, unit tests, boundary checks, builds and lint passed with cached Turbo results. The root format check and direct shadow Prettier and syntax checks passed. Fresh targeted runs passed 130 worker tests across seven files and four selected application ontology integration tests. The name filter excluded ten other ontology tests. No production API, UI, SQL, model or publication path was modified or qualified. The results are local engineering evidence only.

## Reproduce

From the repository root, replay the evidence checks without opening a source repository or a database.

```sh
trial=experiments/sir-shadow/graph-delta
bash "$trial/run.sh" verify
node "$trial/mutations.cjs"
```

For fresh runs use the locked dependencies, Node with SQLite and Zstandard, and `NARYS_JENA_BIN`. History needs the original authorized `PIN` acquisition, Git objects and `NATIVE_CONTROL` store. The runner prints the ignored private directory. Keep databases, keys, source and raw logs there. Remove it after inspection.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```

To roll back, discard the private session and select the [previous verifier](../export-split/run.sh). No migration is needed.
