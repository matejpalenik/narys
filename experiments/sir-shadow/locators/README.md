# Public record lookup for a compact SIR replica

**Keep the primary authoritative.** The smaller address translator is worth testing where Narys already retains a primary record index. Building that index just for the replica would cost more than keeping the complete compact directory. The session cache alone could resolve only about half of the fixed workload.

[Plan fixed before implementation](PLAN.md) · [Generated trials](results/cases.jsonl) · [Historical trials](results/history.jsonl) · [Previous directory study](../replica/README.md)

## What changes on a read

1. Preparation checks the signed compact grant, the admitted public snapshot and the retained excerpts. Each request checks workspace, revision and permission. Only a ready primary answer starts a comparison. The replica never serves the client.
2. The same Projection Engine operation runs with fresh compact handles. Each strategy maps the same public references to private addresses.
3. The direct reader reconstructs the complete public ID from compact data before accepting a position. A missing address causes an explicit fallback. A conflicting position or result disables the binding. The controller checks permission again before returning the primary answer or updating a cache.

| Strategy     | Durable replica lookup data                                                           | How it gets an address                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| A · Complete | Ordered catalog and a 224-entry-per-page reverse map for all records and associations | Test candidate positions from the public ID prefix against the complete ID.                                                        |
| B · Catalog  | Ordered module and boundary catalog and their positions                               | Resolve catalog entries and follow compact relationships within the request.                                                       |
| B · Session  | Same catalog, plus up to 128 positions in memory per trial session                    | Learn positions for public IDs present in matched results. Reissue refreshes a position. Clearing the session loses all hints.     |
| C · Shared   | A vector of translation intervals and a binding per pin                               | Get a record's position from the primary index, find its shard and subtract the base. Use the same ordered index for keyset pages. |

C uses the real [PostgresSirDirectory](../../../packages/shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-directory.ts) to obtain the position of **every** admitted record. [Preparation](positions.cjs) checks each slot, the exact order of the records, and the padding at 128-record page boundaries. A shard can contain multiple pages. Translation rejects padding, invalid positions and gaps. No address enters the public wire or the cursor.

[The SQL adapter](primary.cjs) creates a disposable lookup table for one snapshot per connection. It uses public record IDs, kinds, positions and three indexes. It mirrors the [application's ordered lookup](../../../apps/narys/src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads.ts) with binary collation and a fixed snapshot key. It omits record payloads, associations, legacy null positions, actual publication, concurrent tenants and application authorization. Its size measures the cost of this separate test table. It cannot establish the marginal cost of a production query.

## Results

The study visits four Narys revisions newest first and runs two passes per revision. Each pass has the same 528 fixed requests across all revisions. Of these, 28 stop at the primary. The table counts a request once. The linked journey starts with a module page, follows visible structure and callables, then reads a delivered source reference before and after a cache reset.

| Strategy     | Final lookup file, bytes | Fixed matches out of 500 ready | Fixed fallbacks | Linked matches out of 96 ready | Linked fallbacks |
| ------------ | -----------------------: | -----------------------------: | --------------: | -----------------------------: | ---------------: |
| A · Complete |               23,674,880 |                            500 |               0 |                             96 |                0 |
| B · Catalog  |                  212,992 |                            272 |             228 |                             40 |               56 |
| B · Session  |                  212,992 |                            272 |             228 |                             92 |                4 |
| C · Shared   |                  196,608 |                            492 |               8 |                             96 |                0 |

All 164 successful module page comparisons for C preserved the ordered public IDs and continuations. C matched 60 inspector answers, 48 caller queries, 8 branch reads and 4 workflow reads. The full primary check covered 383,760 retained span occurrences. The fixed inspector workload separately verified 51 cited excerpts. The two C fallbacks per pin are a provenance request by association ID and a mixed record batch with an absent ID. The application still needs an authoritative answer in both cases. Both passes had the same counts per operation. This workload is a qualification sample. Production traffic could have a different mix of requests.

### Storage and preparation

| Revision  | Records | Analysis and admission, s | Test table setup, s | Table with indexes, MB | A / B / C preparation, s | New C data blocks | C compressed bytes added, including manifest |
| --------- | ------: | ------------------------: | ------------------: | ---------------------: | -----------------------: | ----------------: | -------------------------------------------: |
| `a3aca3a` | 493,944 |                     61.11 |                5.60 |                 265.05 |       9.86 / 9.44 / 9.34 |                 5 |                                       19,830 |
| `521ffd9` | 493,944 |                     60.18 |                5.53 |                 265.58 |     14.02 / 9.23 / 10.71 |                 0 |                                          843 |
| `0355fa0` | 493,225 |                     55.84 |                5.36 |                 265.40 |      10.54 / 9.34 / 9.13 |                 4 |                                       14,385 |
| `4c7f0ab` | 491,658 |                     54.23 |                6.53 |                 264.94 |     11.80 / 10.66 / 9.21 |                 5 |                                       19,833 |

The earlier A study retained 23,724,032 bytes. This replay used a different private workspace label in the private manifest, and A's file was three SQLite pages smaller. The comparison below uses the paired rerun. Both studies agree on the public snapshots, module order, matched queries and retained evidence counts.

C reduced the extra SQLite directory by 99.17% compared with A. For the two identical selected trees, only the 843-byte compressed binding was new. The on-disk file stayed at 81,920 bytes. This saving excludes the shared primary, the compact archive, evidence acquisition, logs and scratch. Table sizes use decimal MB. Node peak RSS was 5.01–5.04 GiB.

### Local module page latency

Each cell gives p50 / p95 / p99 in milliseconds using nearest rank on 41 page requests per revision. The first pass opens fresh handles with an empty session. The repeat also resets session state and reverses the order of the three variants after A. Filesystem and database pages can be warm on either pass. The p99 here is the maximum.

| Revision  |            A first |   B catalog first |   B session first |           C first |          C repeat |
| --------- | -----------------: | ----------------: | ----------------: | ----------------: | ----------------: |
| `a3aca3a` |  9.5 / 18.5 / 28.8 | 8.3 / 18.9 / 31.4 | 8.1 / 21.4 / 28.1 | 7.7 / 19.4 / 21.9 | 7.3 / 11.1 / 20.8 |
| `521ffd9` | 10.0 / 21.7 / 26.8 | 8.0 / 21.5 / 33.3 | 9.0 / 18.8 / 32.8 | 7.3 / 21.9 / 25.6 |  6.5 / 8.3 / 10.4 |
| `0355fa0` | 10.2 / 21.1 / 24.5 | 9.2 / 21.6 / 40.0 | 8.9 / 19.2 / 25.4 | 8.7 / 19.8 / 22.8 |   6.1 / 7.6 / 8.8 |
| `4c7f0ab` |  9.9 / 23.4 / 28.3 | 7.4 / 20.9 / 39.4 | 9.0 / 18.5 / 42.9 | 8.1 / 19.7 / 20.2 | 8.2 / 11.3 / 15.7 |

The timer covers replica opening, lookup, projection, serialization, comparison and close. It excludes the primary answer, preparation, network and browser. C used 500 extra SQL statements, 2,844 returned rows and 325,679 logical JSON bytes in one fixed pass. The maximum charged work for one fixed C request was 266 statements and 242 block reads. The 150 ms local module p95 gate only qualifies another experiment.

## What still scales with repository size

For N records plus associations, M catalog entries, F shards, K requested records and D vector depth, the complete directory needs O(N) space per pin. The catalog needs O(M), which can itself grow linearly. Session state is O(128) per live binding. Hint discovery walks only the bounded successful response within the item budget.

C adds O(F) translation entries on a fresh layout. With identical geometry and identical shard keys, deterministic encoding produces the same data blocks. The new fixed-schema manifest holds the public binding and root. Page allocations can still grow, and a shift in early shard lengths can rewrite O(F) intervals. The primary still stores its own revision-specific O(N) lookup. No result here establishes constant total storage per commit.

Translation uses binary search with O(D log F) block visits per point before caching. The intended PostgreSQL index work is O(K log N) for independent points or O(log N + K) per catalog kind for a keyset page. Row counts measure what reached the reader. Actual planner work, production collation, remote latency and concurrent load remain unverified. A page can require additional compact reads. Existing unpaged methods and large relationship buckets retain their earlier limits.

Every strategy still enumerates all records and associations during preparation and verifies the retained evidence. C temporarily stores one 64-bit offset per record, plus the binder, primary, evidence set and O(F) interval table. The other scratch counters measure SQLite temporary pages. These are different quantities. Peak RSS covers Node with all strategies and the oracle. It excludes Java and PostgreSQL. There is no measured peak for all scratch space.

## Verification and reproduction

Run from the repository root with the frozen dependencies and Node 26.14.0. The evidence checks compare saved results with the pinned references. The live checks exercise the readers. The unit tests generate 12 uneven layouts and check position translation, cache eviction and rejection of altered evidence.

```sh
bash experiments/sir-shadow/qualification/prototype/run.sh verify
bash experiments/sir-shadow/replica/run.sh verify
bash experiments/sir-shadow/locators/run.sh verify
bash experiments/sir-shadow/locators/run.sh test
```

Set `NARYS_JENA_BIN` and `PGBIN` to the configured Jena and PostgreSQL binary directories. Use a host that permits local PostgreSQL shared memory and a private Unix socket under `/private/tmp`. The runner creates a private cluster with TCP disabled and stops it on exit. Its data and the generated controls stay in ignored private directories. For `history`, also supply `NATIVE_CONTROL` and `PIN` from the [authorized admission study](../replica/README.md). Historical reproduction requires its original sources, signed archive and pinned environment.

```sh
bash experiments/sir-shadow/replica/run.sh check
bash experiments/sir-shadow/locators/run.sh check
bash experiments/sir-shadow/locators/run.sh history
```

On the three generated revisions A matched 132 of 132 ready requests, B with hints matched 123 and C matched 126. On Narys the same hint cache resolved only 272 of 500 ready requests. Cache coverage depends on which references the user has seen and which the session has evicted. The generated examples alone would overstate its usefulness.

The first local attempt stopped during `initdb` because the sandbox denied shared memory. The isolated rerun succeeded. Each generated revision adds 14 [fault controls](faults.cjs). They cover wrong scope, permission loss before return, refusal, resource exhaustion, cache publication, withheld divergent results, missing positions, incorrect positions and quarantine. The earlier reader suite separately covers historical replay, stale and altered cursors, invalid grants, missing evidence and corruption. The local permission callback cannot certify the production authorization path.

This study adds optional hooks to the earlier reader and comparison harness. The previous results are unchanged. Git revision `c5f9d5b` retains the exact earlier harness. The qualification reference remains unchanged.

## Recommendation

Keep A for standalone replay where complete public-ID resolution matters. Reject B by itself as a general lookup mechanism. C merits testing only alongside an existing authorized primary index. For the next test, capture the positions during publication and read retained snapshots through the application adapter. Compare additional SQL work, write-ahead logging, end-to-end latency and authorization behavior with primary-only reads. A reader must safely handle legacy snapshots and direct association requests before it can replace the complete directory.

No production import, schema, policy, frontend, release or public reference changed. Rollback consists of stopping the private comparison. The earlier **NO-GO** for primary promotion stands.
