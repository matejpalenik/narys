# Incremental provenance and schema verification

**Keep this in the shadow.** Both fresh sessions reduced full record and fact checks on both real edits and matched the reference evidence. The repeated timing criterion failed. The evidence supports a reduction in verification work. It does not establish a reliable speedup.

This experiment changes only the validator in the [closed-archive trial](../admission/README.md). Read the [frozen design](PLAN.md) for the controls and resource limits. The application cannot serve these results. No public identity, production validation rule or storage format changed.

## What was measured

The first revision starts each verifier. Two commits change the selected source. The fourth revision has the same selected inputs as the third. For the last revision all three passes created a private binding with two native block fetches. A separate cold control established the fourth revision’s public IDs.

| Revision  | Full record checks | Reused record checks | Reused subjects | Full fact checks | Reused fact checks | Nonlocal subjects |
| --------- | -----------------: | -------------------: | --------------: | ---------------: | -----------------: | ----------------: |
| `4c7f0ab` |            491,658 |                    0 |               0 |        2,916,685 |                  0 |            95,350 |
| `0355fa0` |            193,531 |              299,694 |         285,091 |        1,284,960 |          1,640,992 |            95,629 |
| `521ffd9` |            185,295 |              308,649 |         294,032 |        1,227,197 |          1,703,038 |            95,735 |
| `a3aca3a` |                  0 |                    0 |               0 |                0 |                  0 |                 0 |

On the two edits, 608,343 of 987,169 complete record checks (61.6%) and 3,344,030 of 5,856,187 per-fact checks (57.1%) were reused. The validator still ran 2,669,080 individual field checks on the reused records. All 191,364 subjects with incoming assertions or associations went through complete provenance checking. The cache reached 262,144 entries at the initial revision. It skipped 76,120 insertion attempts there and 77,096 and 77,465 on the edits. The `evicted` counter measures skipped insertions, including possible repeat keys.

A reused record avoids the complete Ajv record validator. It still needs its current identity and reference fields checked. A reused assertion avoids the second local mapper and the per-fact validation loop. Each assertion still appears in the ordered fingerprint and canonical sort. The totals count occurrences across snapshots. The totals measure verification work. Timing and memory require separate measurements.

### Performance

Times are seconds. Maximum Node RSS and the largest end-of-check scratch sample are MiB. The paired edit totals isolate the two changed inputs.

| Session                           |  Start | Edit 1 | Edit 2 | Rebind | Edit time | Edit CPU | Peak RSS | Scratch |
| --------------------------------- | -----: | -----: | -----: | -----: | --------: | -------: | -------: | ------: |
| [New 1](results/first.jsonl)      | 120.48 |  87.62 |  72.07 |   0.37 |    159.69 |   213.41 |   3189.5 |   351.9 |
| [Previous](results/matched.jsonl) | 102.88 |  85.91 |  95.52 |   0.51 |    181.43 |   233.40 |   2954.5 |   351.9 |
| [New 2](results/second.jsonl)     | 199.19 | 172.40 | 106.09 |   0.37 |    278.48 |   359.94 |   3268.0 |   351.9 |

The two edits took 12.0% less time on the first pass and 53.5% more time on the second than the single run of the previous validator between them. Totals use unrounded timings. The timing criterion in the plan did not pass. All runs include forced collection, current graph validation, source and index checks, the scoped Jena call and both identities. Acquisition, staging, process startup, the external comparisons and publication are outside the timer. CPU and RSS cover only Node. The scratch measurement can miss earlier peaks.

| Selected work on the two edits (seconds)               | New 1 | Previous | New 2 |
| ------------------------------------------------------ | ----: | -------: | ----: |
| Graph and provenance, including writing fact sort runs | 41.00 |    50.72 | 76.57 |
| Public snapshot digest and merge                       | 17.15 |    16.47 | 30.18 |
| Native record comparison                               | 20.33 |    25.25 | 38.41 |
| Index verification                                     |  4.35 |     5.12 |  7.01 |
| Ontology                                               | 34.60 |    44.98 | 52.29 |

All three runs wrote 409.5 MiB of compressed sort data on the edits. The graph and provenance phase includes the fingerprint and the first part of the external sort. It does not isolate assertion verification. Record checks moved out of the envelope phase, and validator initialization moved into the preceding timed interval. The whole-check timer includes both. The first run also spent 10.38 s less in Jena on the edits despite the same number of ontology checks. The phase table omits other work. On this ten-logical-CPU host, the one-minute load average sampled around four during the previous validator run and exceeded twelve during the repeat. This uncontrolled difference limits attribution. The initial checks also varied from 102.88 s to 199.19 s across the three sessions. The results do not establish production latency.

## What the proof covers

1. **Keep the same trust boundary.** [The adapter](adapter.cjs) uses pinned modules in a dedicated local process. It passes a private generation to the [existing admission session](../admission/session.cjs). The release identity includes both new verification modules. A generation is usable only inside a single session for one workspace, repository, authorization generation, compiler, policy, validator and immutable archive. Its domain also binds schema version, analysis mode and the complete ontology selection. A whole-input hit still requires the same checked roots and metadata. No target grant, stored reference answer or candidate-supplied cache is an input.
2. **Check the current schema.** [The verifier](receipts.cjs) specializes closed record alternatives in the pinned schema. It keeps field names and all static values. It numbers only top-level typed record references by first use. Equal references share a number. For example, `[a, b, a]` may rebind to `[x, y, x]`. It cannot rebind to `[x, x, y]`. No text replacement is performed. Literal strings that contain a record ID stay exact. The identity object and each varying field must pass the original Ajv fragment on a hit. Unmapped or unsuitable forms take the full check. The enclosing schema still checks arrays, uniqueness, association supports, coverage, runs and metadata.
3. **Prove the local premise again.** The cold path runs the pinned producer and independent integrity checker. Only a group established entirely by its record can seed a positive fact count. Each current graph traversal rebuilds inverse and association membership before either path can skip the local comparison. An incoming assertion or an association sends the subject to the full proof, even when its record schema was reused. The global validator still inspects the actual statements for current target classifications and evidence. The checked identity, typed grammar and alias pattern preserve direct IRI validity and equality. The same kind and exact literal inputs preserve predicates, literal types and values. The supported mapper does not derive statements from the identity object.
4. **Emit the current facts.** On a hit, bind the current subject, run and ordered evidence. Check support and subject fragments, cardinality and agreement between both traversals. Feed the current statement objects to the same digest and sorting code in their original order. On a miss, validate each fact, uniqueness and the exact generated sequence. Records with facets, extensions or contexts are ineligible for local reuse. The source revision always goes through full verification.
5. **Discard failures.** A cache entry holds a SHA-256 digest and a count. Zero represents record schema verification alone. Positive values additionally cover a direct assertion group. Only the successful predecessor can supply entries. The session installs the new generation after native evidence, lookup directories, global graph checks, Jena, authorization and input checks succeed. A failure closes the session. Both graph traversal and planning still use memory proportional to the structural inventory.

The test adapter checks each substitution boundary before changing it in memory. It deliberately leaves the previous experiment, production libraries and module cache untouched. Production integration would require explicit internal interfaces and a separate review of the reuse rules.

## Verification and limits

- [The comparison](verify.cjs) checks the fresh archives against [earlier controls](../admission/results/), including the prior full analysis and independent exports verified by the preceding suite. The two candidate histories and the matched control must agree on every ordered collection, both IDs on checked inputs, source span and retained excerpt counts, excerpt digest, input scope, content and index roots, and current bindings. The fourth binding has no grant or proof of its own. The full reference established different IDs for that revision.
- The [ten generated revisions](results/small.jsonl) match a new [zero-capacity run](results/base.jsonl), the previous validator and its cold proofs. The two fresh passes took 12.76 s and 13.13 s. With reuse, 2,272 of 2,804 records and 11,257 of 15,891 fact checks used prior results. All 409 nonlocal groups kept the full comparison.
- The [unit and differential checks](receipts.test.cjs) include 256 seeded alias and literal cases, cache pressure, changed ontology selection, malformed bindings, stale cardinality, absent evidence, invalid support and new inverse or association inputs. The [session tests](session.test.cjs) run the previous ten failure and recovery cases against the new path. They also replace a current source reference with a different in-file span after seeding the cache. See [the recorded outcomes](results/checks.txt).
- These checks assume trusted installed code, a private immutable batch and one deterministic structural producer. The validator and controls share the domain rules. The recorded full exports and cold proofs predate this trial. They were checked offline. This trial ran the preceding incremental validator live. Common defects can survive agreement. This run does not qualify mixed producers, model contributions, dependency origins, frontend semantics, publication, crash recovery, concurrent workers or repositories with ten million lines.

### Scaling

For `N` structural records, `F` facts and `B` selected input bytes, a whole-input comparison still reads `O(B)` plus inventory and release metadata. Changed input still visits all records and walks the graph. The incremental validator replaces complete schema work on hits with field checks and replaces the second direct comparison on eligible subjects with current bindings. There are at most 262,144 digest entries per retained generation. The transient key map can grow to `O(N)`. Admission still emits `O(F)` facts and the canonical external sort can take `O(F log F + N log N)` comparisons. Scratch grows with serialized volume. Graph-wide obligations and concentrated dependencies can dominate.

**Next experiment.** Isolate the cost of rebuilding the ordered fact stream and public snapshot digest. Time the private proof and the independent compatibility export separately on a controlled host. Preserve both identity checks before granting access. Any change to that boundary needs a separate decision under [ADR-0029](../../../docs/adr/adr-0029-immutable-revision-comparison.md).

## Reproduce

From the repository root run the offline checks on the committed evidence.

```sh
trial=experiments/sir-shadow/receipts
bash "$trial/run.sh" verify
```

Fresh runs require the locked dependencies, Node with SQLite and Zstandard, and `NARYS_JENA_BIN`. History also requires the authorized `PIN` acquisition, original Git objects and `NATIVE_CONTROL`. The [runner](run.sh) uses an ignored private directory and prints its location. Keep temporary databases, diagnostics, source, release material and bindings with the authorized operator. Discard the private run directory after inspection.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```

Rollback consists of discarding the private generation and using the unchanged [previous validator](../admission/run.sh).
