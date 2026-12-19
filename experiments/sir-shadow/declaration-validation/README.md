# Incremental declaration verification on original compact pages

**Keep the declaration selector on the original pages in the shadow.** It reduced the verification work on both edits and preserved the tested semantics. The timing criterion failed. Keep the independent full controls and hold production promotion.

This comparison isolates declaration selection. Neither arm changes the physical layout. It extends the [earlier diagnostic](../declarations/ISOLATION.md) with repeated controls in reverse order and full historical export after verification.

## Work on the two edits

Both arms read the same closed archive. The control checks the declarations for every file and already skips unaffected bodies. The candidate selects the declarations necessary for each edit. Counts for declarations include their supporting spans.

| Measure                                           | `0355fa0` control |  Candidate | `521ffd9` control | Candidate |
| ------------------------------------------------- | ----------------: | ---------: | ----------------: | --------: |
| Declarations and support records checked          |            63,667 |     29,351 |            63,704 |     2,897 |
| Complete declaration groups checked               |               437 |         97 |               437 |        20 |
| Owners with no selected records                   |                 0 |        217 |                 0 |       388 |
| Subjects sent to graph validation                 |           277,629 |    243,313 |            88,440 |    27,633 |
| Associations checked                              |            19,265 |      8,753 |            19,278 |       959 |
| Triples in the selected graph                     |         1,884,916 |  1,677,644 |           554,505 |   188,544 |
| Distinct member slots loaded                      |           410,680 |    257,840 |           315,284 |    32,262 |
| Archive block reads                               |            13,687 |     11,047 |             7,079 |     2,563 |
| Compressed member bytes loaded across both stores |        21,185,549 | 16,733,437 |        10,023,515 | 1,585,792 |

Summed across the edits, this saves 74.7% of the declaration checks, 26.0% of the subjects, 34.5% of the archive reads and 41.3% of the compressed member bytes loaded. Independent replay loaded exactly the same 4,516,567 and 477,372 member bytes in the two arms. The savings come from reading less of the candidate archive. The planner still rebuilt 634 and 216 bodies and visited 7,215 and 7,221. Each edit built seven compiler programs.

[Instrumentation](trial.cjs) counts archive block cache misses across all block types. It separately records member loads in the archive and replay, including repeated decompressions. Distinct slots count each typed member digest once per revision across the two stores. These are logical reads and compressed payload bytes. The OS may cache the underlying disk reads.

The earlier [split-page experiment](../declarations/README.md) removed another 3,100 and 1,384 distinct slots per edit. It required 21,543 and 3,432 archive reads and added 802,816 bytes to the archive. Those are historical work counts. Only the two original-layout verifiers were timed together in this trial.

## Performance

Rows are in run order. Each verifier starts in a fresh process. Times are seconds, RSS and scratch are MiB. CPU and peak RSS refer to Node and exclude the Jena process. Scratch is the largest sample at a verification boundary. Timings include validation and independent replay. They exclude acquisition, staging and separate export. OS cache state and other host activity were uncontrolled.

| Run                                 | Seed `4c7f0ab` | `0355fa0` | `521ffd9` | Rebind `a3aca3a` |  Edits | Edit CPU | All four | Peak RSS | Scratch |
| ----------------------------------- | -------------: | --------: | --------: | ---------------: | -----: | -------: | -------: | -------: | ------: |
| [Candidate 1](results/first.jsonl)  |         214.24 |     83.71 |     21.05 |             0.29 | 104.75 |   102.89 |   319.28 |    2,463 |     252 |
| [Control 1](results/control1.jsonl) |         171.19 |     82.49 |     46.92 |             0.44 | 129.41 |   136.05 |   301.05 |    2,697 |     252 |
| [Control 2](results/control2.jsonl) |         174.15 |     54.07 |     19.95 |             0.20 |  74.02 |    79.28 |   248.37 |    3,221 |     252 |
| [Candidate 2](results/second.jsonl) |         131.55 |     40.06 |     15.42 |             0.19 |  55.48 |    63.74 |   187.23 |    3,105 |     252 |

Both pairs favored the candidate on the two edits together. Wall time fell by 19.1% and 25.0%. Node CPU fell by 24.4% and 19.6%. The [timing criterion](PLAN.md) required the slower candidate to beat the faster control. **It missed** at 104.75 versus 74.02 seconds. The larger edit alone took 1.22 seconds longer in the first pair. Cold and total wall time regressed in pair one and improved in pair two. With such wide variation, these two pairs cannot establish a dependable speedup or a general memory benefit.

All four processes read 80,815 archive blocks on the seed. Each did the full first check and the independent replay, analyzing 7,194 bodies twice. On the unchanged revision, all four read two blocks, loaded no member payloads and made zero body analysis or Jena calls. Each process spent an additional 0.15–0.35 seconds acquiring the four inputs.

The [original writer](results/history.jsonl) took 52.18 seconds in total for its four build operations, plus 0.29 seconds for acquisition and 0.20 seconds for release setup. Its closed archive matched the previous 54,722,560 bytes. The last revision added no content or index blocks. The runner checked the same archive digest before and after each trial.

The next cost to investigate is independent replay. It took 61.37 and 25.85 seconds across the two edited revisions, or 58.6% and 46.6% of the candidate times. Capture a breakdown of the compilation, assembly and validation work on a controlled host before changing storage again. Retain the full verification oracle.

## Equivalence and failure checks

The [checker](verify.cjs) compares the four [historical exports](results/history-wire.jsonl) with the [independent cold proofs](../admission/results/cold.jsonl), [original full analysis](../reuse/results/history-full.jsonl), [historical byte digests](../export-split/results/prior-wire.jsonl) and a fresh read of the [signed bindings](results/bindings.jsonl). Both measured candidates produced identical selection, validation counts, witnesses and inventory. Their selected statements match the prior diagnostic. The private checks bind this implementation, so their commitments differ from the diagnostic. The complete comparison used existing pinned independent proofs. Only the last candidate process exported the four complete documents, after all timed checks.

| Revision  | Verified spans | Retained excerpts | Canonical bytes | Export time (s) |
| --------- | -------------: | ----------------: | --------------: | --------------: |
| `4c7f0ab` |        173,423 |            95,632 |   1,634,113,263 |           46.78 |
| `0355fa0` |        173,920 |            95,942 |   1,639,367,149 |           47.58 |
| `521ffd9` |        174,106 |            96,093 |   1,641,839,421 |           44.26 |
| `a3aca3a` |        174,106 |            96,093 |   1,641,839,421 |           34.21 |

Each export matched both identifiers, ordered records, associations, coverage, provenance, supports, retained evidence, content and index roots, byte count and canonical file digest on readback. The last two revisions share the same content and index roots. They have distinct public IDs and byte digests. The 6,557,159,254 exported bytes were temporary. Exports took 172.83 seconds with a largest sampled scratch size of 2,017 MiB. The [ten generated revisions](results/generated-wire.jsonl) also passed full schema decoding and reconstruction. The large historical files used the streamed proof and readback checks.

The [evidence mutations](mutations.cjs) rejected all 35 modified observations, including an old diagnostic commitment, omitted loads, shifted replay bytes, a lost relationship, a changed historical binding and a false public identity. Restoring the original evidence passed.

The [session suite](session.test.cjs) passed [35 tests](results/checks.txt) with no skips. It reruns the 30 original compact controls with the new session. Five additional checks cover 500 generated dependency graphs with cycles and multiple dirty owners, ambiguous module ownership, a different valid source span substituted in an unchanged declaration, a split page at the same logical address, and six revisions of a second program. Both a complete verifier and the candidate rejected the substituted evidence. The second program changes a shared type without moving its source positions, re-exports it through a chain, adds and removes a missing implementation, reverts and then rebinds. All six historical exports in reverse order matched fresh complete checks and kept distinct public identities.

Workspace typecheck, unit tests, boundaries, build and lint used passing Turbo cache entries. Formatting passed. Fresh targeted runs passed 130 worker tests in seven files and four selected app ontology integration tests. The filter excluded ten other ontology tests. This isolated trial did not exercise the production API, browser, SQL publication or deployment.

## What this qualifies

The [plan](PLAN.md) fixes the input, order, ceilings and rejection criteria. The [candidate session](session.cjs) uses the [original builder](../assembly/build.cjs), [reader](../qualification/reference/reader.cjs), [replay](../graph-delta/replay.cjs) and [sealed exporter](../graph-delta/export.cjs). It uses the [declaration selector](../declarations/partition.cjs) and [accounting](../declarations/slice.cjs) with the original member vector. A slot lookup can decompress up to 128 consecutive mixed records. The verifier can skip a whole page when it needs none of those records. It never writes a new format, converts the archive or grants publication rights.

A complete first check establishes the basis. Replay rebuilds the content root and postings from the selected input in a separate store. On edits the selector rechecks changed owners, direct consumers of changed targets, global obligations, and connected chains of nonterminal references in both directions. A terminal outside that set still needs its exact supporting spans. The verifier reconciles the newly checked facts with the inherited declaration and body contributions, including inverse links. It reruns the ontology checks on the selected graph. The original full check remains mandatory on an unqualified scope.

The verifier binds the new combination of code and policy separately. Tickets require the same live session, unchanged archive and authorization for the entire history. A new process starts cold. A private delta has no public snapshot ID. Only a separate export can reconstitute the complete identity. The application, Projection Engine and public contracts are unchanged.

## Scope and next decision

The graph planner still visits every file and cross-file dependency. With `F` files, `E` dependency entries, and `D` reclassified records the planner performs `O(F + E + D)` work plus input hashing, sorting shared reference sets and reading supporting evidence. A shared change can force a complete check. Cold verification and full export still process the entire graph. The candidate and replay share builder algorithms. The retained independent reference and complete comparisons are essential to detect shared defects.

This study covers the pinned deterministic TypeScript profile on one host. It cannot establish multiworker safety, durable reuse across restarts, general support for other producers or contexts, or capacity at ten million lines. No production migration is required. Close the private session to discard its state. The [control](../graph-delta/session.cjs) can reopen the same original archive and start from the seed.

## Reproduce

From the repository root, verify the recorded results offline and challenge the checker.

```sh
trial=experiments/sir-shadow/declaration-validation
bash "$trial/run.sh" verify
node "$trial/mutations.cjs"
```

Fresh runs require locked dependencies, Node with SQLite and Zstandard, and the matching `NARYS_JENA_BIN` installation. History also requires the original Git objects, authorized `PIN` acquisition and signed `NATIVE_CONTROL` store. The runner checks the predecessor pins and archive digest, and prints an ignored private directory. Keep source, logs, databases and keys private. Remove the run directory after inspection.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```
