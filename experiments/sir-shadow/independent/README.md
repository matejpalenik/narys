# Independent compact PostgreSQL qualification

**NO-GO for primary promotion. Keep the existing reader and verifier.** The compact representation can serve this deterministic workload from an isolated PostgreSQL installation. Version 1 lookup storage still grows with the size of the repository on unchanged revisions. Ten high-volume caller requests exceed the unpaged budgets. The [caller window trial](../callers/README.md) evaluates a separate shadow request without changing that result. Live provider authorization, full producer coverage, recovery at production scale and a reversible migration remain open.

[Direct JSON and versioned navigation rerun](RERUN.md) · [Original criteria](PLAN.md) · [Lookup rebuild criteria](CACHE.md) · [Per-revision evidence](results/pins.jsonl) · [Measurements](results/summary.json) · [Second cluster](results/replication.json) · [Promotion gates](../replay-cost/READINESS.md)

## Original result before the JSON correction

The trial used the [same five public histories](../cross-repository/targets.txt), ten consecutive commits each. A new pair of workers and independent validation processes reproduced the earlier cold controls. The database had no legacy tables. A fresh client read each historical snapshot after PostgreSQL restarted. Requests used public identities, projection ordering, the existing projection and inspector implementation, and newly issued scene registrations.

| History          | New native bytes | New v1 lookup bytes | Responses matched per replay | Unserved |
| ---------------- | ---------------: | ------------------: | ---------------------------: | -------: |
| Redux            |        1,577,822 |           1,448,801 |                          230 |        0 |
| Zustand          |        3,797,603 |           2,691,899 |                          219 |        0 |
| Zod              |        6,527,140 |           7,435,141 |                          290 |       10 |
| Changesets       |        4,690,067 |           5,709,808 |                          308 |        0 |
| NestJS RealWorld |          643,636 |             416,520 |                          200 |        0 |
| **Total**        |   **17,236,268** |      **17,702,169** |                    **1,247** |   **10** |

Two fresh reader processes per repository ran the comparison on each cluster. Each replay issued 1,257 requests. The two sides reached the reader limit on the same ten caller selections. No successful control response was missing or different. Each replay rejected 45 cursors issued for another revision. An unsupported request counts as a strict failure even if both readers refuse it.

- The seven ordered semantic collections, public snapshot IDs, assembly IDs, digests of 629,821 verified source spans and 407,466 retained excerpts matched. Counts include repetition across commits. All 50 original JSON byte comparisons failed because the exporter places `sourceRevisionId` fourth and the producer places it second. The separate [producer-order check](../cross-repository/WIRE.md) matched all 50. The [rerun](RERUN.md) keeps these raw failures as a negative control.
- The first attempt compared partial validation commitments across fresh signing authorities. All five comparisons failed. The [release identity](../reuse/scope.cjs) includes the issuer fingerprint. The repeat required exact equality between two independent runs under the same new authority, including every commitment and the archive bytes. Against the older authority, 28 partial seals differed as expected. All other proof fields matched. The initial false comparison is excluded from timings.
- Public module ordering, resumption, structural and reference pages, point lookups, provenance, callers, summaries, workflow access, decisions, switches, exact body scenes and inspector responses ran through the real engine. In each replay, 50 node and 19 edge inspections gave 41 verified source responses and 28 explicit unavailable responses. The full control independently checked source bytes. No eligible SQL table or view was available for a direct SQL access claim. This establishes equivalence on sampled requests only.
- **Application.** The real `SirReadEndpoint` handlers served 200 independently checked requests across 50 pins. Each history included a modules page, exact projection, node inspection and source request for each pin. All returned private, no-store responses. The source responses included 22 verified and 28 unavailable results. Each arm generated its own authentication material, cursors and opaque handles. The comparison checked the decoded results and their binding. Each service verified its own handles.
- **Browser.** Chromium exercised the unmodified Next workspace client, `WorkspaceApi`, shared canvas, inspector and CSS from a Vite mounting harness at each tip. Each session opened the repository, went to page two, selected a module, inspected locations, opened references and returned to page two. The initial Redux lookup of a re-exporting module also returned an explicit empty structure. The first automation failed on frame-prefixed Playwright refs. The repeat used refs from the latest snapshot. Browser logs include a blocked Zod dynamic-code feature probe under the local content policy and a missing favicon. The map rendered and the interaction assertions passed. The UI shows the latest pin. The historical, branch and evidence checks used the API or engine. No production Next server, sign-in or GitHub installation was exercised.

## Cost and scaling

Byte totals include each compressed block and its 32-byte key once per workspace. The compatibility pages cover arbitrary public record and association lookups and ordered catalogs. Manifests include the signed metadata. PostgreSQL file allocation and WAL are separate measurements.

| Change class              | Pins | Native bytes | Lookup bytes | Manifest bytes |  WAL bytes |
| ------------------------- | ---: | -----------: | -----------: | -------------: | ---------: |
| Seed                      |    5 |   12,639,252 |    1,778,988 |         11,443 | 19,570,864 |
| Unchanged selected inputs |   17 |            0 |    6,709,258 |         39,350 |  7,716,344 |
| Changed inputs            |   28 |    4,597,016 |    9,213,923 |         65,079 | 16,638,824 |
| All                       |   50 |   17,236,268 |   17,702,169 |        115,872 | 43,926,032 |

The post-restart audit checked all 18,126 content and index blocks, 9,405 compatibility blocks and 50 signed manifests. Allocated relations totaled 41,869,312 bytes including indexes, TOAST, 50 registered scenes, page slack and possible space from rollback tests. This excludes PostgreSQL system files, backups, logs, scratch, source acquisition and the separate fault database. WAL measures insert-LSN movement over successful publication transactions, with 6,787,200 bytes from the initial negative controls measured separately. Both WAL and allocation vary with database state. The [second installation](results/replication.json) reproduced the physical block inventory, per-pin response digests and recovery results. Its relations occupied 46,874,624 bytes and the successful publications generated 43,204,112 WAL bytes. The two installations therefore agreed on payloads, with a 5,005,312-byte difference in allocated space. No vacuum or rollback-bloat adjustment was made. The earlier full serializations totaled 6,485,657,093 bytes. They are interchange data. No like-for-like legacy PostgreSQL storage or speed ratio was measured here.

The unchanged inputs required no compiler programs, body visits or new native blocks. Each still paid for a fresh public order and reverse lookup. If `N` is the number of records and associations and `R` the number of revisions, retaining the current public indexes can add **O(RN)** entries to even an unchanged history. Native payload storage is proportional to the unique blocks plus one bounded manifest per revision for this fixed producer profile. Changed costs depend on invalidated content and index pages. A global dependency change may invalidate the whole project.

The compatibility builder enumerates positions and uses disk-backed ordered insertion, with roughly `O(N log N)` work and `O(N)` scratch. On ten selected historical pins, disabling all old compatibility reads still reproduced every key, root and first module page using compact PostgreSQL content. Preparation needed 131–1,478 block reads and 41–781 ms locally. The first page then needed 65–281 block reads. Treat eviction and offline preparation as an experiment. Rebuilding inline would charge a repository scan to a bounded request.

| Measurement in ms                    |   First replay | Second replay |
| ------------------------------------ | -------------: | ------------: |
| All served requests p50 / p95 / p99  | 24 / 104 / 185 |  12 / 47 / 73 |
| Module pages p50 / p95 / p99         | 38 / 117 / 180 |  19 / 52 / 71 |
| First overview per process p50 / max |  1,117 / 2,206 |     592 / 665 |

There were only five process-first observations per replay. These intervals include local service work and blocker waits within requests. They exclude application setup, process launch, browser rendering and network distribution. The OS cache remained in place. Host load changed during the test. The second controller also sent an expected order digest instead of a list of expected IDs. Module-page p95 on the second installation was 37 and 58 ms. No speedup claim follows. Median successful request work was 37 blocks and 65 charged statements. Maxima were 295 and 309. The synchronous bridge performs many round trips, so remote database latency remains a risk.

The [summary](results/summary.json) separates median build, verification, preparation and publication times. For changed inputs those were 605, 3,673, 184 and 13 ms. These are medians of separate operations. They omit the cold correctness oracle, export diagnostics and runner overhead. The largest selected tip has 31,581 source lines. These data cannot establish capacity or cost at ten million lines.

## Boundary and recovery

1. [Worker](worker.cjs) uses the existing TypeScript producer, compact writer and separate native admission. [Capture](capture.cjs) records newly added keys. [Repeat verification](repeat.cjs) checks the fresh authority, two archives and previously admitted cold witnesses. Qualification still depends on the explicit public identity and export pass.
2. [Bundle](bundle.cjs) derives physical positions from compact records and binds both inventories in a signed manifest. [Publication](publication.cjs) fences a writer generation and transactionally stores new blocks, checks readback and advances the contiguous head. Identical retries succeed once. Conflicting output, stale leases, invalid signatures, missing content, omitted lookup pages and gaps fail.
3. [PostgreSQL](schema.sql) uses separate read roles and row-level restrictions. The [reader](reader.cjs) replaces only the experiment's SQLite block transport and binding lookup. It verifies the native roots and block types on demand and meters the compatibility pages. The [application adapter](store.cjs) checks scope before and after the callback, validates retained coordinates and persists exact result registrations. The access grant is local. The writer is a trusted test administrator. This arrangement is not a production authority or an approved seal format.
4. [Recovery](recovery.cjs) exited the writer process at manifest insertion, content insertion, lookup insertion and head advancement before commit. No uncommitted snapshot became visible. Two racing retries delivered one new snapshot with the same signed manifest as a clean build. Revocation between read and disclosure denied the response. The six read and registration paths failed after revocation. A corrupt content or compatibility root prevented disclosure. Restoring each block restored reads. No production failover, competing deletion, garbage collection, distributed lease manager or multi-worker merge was tested.

## Promotion decision

| Subsystem                                        | Decision                                         | Next evidence                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Frozen differential controls and counterexamples | Ready for integration into qualification tooling | Keep strict failures visible                                                                                    |
| Native representation and deterministic replay   | Promising                                        | Test mixed producers, external origins, nonempty contexts and global invalidations                              |
| Durable publication and application binding      | Promising                                        | Exercise the actual publication authority, live revocation, lease races, cleanup and restore                    |
| Durable per-revision v1 lookup                   | Requires redesign                                | Approve a versioned stable order and reference contract under ADR-0032, including historical v1 lookup handling |
| Synchronous point-by-point PostgreSQL bridge     | Rejected as the production transport             | Batch physical reads and measure latency over a real network                                                    |
| Retirement of the primary                        | Rejected                                         | Satisfy the remaining [gates](../replay-cost/READINESS.md) and obtain separate approval                         |

For migration, first dual-write behind a disabled-by-default reader, keep the primary as the independent oracle, compare existing history and exercise rollback under the real authorization and publication services. Route a bounded canary only after those checks pass. Roll back by routing reads and publication back to the untouched primary. Keep every previously issued public reference resolvable. Do not remove historical data until restore, retention and garbage collection are qualified.

## Original verification scope

Fresh checks passed for the seven qualification tests, the frozen cross-repository checks, the Projection Engine contract suite, 64 app unit tests, 85 TypeScript worker tests, semantic input verification and formatting. The workspace test, typecheck, lint, build and boundary commands completed from Turbo cache. Run the package checks with the configured Jena toolchain.

```sh
pnpm --filter @narys/projection test
pnpm --filter @narys/app exec vitest run --maxWorkers=1 tests/unit/sir-workspace-reads.test.ts tests/unit/sir-read-access.test.ts tests/unit/scoped-projection-wire.test.ts tests/unit/sir-inspector.test.ts
pnpm --filter @narys/worker exec vitest run --maxWorkers=1 tests/unit/sir-typescript.test.ts
pnpm --filter @narys/semantic-model verify:inputs
```

There was no external model call, additional private repository access, deployment or change to the primary. Independent integration review remains outstanding.

## Reproduce

From the repository root with locked dependencies, run `bash experiments/sir-shadow/independent/run.sh verify` to verify the retained artifacts, old controls and negative tests. The command checks evidence integrity. It cannot grant promotion.

For a fresh experiment, set `PGBIN` to the directory of PostgreSQL 19 binaries and `NARYS_JENA_BIN` to the configured Jena distribution. Install the repository Chromium and Playwright CLI, or set `PW` to the CLI executable. Use `bash experiments/sir-shadow/independent/run.sh run`. This fetches only the pinned public Git objects. To rebuild both workers using a previous run’s pinned local mirrors, use `bash experiments/sir-shadow/independent/run.sh run /absolute/path/to/prior-private-run`. The script creates an ignored private run directory, binds to loopback, runs one history at a time and stops its own services. Use `bash experiments/sir-shadow/independent/run.sh replay /absolute/path/to/prior-private-run` for an independent database run with the corrected worker and oracle inputs. The strict byte gate rejects older worker outputs. Rebuild them from their Git mirrors to use this runner. Both modes keep the results and return nonzero when the strict request check fails. The ten matched refusals must remain visible.

The original baseline used the separate phases during development. The second cluster used the assembled replay command with the stored verified worker outputs. Both clusters stopped after the checks. The combined fresh-fetch command has not been rerun as a single invocation. Use `node experiments/sir-shadow/independent/replication.cjs <first-results> <second-results>` to compare two result directories. The run depends on package versions and the pinned worker, compiler, ontology and validator code. Keep private directories containing credentials and source out of version control.
