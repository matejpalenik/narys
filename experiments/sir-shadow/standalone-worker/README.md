# Can the worker publish without writing primary SIR payloads?

**Yes, given a verified compact base and a fully admitted draft. Keep this a shadow.** This private composition replaces the worker's snapshot writer and the app's catalog reader. It leaves the production database, contracts and default behavior unchanged. The [plan](PLAN.md) fixes the control at `ecb6d5e` and the [public inputs](../cross-repository/targets.txt) at ten first-parent commits per repository.

## What was independent

- [Setup](prepare.cjs) copied the stopped reference trial for the control. The candidate got a different database, the empty application schema, the compact data without scenes, public verification material and the pin inputs. [Base verification](base.cjs) checked the signed parent chains, each block inventory, decoded block contents and compatibility indexes. It created 50 structural headers from the pins. No worker header, outcome, verification stamp, scene or extraction artifact was restored to the candidate.
- [The job driver](../integration/jobs.cjs) reran canonical analysis and admission on the local Git mirrors. The existing PostgreSQL coordinator handled claims, renewals, eligibility, completion and selection. Its ordinary job and head queries targeted [private tables](schema.sql) via a restricted database role. It kept the declaration and outcome descriptors that comparison needs.
- [The writer](publish.cjs) validated the admitted identity, bound the prepared base under a shared lock, allocated a local key and saved a signed recipe in the job transaction. Only an eligible current publication advanced the active head. The [old dual writer](../native-worker/publish.cjs) still runs without the replacement port. The candidate never calls its primary retain or publish implementation.
- [The app reader](reader.cjs) resolved the active or explicit historical identity, checked the signed delivery and its seal, and issued scenes in the independent catalog. The normal read path used bounded compact reads. A separate [offline process](../payload-free/inventory.cjs) reconstructed drafts for comparison.
- [The controller](isolation.cjs) alone compared the two databases. The app and worker used restricted accounts. Neither process had a grant to read or write any primary SIR relation. Both labs, the local signing key and the controller ran under one OS user. This tests database boundaries. It does not establish process isolation or production key management.

## What the qualification covers

The worker processed the same 50 revisions across the five histories. The offline provider deliberately withheld those results from the active map. Each remained available by its original historical identity. Five additional jobs resumed saved offline proposal controls, one per repository. Each bound a finding and activated its result. No hosted provider or additional repository was used.

[Each job record](results/publications.jsonl) compares both copies of the completion descriptor, the ordered collections, signed delivery, extraction evidence and artifact references. The only omitted job outcome field in the equality comparison is `evidence.structuralMilliseconds`. Its two measured values are retained. The physical seal differs by construction and is checked against its own local identity. The [audit](audit.cjs) reproduced its report byte for byte after a clean PostgreSQL restart.

| Check                     | Result                                                                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Structural exports        | All 50 draft.4 identities, lengths and digests matched, covering 6,485,657,093 serialized bytes.                                                                     |
| Worker snapshots          | 55 matching IDs and all seven ordered collections, including provenance and coverage                                                                                 |
| Evidence                  | 448,121 worker excerpt entries covering 73,513,757 bytes, plus 407,466 structural entries checked separately. Counts include repeated revisions.                     |
| Extraction                | 175 verified artifact references. Both directories contained the same 230 files including inventory pointers.                                                        |
| Application               | 2,409 identical responses, 210 equal unordered record or provenance sets and the same 21 unserved unpaged caller requests                                            |
| Private caller pagination | 1,040 pages covering 8,300 sites and 8,300 evidence references in the same order                                                                                     |
| Database isolation        | 18 restricted logins, 594 denied primary reads and 29 denied publisher inserts per check. All 33 primary SIR relations stayed empty with zero recorded table writes. |

[Per-revision results](results/snapshots.jsonl) include the paired response commitments, timing samples, full replay proofs, historical source digests and caller window results. The [offline checker](check.cjs) recomputes them against the earlier trial. [Aggregate checks](results/checks.json) include isolation, faults and storage.

## Cost of this workload

Use decimal MB. [Storage accounting](storage.cjs) includes allocated table, index and TOAST pages. It measures the primary `public.sir_*` relations and the candidate `compact` and `native` schemas, including their job state, scenes and delivery metadata. Both have 105 snapshot headers and 55 completed jobs. The control is the frozen primary publication from the dual-write experiment, with new reads. It excludes the old experimental delivery store.

| Allocation                                     |     Primary | Independent shadow |
| ---------------------------------------------- | ----------: | -----------------: |
| SIR and publication, excluding jobs and scenes | 8,714.64 MB |           45.83 MB |
| Jobs and completed revisions                   |    59.13 MB |           59.17 MB |
| Database total, including scenes               | 8,773.94 MB |          105.18 MB |
| Extraction files                               |     9.21 MB |            9.21 MB |

The shadow used about 98.7% less combined space on this workload. The 55 signed contributions alone occupy 576,534 encoded bytes. Using only that number would omit the 44.41 MB of shared compact bases, catalog overhead and the largest remaining cost. The job and completion tables each retain a copy of the declarations. One copy across the 55 jobs serializes to 59,593,969 bytes. The next storage experiment should share those immutable descriptors while preserving the exact selected attempt and comparison semantics.

Figures exclude Git mirrors, common workspace and session data, trial copies, temporary exports, backups and WAL. No inference about ten-million-line capacity follows from these histories.

| Local work                                    |    Median |        p95 |
| --------------------------------------------- | --------: | ---------: |
| Prior dual-write job                          | 64,480 ms | 234,490 ms |
| Independent job                               | 20,707 ms |  71,117 ms |
| Native preparation within the independent job |  2,313 ms |   7,750 ms |
| Successful publication transaction call       |    111 ms |     193 ms |
| Primary served question                       | 102.33 ms |  495.39 ms |
| Shadow served question                        |  46.83 ms |  167.37 ms |

The 55 independent jobs totalled 1,682 seconds of job time across overlapping runs. The earlier dual-write jobs totalled 4,200 seconds under different load. Job time includes admission, fault controls and the resume delay where applicable. It excludes staging the compact bases and the 799 seconds spent on separate full replay. The successful transaction measurement excludes preparation and injected failures. Each request distribution contains 2,619 served questions and excludes refused requests, offline export and browser rendering. These observations cannot establish a controlled speedup or a hosting cost.

## Failure tests and limits

The first publication in each history and each extra control tested stale lease rejection, repeat insertion, conflicting input, invisibility on a second connection and a rollback followed by a successful retry. The [recovery probes](recovery.cjs) use a separate administrative connection in the disposable database. They test stale publication generations, wrong revisions, invalid bindings, unsupported contributions at the storage check, principal and grant revocation, signature corruption and attempted maintenance during activation. A failed signature has to produce a storage error. Removing access must make the result unavailable.

The compact bases are frozen. Changes to a pin, block, compatibility index or head invalidate the entire affected space. A failed maintenance transaction leaves the original space readable. The interrupted-read control withdraws an unchanged base during a callback. Revalidation must discard the result before returning it. This conservative policy cannot support live append and garbage collection as implemented.

The first recovery command failed during module loading because it eagerly loaded the Git history CLI without a target file. Worker-only imports now occur inside the publish command. The first complete permission audit of the measured trial occurred after 17 deliveries. The publisher checked its own privileges before executing each stream. A separate fresh provisioning reproduced the empty initial state and ran the complete permission audit. The serial reproduction command performs that check in the same database before the first job.

Both readers completed 50 historical HTTP journeys and 15 visible Chromium journeys each. The 14 negative tests run the receipt checker directly, bypass file checksums and recompute the restart digest before checking damaged results.

The build runs the actual Next workspace, client and route handlers with an isolated session host and candidate injection. Source retrieval uses the pinned local mirrors. The application never reconstructs a full snapshot on these read paths. There is no hosted login, live provider, production migration or change to the public API.

**Do not retire the primary store.** A verified structural input, the full canonical analyzer and admission are prerequisites. The candidate still scans the admitted result and orders the retained spans. The 4 MiB uncompressed contribution limit rejects larger or unsupported overlays. The five positive controls cannot establish coverage of arbitrary model contributions, producer conflicts or context-rich graphs.

[ADR-0026](../../../docs/adr/adr-0026-bounded-semantic-reader.md) requires the seal and returned facts to share a consistent database view. The experiment rechecks the seal across connections. Even a passing interrupted-read test cannot establish that stronger property. Before cutover, qualify that read boundary and produce new bases from source in the same publication lifecycle. Test actual merge intervals, correction attempts, concurrent workers, abrupt termination, garbage collection and recovery from backup. The rollback for this experiment is to stop the private runner. Production continues to use its original writer and reader.

## Additional verification

The repository browser suite passed all four tests. The first application integration run passed 84 of 85 tests in 426.60 seconds. The earlier-source-failure scenario in `sir-worker-cutover.test.ts` reached its 60-second timeout during concurrent replay and browser checks. After those checks ended, the same command passed all 85 tests in 22 files in 299.87 seconds with the original timeout. The timing supports contention as a contributor. The cause remains unconfirmed. Boundaries, lint, typecheck, unit tests and the workspace build used cached Turbo results. Formatting and the Next trial build ran directly.

This trial changes only experimental code. It does not confer release authority. Independent review of the publication and access guarantees and the required CI checks remain prerequisites for integration.

## Reproduce

From the repository root with the workspace toolchain installed, verify the recorded receipts and their negative controls.

```sh
bash experiments/sir-shadow/standalone-worker/run.sh verify
```

For the full trial, start with a trusted, cleanly stopped [dual-write worker lab](../native-worker/README.md#reproduce) under the ignored `experiments/sir-shadow/private` directory. Preserve its signed files, archive inputs and mirror paths. Set `PGBIN` to the matching PostgreSQL binary directory with pgvector available and `NARYS_JENA_BIN` to the Jena binary directory. Set `PW` if the Playwright CLI requires a different path. The recorded trial used Node 26.14.0, PostgreSQL 19.0, an existing local Chromium install and a 7,850 MiB Node heap limit per process.

```sh
bash experiments/sir-shadow/standalone-worker/run.sh run "$STOPPED_NATIVE_LAB"
```

The runner uses a separate loopback cluster and stops it on exit. Allow enough space for a full copy if copy-on-write cloning is unavailable. The measured trial overlapped independent jobs, reads and offline checks on the same host. The script runs them serially. Compare digests and control results across runs. Keep the private lab, keys, source, application logs and raw database files out of version control.
