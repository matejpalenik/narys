# Separate native verification from draft.4 export

**Keep the split in the shadow. The timing criterion failed.** Deferring draft.4 removed 409.52 MiB of compressed sort writes across the two edits. Peak sampled verification scratch fell from 351.93 to 147.93 MiB across the history. The faster pass saved 30.3% on edit wall time. The repeat took 24.0% longer than the previous verifier. This is evidence for separating the work, with no reliable speedup on this host.

## Measurements on the pinned history

Wall times and CPU times are seconds. Scratch and peak Node RSS are MiB. The edit column combines the two changed revisions. Totals use unrounded measurements.

| Verification                      | `4c7f0ab` | `0355fa0` | `521ffd9` | `a3aca3a` | Edit time | Edit CPU | Peak RSS | Scratch |
| --------------------------------- | --------: | --------: | --------: | --------: | --------: | -------: | -------: | ------: |
| [Native 1](results/first.jsonl)   |    218.04 |    129.34 |     94.10 |      0.55 |    223.44 |   263.94 |   3228.7 |  147.93 |
| [Previous](results/matched.jsonl) |    186.22 |    129.00 |    191.36 |      0.70 |    320.37 |   379.70 |   3123.9 |  351.93 |
| [Native 2](results/second.jsonl)  |    392.79 |    238.48 |    158.67 |      0.61 |    397.14 |   355.81 |   2887.8 |  147.93 |

The two native sessions used 30.5% and 6.3% less Node CPU on edits. Neither improved cold wall time. Peak Node memory went in both directions. The three starts had one-minute host load averages of 13.52, 9.71 and 11.19. During the second native pass the average reached 26.75. Even the unchanged ontology code took 72.3 s and 195.8 s on the two native cold starts. Two passes and one control on this shared host cannot isolate the cause.

| Work on the edits                          | Native 1 | Previous | Native 2 |
| ------------------------------------------ | -------: | -------: | -------: |
| Producer, seconds                          |    48.52 |    54.41 |   101.06 |
| Graph and provenance, seconds              |    40.97 |    89.34 |    75.44 |
| Public digest and merge, seconds           |        0 |    32.48 |        0 |
| Native member comparison, seconds          |    41.32 |    39.02 |    62.29 |
| Ontology, seconds                          |    57.18 |    62.42 |    97.93 |
| Draft.4 record and fact sorts, MiB written |        0 |   409.52 |        0 |

Both native passes wrote 88.35 MiB of assembly sort runs on the edits. The previous verifier also performs assembly sorting but counts only draft.4 sort bytes. All three sessions built 850 bodies, reused 608,343 record checks and 3,344,030 direct fact checks, checked all 191,364 nonlocal subjects and evaluated 29,027 local shapes on those edits. The unchanged final input required two block fetches, zero body, graph or Jena calls and zero additional sort writes. Each fresh [archive build](results/history.jsonl) is separate from verification. This one took 129.66 s summed over the four writer calls.

### Independent export after the second verification pass

The [four private exports](results/history-wire.jsonl) matched the earlier wire lengths and SHA-256 digests, including the rebind. The consumer wrote, flushed and reread 6,557,159,254 bytes. None of the four requests called the producer, body analyzer, draft generator, native admission or Jena. The ordered collections and identities matched the separate full control. Totals across revisions count repeated content.

| Revision  | Export seconds |    Wire bytes | Sampled export scratch, MiB |
| --------- | -------------: | ------------: | --------------------------: |
| `4c7f0ab` |         185.50 | 1,634,113,263 |                     2007.61 |
| `0355fa0` |         127.56 | 1,639,367,149 |                     2014.03 |
| `521ffd9` |         127.82 | 1,641,839,421 |                     2016.83 |
| `a3aca3a` |         147.15 | 1,641,839,421 |                     2016.99 |

Exports added 588.03 s for the four revisions, including 255.38 s on the edits. The second verification pass plus sealing and all exports took 1,378.59 s, or 1,379.98 s including both rounds of source acquisition. The edits alone took 652.52 s including export. The prior 507.28 s whole verification control did no wire I/O and computed no new digest for the rebind. These are different deliverables. Even if every revision needs a public ID, persisting expanded JSON on every verification is expensive. The results support keeping wire materialization opt-in within this experiment.

The historical checks covered 1,972,771 records, 77,040 associations and their 77,040 support entries, 59,887 coverage assessments, four producer runs and 11,703,107 intrinsic assertions. They checked 695,555 source spans including 383,760 retained excerpts. The last revision preserved the previous compact roots while its binding, excerpt digest, assembly ID, public ID and file digest changed.

## What the boundary means

[ADR-0029](../../../docs/adr/adr-0029-immutable-revision-comparison.md) requires the approved snapshot pair and authorized derivation before admission. This experiment stops short of that boundary. The application cannot serve the private result. No grant is issued even after a successful export. The production database, projection contracts and UI are unchanged.

1. **Verify the closed batch.** The [session](session.cjs) retains the prior release, compiler, policy, input, archive and access checks. The [native verifier](native.cjs) checks the selected sources, current identities, control flow, structural graph, links, inverse assertions, evidence, coverage and lookup roots. It retains incremental body, schema, direct provenance, posting and ontology checks from [receipts](../receipts/README.md). Only the public ID is removed from the closed private envelope. The pinned schema must declare it as an independent required field. The private envelope cannot contain that field.
2. **Bind the result.** For a checked input, retain the private assembly ID, ordered collection fingerprints, evidence counts and excerpt digest. The [fact witness](witness.cjs) hashes a framed subject and support list once per contiguous subject and each ordered predicate and object. This represents the single deterministic support shared by that subject. A changed subject, term, order, multiplicity or support changes this comparison. The witness has a distinct domain and never substitutes for the canonical digest. An unchanged input retains only its new revision binding and checked basis. It has no new assembly or draft.4 identity at verification time.
3. **Seal the session.** Retire the graph, compiler, posting and receipt caches. A weak map associates each returned result object with a separate internal copy and its input plan. A copied object has no authority. Editing the returned object cannot retarget the request. The session keeps the read-only batch watcher open. Closing the session or failing verification invalidates all requests. Tickets expire with the process. There is no cross-worker handoff.
4. **Export on request.** The [consumer](export.cjs) reacquires the exact input scope and checks authorization for the target, previous revision and basis, the release and the archive stamp before and after the operation. It reads the pinned roots in a SQLite read transaction. The [reference reducer](../qualification/reference/reduce.cjs) independently derives records, associations, inverse assertions, supports and retained evidence. It sorts for both IDs and streams producer-order JSON. The consumer checks the public ID schema, reconciles the complete private check when one exists, flushes the private file and hashes its bytes again. A rebind uses the new source, run and immutable roots. It has no independent new per-term check until export. The offline differential test compares that revision to its own cold result.
5. **Keep the output private.** Return a staged file only after success. Remove failed staging directories. The benchmark deletes each delivered file after comparison. Cleanup on process death, durable tickets, malicious local writers, concurrent publication and authorization outside the trusted single-process harness remain unverified. Cancellation is checked at the guards. The synchronous reducer can delay cancellation until its work completes.

## Costs and limits

For a changed input, the verifier still visits the current records, associations, source spans and graph terms. Its ordered fact check is linear in serialized term bytes plus support bytes per subject. It retains one current support group for that comparison. Complete arrays of records, graph state and indexes still have their prior costs. Assembly v1 still sorts page, binding and explicit-record data. There is no claim of change-proportional verification or bounded total memory. A whole-input hit still hashes the input and release and checks both roots.

An export still needs work proportional to at least the wire size. Comparison sorting of records and facts can take order `R log R + F log F` comparisons for `R` records and `F` facts, with additional cost for comparison length, external merges, joins, assembly and I/O. Scratch holds the output and temporary sort and lookup files. Frequent canonical exports can erase any savings on verification. Deleting the staged outputs means the wire volume does not measure durable storage.

This profile accepts a single deterministic TypeScript producer without extra contexts, dependency revisions, frontend facets or model contributions. The experiment depends on the pinned shadow adapters. They check exact replacement sites at load time. The runner checks source hashes. Input code cannot supply adapter source. No source selector, repository name, path or benchmark answer participates in the verification or export algorithms.

## Verification method

The [frozen plan](PLAN.md) uses the same source acquisition, producer, database layout and memory limits for the three historical passes. The [trial](trial.cjs) rejects loading the exporter or reducer and sending any entries except native assembly inputs to the sorter during verification. The export phase rejects producer, body, admission and Jena calls. Each phase includes forced Node garbage collection. Staging, process start, acquisition, diagnostics and the offline checks are outside the phase timers. CPU and cumulative maximum RSS are Node process values, excluding the JVM. Export shares the second process's high-water mark. Scratch samples can miss earlier peaks. The export sample covers its own staging directory. The prior verifier computes the digest without emitting a JSON file.

The [offline checker](verify.cjs) compares the new runs to the pinned [full analysis](../reuse/results/history-full.jsonl), [cold checks](../admission/results/cold.jsonl), [predecessor](../receipts/results/first.jsonl) and a fresh [historical binding check](results/bindings.jsonl). The [earlier wire measurements](results/prior-wire.jsonl) are an exact copy of `native-admission-shadow/evidence/export.jsonl` under its original SHA-256 `d9bc1361800efd5d05eace526780a7d7bb9cdf9b605f251f4a9b125e3bc53a95`. The historical comparison uses streaming byte counts and digests. Only the ten small documents also go through the full in-memory public decoder and assembly reconstruction. The experiments share domain code and parts of the exporter. Agreement cannot rule out a common defect.

The first adapter load rejected an ambiguous replacement. The first generated wire attempt failed when `structuredClone` converted Node buffers to typed arrays. The reducer needs Buffer slices to compare exact retained evidence. The corrected copy preserves byte offsets and lengths. The new trial also compares the on-disk stream with the serializer digest. The final [generated run](results/small.jsonl) and its [wire checks](results/generated-wire.jsonl) exercised all ten cases after the correction.

The [23 checks](results/checks.txt) replay both predecessor suites with the new verifier. The [tests](session.test.cjs) compare the private witness to independently expanded small facts and test changes to subject, predicate, object, support, order and multiplicity over 256 generated cases with seed `807321`. The suite also covers stale or copied tickets, altered input bytes, rebind authorization, concurrent use, archive mutation, late denial, cancellation, short writes, corrupt output, cleanup and retry. The [offline mutation check](mutations.cjs) changes one observation at a time in temporary copies and requires all 16 inconsistencies to fail.

The pre-run plan SHA-256 was `7188a35923ea7d32045f1c060072cc3444fe9ad2b57d667eae11fe385fac8103`. Prettier changed only the emphasis delimiters around “every” after the measurements. Replace `_every_` with `*every*` in the plan to reproduce the original bytes. All three measured sessions and the checks used the same shadow implementation. The runtime was Node 26.14.0.

**Next decision.** Keep ADR-0029 in force. Before considering a different admission protocol, test whether content and dependency receipts can avoid whole-graph reconstruction and ordered term traversal on changed inputs. Repeat the latency comparison on an isolated host, with a matching digest-only control for callers that require public IDs but no JSON. The present results do not qualify ten-million-line repositories or production activation.

## Reproduce

From the repository root, verify the recorded results without source access or a running database.

```sh
trial=experiments/sir-shadow/export-split
bash "$trial/run.sh" verify
node "$trial/mutations.cjs"
```

Fresh runs require the locked dependencies, Node with SQLite and Zstandard, and `NARYS_JENA_BIN`. History also needs the original authorized `PIN` acquisition, Git objects and `NATIVE_CONTROL` store. The runner prints the ignored private directory. Keep source, database files, diagnostic logs, release material and keys there. Remove it after inspection.

```sh
bash "$trial/run.sh" generated
bash "$trial/run.sh" history
```

To roll back, discard the private session and use the unchanged [receipts verifier](../receipts/run.sh). No database migration or production rollback is required.
