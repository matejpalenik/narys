# Compact assembly on changed revisions

**Keep this as a shadow writer.** Both real edits reused compact files and reconstructed the same historical semantics. The writer produces a private candidate. Only the separate verifier has access to independent admission evidence. The experiment grants no authority to open a new revision in the application.

The [plan](PLAN.md) fixes the hypothesis, controls, inputs, budget and failure conditions at `12a100c`. The [matched comparison](CONTROL.md) isolates the cost of assembly. The production extractor, public identifiers, policy, reader and admission requirements remain unchanged.

## What changes

The [previous trial](../dependencies/README.md) reused local analysis and some validation work, then constructed a full draft on each miss. Here an eligible body can contribute a list of compressed fragment references. Unchanged files can keep their existing compact member pages, associations, coverage, evidence and adjacency lists. The [trial driver](trial.cjs) blocks the full draft, global provenance construction, snapshot hashing and admission APIs in the writer process.

1. [Bind the inputs](build.cjs). Check the ordered file and inventory digests, project roots, compiler, producer, schema, ontology, policy, repository and authorization generation. Check access to the prior revision, the content basis and the new revision. Repeat the checks before committing. A whole-input hit appends a private revision binding without invoking the compiler.
2. [Collect compiler output](compiler.cjs). Use the pinned TypeScript worker in a dedicated process. A checked adapter substitutes the sink and body wrapper and counts program construction in memory. Only the trusted worker code is transpiled. The current syntax and symbol checks run before reuse. Re-resolve calls, including previous misses, receiver evidence and SQL observations. Replay a changed binding. Analyze from source when the body cache declines reuse, including cleanup transitions.
3. [Assign local positions](layout.cjs). Stage ordered runs for declarations and individual bodies in a [disposable SQLite file](scratch.cjs). Keep first occurrences and reject conflicting duplicates. Recount changed runs, remove obsolete slots and install current ones before resolving references. Use a private fixed revision for compiler keys. The existing codec encodes revision and record references as typed slots. No source text is rewritten.
4. [Compose changed files](compose.cjs). Check prior reference positions and association evidence dependencies. Emit member vectors before relations. Verify spans in rebuilt files. Recompute the retained evidence when either the member vector or incoming citations change. [Rebuild affected adjacency lists](edges.cjs) using the contributing chunks and their relative order in this revision. Update the [existing persistent index](../qualification/reference/activate.cjs) from the changed directories.
5. Commit the content root, lookup root and revision row together in the private SQLite archive. Refuse a stale predecessor. A failed operation closes the worker generation. Scratch can be discarded. The resulting store contains no admission grants.

A file is a storage unit keyed by its primary evidence path. The file count includes an owner for rows without a source path. A file can require re-encoding when another file changes, even when its own input bytes stay fixed.

## Work on the four authorized revisions

Counts matched across the two incremental runs. A rebound body reuses syntax but replays its events for a different binding. The skipped bodies still underwent eligibility and call checks. The final commit changes the revision while leaving the selected inputs unchanged.

| Commit    | Analyzed / visited bodies | Skipped | Rebound | Encoded files | Encoded / total records | Edge targets rebuilt | New content / index blocks |
| --------- | ------------------------: | ------: | ------: | ------------: | ----------------------: | -------------------: | -------------------------: |
| `4c7f0ab` |             7,194 / 7,194 |       0 |       0 |           437 |       491,658 / 491,658 |                  437 |             28,641 / 4,535 |
| `0355fa0` |               634 / 7,215 |   6,493 |      88 |            48 |       156,286 / 493,225 |                   53 |                3,796 / 379 |
| `521ffd9` |               216 / 7,221 |   7,003 |       2 |             6 |        19,561 / 493,944 |                   16 |                1,829 / 118 |
| `a3aca3a` |                     0 / 0 |       0 |       0 |             0 |             0 / 493,944 |                    0 |                      0 / 0 |

Across the two edits the writer encoded **175,847 of 987,169 records**, a reduction of **82.2%**. It received 266,667 record emissions before deduplication, including current declarations. It checked 59,437 source spans, recomputed 11,629 retained excerpts and processed 1,365,009 edge contributions. The indexer scanned 44,331 and 15,426 records respectively. Re-encoding a file can still reproduce its prior compact bytes. The index can skip those bytes.

## Measured performance

Wall times are seconds, except the unchanged column. Peak RSS is the process high-water mark over a history. For the streaming controls it is the maximum over fresh processes.

| Writer                                                |   Cold | Edit 1 | Edit 2 | Unchanged | Both edits | CPU for edits | Peak MiB |
| ----------------------------------------------------- | -----: | -----: | -----: | --------: | ---------: | ------------: | -------: |
| [Incremental 1](results/one.jsonl)                    |  40.14 |  22.98 |  16.80 |     48 ms |      39.78 |         51.01 |    1,664 |
| [Incremental 2](results/two.jsonl)                    | 147.58 |  79.96 |  53.50 |    105 ms |     133.46 |         98.72 |    1,424 |
| [Same compiler, full assembly](results/matched.jsonl) |  36.50 |  32.04 |  58.78 |     63 ms |      90.82 |        117.30 |    2,854 |
| [Full stream 1](results/stream.jsonl)                 |  48.70 |  63.22 |  64.27 | 59,059 ms |     127.48 |        191.82 |    1,195 |
| [Full stream 2](results/serial.jsonl)                 |  39.16 |  62.39 |  62.33 | 59,058 ms |     124.72 |        189.71 |    1,192 |

The [matched control](control.cjs) keeps the same compiler, call checks, body reuse, SQLite archive and persistent index. It clears the local slot directory and withholds previous file descriptors from the composer. For both edits combined, composition took **11.49 s and 42.18 s** incrementally and **66.17 s** with full assembly. The incremental compiler took **27.90 s and 90.39 s**. It constructed seven programs on each changed input. The same compiler work took 24.09 s in the matched control. Both incremental runs spent less CPU time on the two edits overall than this control. The slower run took longer in wall time.

These are single-machine measurements on Darwin arm64 with Node 26.14.0 and a 7,850 MiB heap limit. The incremental trials and matched control ran sequentially. The one-minute machine load average reached about 42 during the second trial on a host with ten available CPUs. The second incremental run was slower than both streaming controls for the two edits combined. Both incremental runs used more peak memory than the streaming controls. The work reduction is repeatable. A reliable speedup, especially for cold builds, remains unverified.

- Writer totals include explicit garbage collection, input planning, compiler work, composition, indexing and local commit. The incremental runs spent an additional 60 and 192 ms on release setup and 310 and 713 ms on input acquisition across four commits. The matched control spent another 151 ms on setup and 223 ms on acquisition. Process startup and opening the empty scratch database are outside the totals.
- The [streaming writer](../qualification/reference/publish.cjs) uses a different compiler schedule, thread transfers and a temporary public ID handoff. Some small local checks overlapped those reference runs. The [preceding admitted path](../dependencies/README.md) includes full validation on misses. Its 285.13 s and 230.85 s for the edits have a different scope. The shadow has no end-to-end admission timing.
- The incremental archive reached **54,722,560 bytes** against **54,542,336 bytes** for the streaming store. A separate [inventory check](inventory.cjs) compared the keys and compressed bytes of all 39,298 content and index blocks in sorted key order. All [inventories](results/inventory.jsonl) matched. SQLite layout and auxiliary tables can change the file size. The incremental writer also left **146,538,496 bytes** of disposable staging and observed an edge database of up to **54,124,544 bytes** before deletion. These are file sizes sampled at stage boundaries. Journals and intermediate peaks are excluded. The unchanged revision added a binding even though the archive file did not grow.
- [Full exports](results/audit.jsonl) took 133.36, 122.04, 116.90 and 78.79 s separately. Their external sort wrote 1,062,732,990 bytes in total. The [second run](results/roots.jsonl) and the [matched control](results/matched-roots.jsonl) checked signatures and blocks separately. A signature check on an existing historical revision cannot validate a new result by itself.

## Evidence and limits

- [Independent comparisons](verify.cjs) use the pre-existing [full Narys results](../reuse/results/history-full.jsonl), [prior dependency-aware worker](../dependencies/results/first.jsonl) and the original signed native history. Both fresh streaming controls rebuilt all members on all four commits. The comparison with a complete draft and Jena on Narys uses those earlier controls. This study did not run another full Narys admission.
- [A separate process](audit.cjs) opened each finished archive without compiler scratch. It checked the independent signature against the **new** revision, producer run and both roots, and checked every stored block digest once per archive. One incremental archive also underwent a complete [compatibility export](../reuse/audit.cjs) for every revision. This compares draft.4 snapshot and v1 assembly identities, input scope, ordered collections, source spans and retained excerpt bytes. Across four snapshots the reader matched 1,972,771 records, 77,040 associations, zero contexts, 59,887 coverage assessments, four producer runs, 77,040 association support entries and 11,703,107 provenance assertions. It matched 695,555 source span digests and checked all 383,760 retained excerpts byte for byte. Totals include repeated data across snapshots. The second incremental archive and the matched control repeated the signature and physical checks.
- [Generated controls](results/controls.jsonl) used fresh independent admissions. The [ten revisions](../dependencies/cases.cjs) cover local edits, signature and shared type changes, a missing implementation that appears, resolution changes, rename, delete, ambient changes and a comment. Compare [assembly](results/small.jsonl) with [exports](results/edits.jsonl). [Focused tests](results/checks.txt) include clean rebuilds, deletion and reversion, changed authority, stale roots, rollback, private-only access and corruption.
- An early sink assumed the association source existed at emission. A route can precede its application. The writer now defers ownership while preserving position. A later [three-file counterexample](support.test.cjs) showed a relation could retain a stale citation when a target's evidence moved in a third file. The writer now detects moved slots across all owners before checking support consumers. Both file orders pass. The pilot ran across that code change, so its measurements are excluded. Before the final runs, the checker was corrected to take association and coverage counts from the full reference. The streaming writer reports partial indexing work for those collections.
- This is a local, single-generation, deterministic TypeScript profile. It uses the [existing input scope](../reuse/scope.cjs). Frontend facets, resolution contexts, additional origins, multiple producers and model-generated contributions remain outside this profile. A private compiler namespace is only valid for a producer whose choices are independent of public ID order. Fail closed on unsupported input. Require independent validation on every new input before serving it.

## What still scales with repository size

On a whole-input hit, reading and hashing all selected bytes and inventory names still takes linear work. On a miss, the worker still constructs compiler programs, analyzes declarations and visits all callable owners. It checks all relevant call dependencies, scans run descriptors, references and citation metadata and rebuilds file, input and ordering directories. Member encoding scales with the total size of invalidated files. Edge joins depend on all contributors to affected targets. High fan-in, a dominant file or a change that moves many slots can still require nearly all records. Relative ordering also requires sorting and can revisit an owner's ranges at multiple targets.

The worker retains compiler state, declarations, body cache entries, lookup maps, descriptors and dependency metadata in memory. Deduplication, citations, associations and some sort buffers can grow with the largest owner. The disposable SQLite store holds compressed chunks and a local record directory. It can retain unused space, and the worker keeps path and vocabulary keys for its lifetime. There is no measured hard memory bound or qualification for ten million lines, multi-worker recovery or concurrent publication.

**Next experiment.** Test whether the writer can supply independently checkable deltas for admission. Retain the full verifier for global checks, missing dependencies and new policies. Test omissions, moved supports and changed negative lookups against full rejection behavior. Measure the complete path through admission separately from assembly. To roll back, discard the private trial directory and continue using the existing pipeline.

## Reproduce

From the repository root with the locked dependencies, run the offline check without access to any private source.

```sh
trial=experiments/sir-shadow/assembly
bash "$trial/run.sh" verify
```

For new measurements use Node with SQLite and Zstandard, the pinned `NARYS_JENA_BIN` and a local private scratch directory. The history also requires the original authorized `PIN` acquisition, Git objects and `NATIVE_CONTROL` signed archive. The runner creates a new ignored directory and prints its path. Keep input metadata, keys, receipts, source, archives and raw logs private. Remove the disposable trial directory after verification.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```
