# Native shadow publication in the worker

**Keep this as a shadow.** The worker can write its admitted result directly into a private PostgreSQL table in the same transaction that commits the production snapshot and job. The primary store still controls admission, visibility and active map selection. This experiment grants no deployment authority.

## What changed

The [earlier integration](../integration/README.md) needed a post-commit process to build a compact supplement by reading the production semantic tables. The new path uses the admitted snapshot, the structural candidate captured before semantic discovery, and the worker's retained source set. The offline process now has a comparison callback with no publication operation.

1. [Preparation](base.cjs) verifies the signed structural pin, opens the compact archive, checks the root, run and source origin, and commits to every retained location and byte digest. This is separate work. It uses a prebuilt immutable compact store.
2. [The writer](publish.cjs) checks the admitted worker identity against that base. A different producer ID is allowed only after substituting its exact provenance references and reproducing the structural proof. The writer also checks the retained excerpts. [The ordered recipe](delta.cjs) represents each lane with ranges of old ordinals and literal new rows. It retains the header, all producer runs, new source bytes, and exact order and multiplicity. The base keeps its original identity.
3. The real `PostgresSirJobs` transaction controls the job lease, production seal and completion. The experiment wraps the store's publish and retain operations. In that transaction it binds the recipe to the seal, repository, revision, generation, attempt, evidence references, compact root and workspace. It interns identical ordered support lists, compresses the manifest with Zstandard, signs it and reads it back. A different payload at the same key fails. A failed trial rolls the entire test transaction back. A production shadow would need an explicit failure policy before integration.
4. [The reader](reader.cjs) opens a workspace-specific database role, verifies the receipt, checks the production seal header and binds the compact pin on the read. The existing app still checks grants, repository access, issued scenes and active maps. The reader can serve the tested additive gaps, systems, source spans, coverage and associated provenance. A different header, a changed existing assertion, unrepresentable new relationship or new context can be stored for replay but cannot be served by this adapter. An uncompressed receipt over 4 MiB fails publication in this lab.
5. [Independent verification](audit.cjs) replays the admitted candidate from the compact base and stored recipe. It checks all seven ordered lanes, canonical identity, and every retained location and byte against the reference controls. It also reproduces contributions from the primary data or the actual saved offline control artifacts. This full replay is confined to the offline verifier. [Restart checks](reopen.cjs) compare job evidence, exercise tampering and revoke each workspace's native grant separately from its base grant.

### Scope and failure interpretation

The writer still scans the structural base and admitted result, fingerprints the lanes and sorts retained evidence. With `R` rows and `S` retained spans, ordinary preparation is linear in serialized content plus `O(S log S)` ordering. A moved lane can require a temporary map proportional to that lane. Repeated equal candidates can add comparison work. The recipe costs one entry per contiguous range plus the new rows and extra retained bytes. Arbitrary permutations can require a range per row. Online reads decode the whole bounded manifest each time they check it, then use the existing scoped compact indexes. The byte ceiling bounds work by refusing large contributions.

The database transaction commits a reference to an already prepared base in a second store. It cannot make a missing base available. Base availability, lifetime, cross-store recovery and production garbage collection need separate guarantees. Artifact payloads stay in the shared content-addressed store. The trial stores and verifies their references. A private role checks the worker workspace even if two workspaces refer to the same base. The lab uses a separate signing key and isolated credentials. It does not model a production key service.

## Worker measurements on 20 December 2026

Each of the five [frozen repositories](../cross-repository/targets.txt) contributed ten first-parent commits, one eligible resume control and an independent ten-commit structural comparison. No hosted model ran. With the provider offline, the worker correctly retained all 50 results for historical use and withheld all 50 from the active map. Each of the five local proposal controls resumed from a saved submission, activated one system and supplied two new citations. There were no interpretation contexts or new semantic relationships in these 55 jobs.

The 50 historical jobs produced 1,963,788 records, 69,232 associations, 65,200 coverage entries, 150 producer runs, 11,565,379 fact assertions and 69,232 association assertions. The new manifests use 533,135 bytes for this history and 576,346 bytes including the controls. The previous offline supplements used 1,948,846 bytes including controls. This comparison covers encoded publication payloads and signatures only. It excludes the base, indexes, retained artifacts, database allocation and shared services.

| Measured stage                                  | Observations |   Median |      p95 |  Maximum |       Sum |
| ----------------------------------------------- | -----------: | -------: | -------: | -------: | --------: |
| Prepare retained evidence for a base            |           50 |   367 ms | 1,786 ms | 2,089 ms |  34.561 s |
| Build and verify worker recipe                  |           55 | 2,475 ms | 7,036 ms | 9,906 ms | 154.448 s |
| Seal lookup, encode, sign, insert and read back |           55 |    13 ms |    40 ms |   228 ms |   1.013 s |

The write timer measures the successful attempt inside the existing database transaction. It excludes the primary write, fault injection, commit and external artifact persistence. Preparation includes reading the staged proof and computing the full comparison. Sums are elapsed durations across individual operations. They do not measure throughput. Physical storage, admission and analysis still require the primary path in this test.

In the first retained and eligible job for every repository, the writer rejected a stale token. It then inserted both results, tested invisibility from another connection, retried an identical insertion, rejected a conflicting payload and aborted before commit. Neither store exposed a snapshot and the job had no completion. The same valid claim then completed. This tests a transaction abort and repeated insertion, with one job at a time per history. It does not simulate a machine crash, garbage collection or multiple concurrent writers for the same key.

### Recovery and app comparison

After a clean PostgreSQL restart the reference checks read 18,126 content blocks and 9,985 compatibility blocks. The verifier reopened all 55 receipts, rechecked all 175 artifact references, verified the job and evidence bindings, and rejected in-memory substitutions of the body, base or public identity. It denied access after each of ten native and ten base grant revocations, then restored access. All 448,121 retained locations and excerpt byte sequences across these jobs agreed with the independent controls, including 407,466 from the historical worker jobs. Repeated evidence counts once per snapshot here.

| Comparison               | Identical answers | Same raw set in a different order | Unserved | Total |
| ------------------------ | ----------------: | --------------------------------: | -------: | ----: |
| Structural controls      |             1,147 |                               100 |       10 | 1,257 |
| Historical worker jobs   |             1,147 |                               100 |       10 | 1,257 |
| Eligible resume controls |               115 |                                10 |        1 |   126 |
| Total                    |             2,409 |                               210 |       21 | 2,640 |

All 2,619 served answers also matched the prior qualification. Only raw record and provenance sets use canonical set comparison. The check preserves order for pages, paths, projections and inspector results. Both paths refused the same 21 unpaged caller requests. On eight of those, the primary harness surfaced an assertion during its final authorization check. The diagnostic confirmed row pressure in the primary and a 400-statement ceiling in the compact reader. Separate authorization checks never returned a failed answer. The private page protocol reproduced the ten historical workers' complete caller controls over 1,040 pages with 8,300 ordered sites and citations. Expiry and revocation tests passed. This protocol has no public app route.

The [50-pin evidence](results/pins.jsonl) and [additional controls](results/controls.jsonl) include each issued response and the independent identities as digests, counts and timings. For the 1,247 served historical worker questions, elapsed time included authorization and response hashing on the local machine. The two paths alternated order. Timings exclude failed requests, browser rendering and remote database delay.

| Reader        |       p50 |       p95 |       p99 |
| ------------- | --------: | --------: | --------: |
| Primary       | 152.15 ms | 591.34 ms | 897.42 ms |
| Native shadow |  83.50 ms | 291.70 ms | 452.78 ms |

The isolated production Next.js build ran the real Workspace, browser client and three route handlers. Each arm checked 50 historical worker revisions over HTTP. All 50 selected citations verified, including 29 supplied through the pinned source fallback. Chromium completed 15 journeys per arm, covering the structural overview and references, withheld access to the first map, and inspection of an eligible system for each repository. These were test sessions with local authorization adapters. The test did not sign in to a hosted account.

PostgreSQL allocated 44,351,488 bytes for the compact base and compatibility tables, including their indexes and supporting relations. It allocated another 851,968 bytes for native deliveries, indexes and grants. The resulting 45,203,456 bytes exclude primary storage, artifact files, transient databases, scratch and WAL. The separate `sir_*` measurement was 8,773,935,104 bytes for the primary control and worker histories together. It includes services and metadata the shadow still uses. These sizes describe this lab's allocation. Removing that primary storage would break this implementation.

### Failures observed during development

- The first eligible trial exposed a valid permutation of established fact assertions. The reader now checks that their ranges cover every old ordinal exactly once. Replay uses the original published order. A unit test rejects repeated and missing positions.
- The first app comparison refused a new excerpt because the overlay lacked the revision. The adapter now passes the signed revision into the existing excerpt check. A regression test covers the correct revision and a stale one.
- Node 26.14.0 aborted in the optimized `Buffer.copy` path while preparing the third history, after two receipts. Repeating the entire preparation for that history with `--no-turbo-fast-api-calls` produced byte-identical receipts for both. The runner uses that option for base preparation only. The table excludes the aborted attempt. No budget or acceptance check changed.
- Under concurrent load, a combined direct Vitest invocation failed four tests on timeouts and one on an internal deadline. The retry passed the workspace checks and still timed out in two additional scoped SQL tests at Vitest's default five seconds. The standard app integration command with the repository's configured 30-second integration timeout passed all 85 tests. The standard browser suite passed all four tests.

## Decision

Keep the native writer for further qualification. Retain the old store. This run establishes that the offline supplement builder can leave the publication path for the tested contributions. It cannot establish independent production admission, ten-million-line capacity, safe deletion of a base, or a full migration. A low write time also does not remove the cost of constructing and checking the entire candidate.

The next replacement test should revoke access to primary semantic payloads while retaining explicit authority over grants, seals, issuance and map advancement. Exercise multi-revision active maps, interleaved claims and a rollback to the old reader. Require exact replay for every historical reference and expand the scoped reader to handle real contributed relationships and contexts before removing the fallback. Qualify deployment capacity separately.

## Reproduce

Use Node 26 and the pinned dependencies. Verify the receipts and preceding controls without opening a database or repository.

```sh
bash experiments/sir-shadow/native-worker/run.sh verify
```

For a fresh run, use the [independent setup](../independent/README.md) for frozen public mirrors, Chromium, Playwright CLI, PostgreSQL with pgvector and Jena. Set `PGBIN` and `NARYS_JENA_BIN`. Keep both input directories in the ignored experiments private directory. The first contains `repos/`. Omit the second to recompute the full structural questions.

```sh
bash experiments/sir-shadow/native-worker/run.sh run "$MIRROR_RUN" "$PREVIOUS_ORACLE_RUN"
```

The runner uses serial stages. This measurement overlapped independent histories and checks on a shared machine and reused the frozen questions. Compare identities and results across runs. Local times are observations under this load. The [frozen plan](PLAN.md) defines the acceptance checks. The [previous tuple format](../integration/README.md#read-the-evidence) still applies. [Publications](results/publications.jsonl) distinguish worker preparation and transaction write time from the separate base preparation. [Recovery](results/native.json) reports physical database sizes, verified receipts and revoked roles.
