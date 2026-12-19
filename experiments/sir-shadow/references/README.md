# Revision-independent lookup indexes and versioned references

**Keep this as a shadow.** A stable key can locate a record without rebuilding the public ID directory on each commit. Old links still require a way to resolve opaque public IDs. Neither the application nor the worker imports this code. The trial does not change public IDs, policy pins, production storage, publication or authorization.

[Experiment plan](PLAN.md) · [Initial failure](BOUNDARIES.md) · [Previous PostgreSQL comparison](../publication/README.md) · [Saved measurements](results/)

## What changes when someone opens a link

Suppose an engineer opens the same module in two commits. Its recipe still names the same path. Its draft.4 ID, the authorized snapshot, the evidence binding and the link the engineer receives can all change.

1. The [controller](prepare.cjs) admits the real TypeScript result with schema and Jena. It verifies the native assembly, ordered fingerprints of all seven collections, every record and association position, and all retained source bytes against the signed compact archive. It retains the [v1 directory](../replica/directory.cjs) with 224 entries per point page as an explicit compatibility cost. It saves the oracle requests and answer digests for a separate process.
2. The [index writer](indexes.cjs) evaluates the archive's typed identity recipes with a private revision atom. It preserves literals, nested references and derived hashes. Its keys describe a recipe in a repository. An edit that moves a declaration or changes a dependency can change its key. It makes no claim that two similar functions are the same entity across renames.
3. A file directory selects a stable shard. Each lane stores sorted 32-bit prefixes and local slots in compressed pages of 256 pairs, with a second index for long lists. The versioned reference carries the shard, lane, full key and exact public ID. To resolve it, the [reader](reader.cjs) checks the authenticated scope, visits prefix candidates, recomputes both identities and verifies the grant. It never trusts a prefix or a slot as identity.
4. Two persistent ordered trees cover source modules and declared boundaries. A versioned cursor selects the next window by stable key. The unchanged Projection Engine receives just that window in public ID order. A private envelope carries the stable display order, page identity and continuation. Its response digest is checked against the engine reading the full admitted model restricted to the same independently selected window. This checks the selected entries, links, evidence, coverage and limitations. Window membership and page-local relationships can differ from v1. A filtered or incomplete window fails closed.
5. The [private protocol](tickets.cjs) authenticates a binding with a temporary local key. It binds references and cursors to workspace, origin, input scope, snapshot, grant, directory root and projection policy. Cursor scope and page size must also match. Each request checks current permission before work and before release. The reader can issue another reference for a witnessed entry. Reopening an old link keeps its original snapshot.

**Compatibility.** Select the protocol explicitly. The legacy path keeps v1 public ordering, cursors and public-ID lookups. A caller with only a bare ID can request an upgrade under the original grant. A missing ID cannot become a versioned reference. The mixed batch with a missing ID stays on v1. A broken or stale versioned request fails with no retry on v1. Anchored detail pages retain the existing order and continuation rules. Only the two top-level catalogs use the experimental order.

## Measurements

### Four authorized Narys revisions

The stable lookup database ended at **6,668,288 bytes**, 71.7% smaller than the 23,560,192-byte v1 database in the same chronological run. Keeping both costs **30,228,480 bytes** before private binding files, archive, primary storage or replication. This experiment retains both directories. It establishes no storage reduction for the deployed application.

| Commit    | Record and association positions | New v1 bytes | New v2 bytes | New v2 data blocks | v2 build | Full admission |
| --------- | -------------------------------: | -----------: | -----------: | -----------------: | -------: | -------------: |
| `4c7f0ab` |                          510,877 |    4,693,660 |    3,930,105 |              2,689 |   7.16 s |       129.89 s |
| `0355fa0` |                          512,490 |    4,696,084 |      953,714 |                510 |   9.20 s |       132.87 s |
| `521ffd9` |                          513,222 |    4,698,081 |      114,673 |                 62 |  11.31 s |       209.23 s |
| `a3aca3a` |                          513,222 |    4,697,863 |          956 |                  0 |   5.3 ms |       209.83 s |

[Write measurements](results/history-writes.jsonl) count compressed payloads plus 32-byte block keys, including one manifest per revision. SQLite page allocation explains the larger file sizes. The unchanged final pair used the same directory root. The final v2 build read two archive blocks, used no sort table and added only a 956-byte manifest. The controller also saved a separate 1,385-byte binding file per snapshot, including a 942-byte token. V1 added 2,317 data blocks on the same pair. The generated expression edit also added zero lookup data blocks, but required recomputation because the input root changed.

The [clean audits](results/history-audits.jsonl) matched every manifest root and checked 1,972,771 record positions and 77,040 association positions across the four snapshots. Preparation compared 383,760 retained excerpts byte for byte. These are counts across revisions. An independent full build of the last index took 8.56 s. The v1 preparation time of 19.8–31.7 s includes the semantic and evidence comparisons. It cannot serve as a like-for-like index creation baseline. The largest SQLite sort tables used 180,224 bytes in v2 and 9,494,528 in v1. The controller's peak Node RSS reached 4,464,944 KiB, excluding Jena.

### Reads

Each [complete run](results/history-reads.jsonl) and [repeat](results/history-repeat.jsonl) covered four historical snapshots with independent request state. Counts below describe one run. Each versioned pass checked the same set. The second pass used an isolated copy without a v1 database.

- V1 reproduced 500 successful answers and 28 refusals across 528 requests. The 500 include 168 catalog requests, four mixed batches with an absent ID and 328 other queries. The versioned reader matched the 328 eligible queries, including bodies, summaries, direct callers, branch and workflow navigation, provenance and inspector output. That set included 51 verified citation selections.
- Every pass covered all 435 modules in each revision, in 37 pages at width 12, plus the architectural overview. The public hash order changed with each revision. The independent stable ordering digest stayed the same across this history. A saved cursor and point reference from each cold visit reopened in another process after the full directory history was present.
- The [additional traversal](TRAVERSAL.md) obtained a callable reference directly through the catalog and structure links. Its nine requests per snapshot matched the compact v1 adapter. Of eight inspector selections across the four revisions, five had verified excerpts and three were unavailable. The trial preserved those limitations.
- The 21 controls on each pin covered stale and cross-scope references, modified and cross-protocol cursors, wrong targets, a matching prefix with an incorrect full key, lost authorization, resource limits, absent compatibility storage and a corrupt manifest. Corrupting a disposable copy left the original readable.

Nearest-rank latency ranges across 16 snapshot passes follow. Each timed request opened fresh connections in an initialized process. OS caches could be warm. The legacy upgrade is an additional operation for old links. It took 8.4–44.0 ms at p95 across 83 attempts per snapshot in each run, including the batch with an absent ID.

| Operation              | Requests per pass |   p50, ms |     p95, ms |     p99, ms | Max directory reads | Max total blocks |
| ---------------------- | ----------------: | --------: | ----------: | ----------: | ------------------: | ---------------: |
| Module page            |                37 | 39.0–91.9 |  77.5–147.4 |  81.5–160.9 |                   4 |              177 |
| Selected module record |                 3 |  3.3–14.0 |    3.7–64.1 |    3.7–64.1 |                   4 |               22 |
| Other eligible queries |                82 | 11.8–25.9 | 102.6–210.6 | 163.2–336.8 |                  33 |              250 |

The module p95 threshold of 150 ms passed with little margin. The v1 preparation run recorded module p95 of 48.7–130.2 ms. Different selected windows, timing boundaries, validation work and machine load prevent a speedup claim. The sample of three record reads cannot characterize long-tail behavior. During replay, peak Node RSS reached 1,432,592 KiB. That includes the comparison harness and repeated requests. The maximum measured module page used 194 statement units including up to 177 block reads. Four directory reads alone do not describe the full cost.

[Cold visits](results/history-visits.jsonl) used two entries in a new Node process. Module loading and setup took 1.37–2.15 s after entering the script. The first request took another **1.24–1.94 s**. Its continuation took 11.9–25.2 ms. A service that incurs this startup cost on every request would miss the interactive target. The timings are local measurements with uncontrolled OS caches and concurrent admission work during earlier visits.

### Generated controls

Three generated snapshots cover identical input under a different revision and an edit within a function. The [catalog benchmark](results/catalog.jsonl) isolates the index at 435, 1,000, 10,000, 50,000 and 100,000 generated entries. It checks first, resumed, middle and last windows against a sorted array. At 100,000 entries a 12-item page plus lookahead needed at most five index reads over 40 new connections. The 40 immediate repeats hit the block cache. One replacement wrote eight blocks and matched a clean rebuild. The full catalog build took 1.10 s. This isolates the radix tree. For a changed root, the actual writer still recomputes the whole directory. The [generated tests](indexes.test.cjs) also force 2,349 equal prefixes across ten point pages and compare retained roots after 270 edits.

## Limits and decision

- An identical verified file root with unchanged repository, workspace, producer, format, policy, validator release and registry reuses the data trees. Additional lookup storage is O(1) in repository size for that case, assuming bounded identifiers. Every revision still needs its own manifest and authorization binding. Full admission, the legacy comparison, history retention and publication have separate costs.
- For changed roots the writer still visits every record and association and rebuilds the trees into a content-addressed store. With N positions, largest shard size S and M catalog entries, the writer does O(N log S) local sorting plus identity dependency evaluation and tree construction. It holds file and catalog metadata in memory, and uses temporary SQLite for the largest lane. Scratch numbers are logical high-water page counts for the sort tables. They exclude journals, Jena and other temporary files. Shifting local slots or high fan-out can change many pages.
- A point lookup costs tree depth plus a binary search of the local ranges, matching prefix candidates and identity dependencies. Collisions can force a longer scan. The request budget caps this work. An ordered window visits the search path and the pages for up to K + 1 entries. The engine sorts the K selected IDs and loads their witnessed neighborhood. A small directory read count alone cannot bound the cost of that neighborhood. The inherited [route adapter](../qualification/reference/routes.cjs) can still enumerate producer order runs for cross-shard comparisons or sort other collections.
- Qualification covers one deterministic producer, one repository per grant and contextless draft.4 snapshots. The protocol is local and uses a trusted controller. There is no shared production signing service, key rotation, web transport or live workspace authorization test here. The trial did not measure PostgreSQL publication, multiple workers, mixed producers, recovery or a ten-million-line repository. It does not replace the independently qualified primary.

Keep production reads on the current system. Before adopting this ordering, decide the public version, historical cursor support and migration under ADR-0032. An integration trial should issue references from authorized application responses, measure surviving bare-ID traffic and compare the combined storage and latency. A fallback for a supported legacy request must preserve its original permissions and ordering. Rollback leaves the current reader authoritative and removes the isolated sidecar after its experimental references are retired.

## Reproduce

Use the repository root, pinned dependencies, Node with SQLite and Zstandard, and the same configured Jena tools as the [replica trial](../replica/README.md). The offline verification needs no private inputs. The test command runs the generated property, collision and evidence controls and a catalog-only benchmark.

```sh
trial=experiments/sir-shadow/references
bash "$trial/run.sh" verify
bash "$trial/run.sh" test
```

For a live comparison, configure `NARYS_JENA_BIN`. Use `check` for the generated revisions. Use `history` for the four historical pins with the original authorized `PIN` and signed `NATIVE_CONTROL` archive. The controller prints the new private directory on stderr. Set `OUTPUT` to that exact path. Run the following sequence separately for each profile.

```sh
profile=check
bash "$trial/run.sh" prepare "$profile"
export OUTPUT=/absolute/path/printed/by/prepare
bash "$trial/run.sh" audit "$profile"
bash "$trial/run.sh" replay "$profile"
bash "$trial/run.sh" replay "$profile"
```

The [cold visit](bookmark.cjs) saves a live reference and cursor in a separate process. The [offline audit](audit.cjs) rebuilds each directory from scratch and checks every position against the archive. Each [replay](replay.cjs) opens the saved links, checks v1, upgrades eligible requests and runs two passes through the engine. The second pass has only the v2 directory and compact archive. The [fault tests](controls.cjs) damage a disposable copy. The harness uses the original pinned source excerpts for independent inspector comparisons.

Keep the private directory local. It contains source bytes, a signing secret and actual links. Discard it after verification. Only aggregate measurements, hashes and public snapshot identifiers belong in the tracked results. The offline gate checks those receipts against the prior inventories. It cannot replace a live run.
