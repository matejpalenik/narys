# Can the worker produce its own compact bases?

**The worker reproduced all 50 structural snapshots from source. Keep it as a shadow.** It no longer needs a prepared compact base for a new history. The largest remaining preparation cost was verifying and reproducing the current public identity. That step took 506 of the 668 seconds spent preparing the 50 bases.

This private experiment starts with Git source, an empty candidate store and a new local signing key. It compares with the frozen [dual writer](../native-worker/README.md) using the [same public histories](../cross-repository/targets.txt). The [previous writer](../standalone-worker/README.md) imported 50 prepared bases. This trial imports only the schema. Production code, public identifiers, migrations and routing remain unchanged.

## From a commit to a published snapshot

1. [Provisioning](prepare.cjs) creates a disposable database. It copies the Git target and revision lists. The worker receives no compact archive, prepared pin, extraction output or expected structural ID. The controller supplies the comparison queries to each reader after its history has completed. Git inspection uses local mirrors with replacement objects and lazy fetching disabled.
2. [The source producer](source.cjs) uses a fresh incremental TypeScript builder per history. It records new block keys in the same SQLite transaction as the blocks. A failed insert cannot leave a key in the journal. A streaming reduction over the closed content derives the public draft.4 identity, ordered fingerprints and evidence. The existing public ID directory and caller index are built from the same view.
3. [The worker](publish.cjs) prepares that packet before claiming the canonical job. The regular job still runs its own acquisition and full admission. The [delta check](../native-worker/delta.cjs) compares the original structural lanes and retained bytes against the worker inputs, accounting for the distinct producer run. The job preserves its own run and contributions. The worker signs and publishes only in the experimental trust domain.
4. The real `PostgresSirJobs` transaction [appends the manifest and reads back the new blocks](../independent/publication.cjs), checks the predecessor, registers the structural snapshot, records the worker delivery and completes the job. A failed transaction exposes none of them. The 50 historical jobs stay withheld under the offline provider. Each extra eligible job reuses its own freshly built first base, executes the offline proposal control and activates its result.
5. [The auditor](audit.cjs) checks the two signatures against their own keys. It compares every manifest field except the implementation release, policy and receipt, then checks the candidate's receipt against its installation and inputs. It compares every stored block and compatibility page by key and compressed bytes, including the ordinal of first insertion. Only after these checks may the job comparison substitute a common content digest for the two different physical bindings.
6. The app reads through the existing compact adapter and Projection Engine. The [offline verifier](../payload-free/inventory.cjs) separately reconstructs each historical export and worker snapshot after PostgreSQL restart. The browser uses the actual workspace, client and three route handlers with an isolated composition root.

## Paired results

[The snapshot records](results/snapshots.jsonl) cover 50 structural publications, 50 historical worker results and five eligible controls per reader. [The database checks](results/checks.json) include authorization, failure controls and physical allocations.

| Observation          | Result                                                                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical export     | All 50 draft.4 identities, lengths and digests matched across 6,485,657,093 serialized bytes.                                                                                                                                                |
| Structural evidence  | 629,821 verified spans, including 407,466 retained excerpt entries. Counts include repeated revisions.                                                                                                                                       |
| Worker evidence      | 55 matching IDs and ordered collections, including provenance and coverage. All 448,121 excerpt entries matched across 73,513,757 bytes.                                                                                                     |
| Extraction           | 175 artifact references matched. Both inventories contained the same 230 files including pointers.                                                                                                                                           |
| Response comparison  | 2,409 identical, 210 equal unordered sets and 21 matching refusals for oversized unpaged caller requests. No newly unserved request.                                                                                                         |
| Private caller pages | 1,040 pages matched across 8,300 sites and 8,300 evidence references, including ordering.                                                                                                                                                    |
| Application          | Each reader passed 50 historical HTTP checks and 15 Chromium scenarios covering inspection, withheld results and eligible results.                                                                                                           |
| Isolation            | The candidate started empty. All 33 primary SIR relations remained empty with zero writes. Each post-publication probe denied all 18 candidate logins access to both control databases, 594 primary relation reads and 29 publisher inserts. |
| Recovery             | The pre-restart and post-restart block and job reports matched byte for byte. Historical reads, stale activation, corruption, interruption and access revocation controls passed for all five histories.                                     |

The only excluded outcome field was the measured structural duration. Physical seals and independently signed base bindings are checked on each side before comparing the remaining delivery. Offline reconstruction took 603.313 s of aggregate work, with two readers running concurrently.

| PostgreSQL allocation in decimal MB       |  Primary | Source worker |
| ----------------------------------------- | -------: | ------------: |
| Semantic content, indexes and publication | 8,714.64 |         46.80 |
| Jobs and completed revisions              |    59.13 |         59.12 |
| Scenes                                    |     0.17 |          0.17 |
| Database total                            | 8,773.94 |        106.09 |
| Extraction files outside PostgreSQL       |     9.21 |          9.21 |
| Combined                                  | 8,783.15 |        115.31 |

The source worker used **98.79% less database space** and 98.69% less combined space on these histories. The totals include allocated table, index and TOAST pages. They exclude Git mirrors, common session and workspace state, writer scratch, temporary exports, backup copies and WAL. The previous shadow allocated 105.18 MB in PostgreSQL. Replacing the import retained most of the storage advantage over the primary writer.

| Served application question |   Median |       p95 |       p99 |
| --------------------------- | -------: | --------: | --------: |
| Primary                     | 99.41 ms | 499.18 ms | 836.10 ms |
| Source worker               | 39.15 ms | 207.32 ms | 296.88 ms |

These are local samples over 2,619 served questions per reader. They exclude the 21 refusals, rendering and offline export. Overlapping work differed between runs.

## Source and job measurements

[The 50 source records](results/bases.jsonl) cover ten first-parent commits from each public history. They include both physical commitments and the timing for each candidate build. The table counts newly inserted key and compressed value bytes, before PostgreSQL overhead.

| Public history           | Unchanged selected inputs | Semantic and lookup bytes | Compatibility bytes | Source preparation |
| ------------------------ | ------------------------: | ------------------------: | ------------------: | -----------------: |
| Redux                    |                         5 |                 1,577,822 |           1,690,633 |           50.604 s |
| Zustand                  |                         1 |                 3,797,603 |           2,848,381 |           97.214 s |
| Zod                      |                         6 |                 6,527,140 |           8,781,414 |          279.610 s |
| Changesets               |                         2 |                 4,690,067 |           6,152,828 |          224.162 s |
| NestJS RealWorld example |                         3 |                   643,636 |             444,441 |           16.552 s |
| Total                    |                        17 |                17,236,268 |          19,917,697 |          668.142 s |

The independent builder generated 18,126 new semantic and lookup blocks and 9,985 compatibility pages. For unchanged input it constructed zero compiler programs, analyzed zero bodies and added zero semantic blocks. It still added 7,750,124 compatibility bytes and spent 219.232 s deriving compatibility proofs. The ordered public ID directory changes with each commit.

| Candidate stage                                              | Samples |    Median |       p95 |
| ------------------------------------------------------------ | ------: | --------: | --------: |
| Source analysis and compact assembly                         |      50 |  1,801 ms |  9,912 ms |
| Ordered proof and retained evidence                          |      50 |  6,232 ms | 25,120 ms |
| Legacy reference and caller indexes                          |      50 |    179 ms |  2,006 ms |
| Whole source preparation                                     |      50 |  9,232 ms | 31,218 ms |
| Base append and catalog, within transaction                  |      50 |     54 ms |    440 ms |
| Successful worker publication, including append              |      55 |    148 ms |    626 ms |
| Job including admission, fault controls and eligible retries |      55 | 22,097 ms | 72,164 ms |

The [55 worker jobs](results/publications.jsonl) took 1,696.936 s in aggregate. Including source preparation and 1.008 s of builder setup gives 2,366.086 s of measured work. This sum excludes initial Git acquisition, process startup, the separate audit and offline export. It is not elapsed wall time. The old dual writer recorded 4,200.029 s of job time in a different run and excluded preparation of its imported bases. The primary publication stayed frozen here, so no worker throughput ratio follows from these timings.

The largest sampled history worker high-water mark was 1,869,344 KiB. It excludes child processes and other workers. The reducer recorded 1,056,425,899 cumulative bytes of sorting work. Temporary space, the second analysis and full proof generation matter even when durable storage is small.

## Interpretation

This is a worker-side implementation of structural production. It still pays for two analysis paths. Preparation precedes the job claim, so a failed claim can waste all of that work. The canonical runner still materializes and admits its candidate. The reduction and legacy compatibility directory still traverse a full revision, even if the builder reuses all structural content. A smaller database does not guarantee a cheaper worker.

The structural producer accepts the existing deterministic TypeScript slice and rejects additional structural contexts. The proposal controls exercise the supported contribution overlay. Other languages, arbitrary producer combinations, long histories and very large projects remain unqualified.

The candidate logins cannot write primary SIR payloads. Control and candidate share a host and cluster. The controller can read both for audit. The issuer, Git allowlist and scratch directories belong to a trusted local experiment. They do not establish production signer isolation, tenant isolation or worker failover.

## Failure controls

[The publication probes](faults.cjs) use a transaction that rolls back even if an unexpected operation succeeds. Every history retained its original head through interruptions after manifest, content, compatibility index and head writes. A duplicate was idempotent. Conflicting delivery, a missing predecessor, a wrong parent, a stale generation, corrupt content, missing content and an omitted index all failed. The publisher could not replace historical bytes, delete compatibility rows, alter a pin, restore its validity flag or renew its own lease. A separate observer saw no structural base during the first aborted job or after its rollback in any history.

The first setup attempt stopped on a JavaScript variable shadowing error before schema restore or analysis. After renaming the database variable, the controller provisioned a separate empty database in the trial cluster. The failed setup stayed outside Git. The measured source runs use new directories. A small disposable producer smoke check did not publish data or supply results to those runs.

The existing Chromium suite passed four tests. The app integration suite passed 85 tests across 22 files. Workspace boundaries, lint, typecheck, unit tests and build used cached Turbo results. Formatting and the isolated Next build ran directly. No production CI, independent human review, production migration or merge occurred.

## Before promotion

Move source assembly behind the claimed and renewed job boundary. Replace duplicate full analysis and compatibility work only after proving the smaller check catches the same invalid candidates. Keep the independent full verifier available. The [existing reader limitation](../standalone-worker/README.md#failure-tests-and-limits) around a consistent database view remains. Qualify multi-worker races, process termination, real merge intervals and long histories before proposing a cutover. Rollback here requires only stopping the private runner.

## Reproduce

Run the offline checks from the repository root with the pinned workspace dependencies installed.

```sh
bash experiments/sir-shadow/source-worker/run.sh verify
```

For the full trial, use a trusted, cleanly stopped [native comparison lab](../native-worker/README.md#reproduce) under the ignored `experiments/sir-shadow/private` directory. Keep the Git mirrors at their pinned paths. Set `PGBIN` to the matching PostgreSQL binary directory with pgvector available and `NARYS_JENA_BIN` to the configured Jena distribution. Set `PW` to the Playwright CLI if necessary. The runner clones the control into a loopback cluster and stops that cluster on exit. Allow space for a full copy on filesystems without copy-on-write cloning.

```sh
bash experiments/sir-shadow/source-worker/run.sh run "$STOPPED_NATIVE_LAB"
```

The recorded trial used Node 26.14.0, PostgreSQL 19.0 and a 7,850 MiB Node heap limit per process. The [plan](DESIGN.md) fixes the comparison. The script runs the histories serially. The measured trial overlapped two independent histories, application reads and some checks. Compare semantic results across runs. Local timings depend on contention. Keep all raw data, Git mirrors, database files and credentials in the ignored lab.
