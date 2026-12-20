# Can we read the architecture without the primary semantic store?

**Yes for the tested reads. Keep the primary writer and its rollback path.** This is a private qualification of the [native worker experiment](../native-worker/README.md) at `d89a3fb6c18e046ebb3c1c045f655b26344724d7`. The current writer still supplies the admission decision and verification stamp. An absent compact revision exposed a failure mode at activation. The single-database experiment below addresses that specific race.

## What was measured

On 20 December 2026 we restored the signed native worker trial from the [five public histories](../cross-repository/targets.txt). Each contributed ten consecutive commits, a structural control at each revision, a retained worker result at each revision and one eligible resume control. The original jobs had the provider offline. The eligible additions came from recorded local proposals. We ran no new analysis or model. The same compact reader and requests applied to every history.

| Check                      | Observation                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Access to primary SIR data | 27 empty payload tables and views. All 324 direct reads denied per check. All 17 test logins excluded from the control database.               |
| Structural exports         | 50 matching full draft.4 byte digests. The original exports total 6,485,657,093 bytes.                                                         |
| Worker snapshots           | 55 matching canonical identities. The retained-byte and location commitments cover 448,121 entries, counting repeated revisions and controls.  |
| Projection and app         | 2,409 exact responses and 210 equal sets. All ordered results matched. The remaining 21 original caller requests were unserved.                |
| Separate caller protocol   | 10 large histories, 1,040 pages, 8,300 sites and 8,300 citations. Ordered results, expiry and revocation checked.                              |
| Navigation                 | 90 stale cursors refused per reader. Both readers open explicit historical snapshots and withhold the 50 ineligible jobs from the current map. |
| React and HTTP             | Each reader handled 50 explicit historical route journeys and 15 browser journeys. The final browser run returns to the primary reader.        |

Only raw records and provenance have unordered semantics. Both primary sets for one eligible control changed order relative to the archived run. The set digests matched. We do not sort scenes, inspector responses, traversals or pages to manufacture equivalence. The unpaged caller refusals include eight primary harness assertion failures. Separate probes reproduced the row or statement limit for all 21 cases. The private page protocol does not turn these into API successes.

| Served request duration on loopback |   Median |       p95 |       p99 |
| ----------------------------------- | -------: | --------: | --------: |
| Primary                             | 50.80 ms | 172.55 ms | 406.20 ms |
| Restricted shadow                   | 25.35 ms |  82.68 ms | 122.23 ms |

These are single observations of 2,619 matched questions per reader before co-location. The streams overlapped other checks on a shared host. They exclude refusals, preparation, offline replay, browser rendering and publication. They cannot establish a speedup, a hosting cost or capacity at ten million lines. The reproduction script schedules the streams serially to limit machine contention.

## Trust boundary

1. [Preparation](prepare.cjs) starts from a copy of the cleanly stopped trial. The control reader uses the full copy. A second database gets the schema, six authority tables, workspace grants for native readers and signed deliveries. A narrow table retains only job status and eligibility per workspace revision. No primary records, assertions, excerpts, indexes, job JSON or previous scenes are restored there. The application still needs the pinned inventory artifacts and authorized source mirrors for live source retrieval.
2. The first restore failed because the primary snapshot foreign key targets `sir_record`. This trial changes only that key in the disposable schema. [Origin keys](origins.cjs) derive from verified compact pins and signed deliveries. A composite foreign key binds workspace, internal snapshot key, public identity, revision and source ID. This is a proposed compatibility boundary. Production still has its original constraint.
3. [The test role](authority.cjs) checks its privileges, obtains the active identifier, checks the existing seal and handles issued scenes. The application checks workspace access. The compact database and native delivery roles restrict workspaces. [Direct probes](isolation.cjs) also reject the legacy reader on the new role and the new role check on an administrator. We prove database privilege separation. The lab controller, local identity fixture and both readers run under one operating system account.
4. [The comparison](compare.cjs) pairs separate request processes after they finish and checks both against the frozen responses. The private [Next fixture](../integration/next-fixture.cjs) builds the actual workspace, client and three route handlers. It substitutes the session host and candidate injection. The live source check uses pinned local Git content. There was no hosted login, live provider, production service flip or public API change.
5. The second restore puts the compact schema and the authority in one database. It excludes archived scenes and binds worker deliveries to their compact pins. After restart the Next journeys use those same tables. [Offline replay](inventory.cjs) reconstructs the complete drafts using the restricted roles and checks the signed proof of each retained span. The bounded app never runs this export.

## Failure and recovery

- A damaged native signature originally raised an assertion through the read endpoint. The shadow now returns `503 reader-unavailable` for invalid persisted deliveries. The original signature restores the same identity. The corrected trial started again from the frozen source.
- The first co-location probe found a grant on the obsolete compact scene table. The revised preparation revokes access and the restore excludes scene data. The test checks the actual privileges.
- [Split database trial](recovery.cjs). For all five histories the original header check permitted an activation within a transaction while the compact store was behind. We rolled it back before any commit. A preflight lookup catches an existing lag but can become stale. Missing permissions, mismatched workspaces and stale handles must remain unavailable.
- [Single database alternative](activation.cjs). In the same transaction, lock the pin, visible head and source binding, check the signed revision and call the existing activation method. All five stale preflights and damaged pins were refused. A competing update timed out under each lock and succeeded after rollback. Each prior map remained available. We then activated and checked all 50 presealed structural snapshots. These are isolated activation controls. They do not prove merge interval continuity or grant eligibility to the 50 withheld worker jobs.

## Decision and next gate

Keep the shadow reader as an integration candidate. Fresh writes need a verification stamp that covers the compact payload. The co-located trial locks activation rows. Normal reader calls still use multiple connections and existing stamps. The consistent read and mutation obligations in [ADR-0026](../../../docs/adr/adr-0026-bounded-semantic-reader.md) remain open.

The next test should create a fresh worker publication with **primary payload writes disabled**. Bind complete, authorized compact content and indexes to the admitted snapshot before exposing it. Verify stamp invalidation and reader consistency under concurrent mutation. Exercise lease loss, duplicate completion, interrupted publication and recovery, then compare with a detached full verifier. Require a decision on the new foreign key, verification authority and role profile before a production migration.

Retain the primary read path for rollback. Further gates include richer contribution and context support, public handling of large queries, map continuity, deletion safety, long histories, capacity and independent review. This run does not justify removing the old architecture.

## Repository checks

The application integration suite passed 85 tests across 22 files on the disposable PostgreSQL server. The log included an idle connection warning. The existing browser suite passed all four tests. Workspace tests, lint, type checks, boundaries and build used Turbo cache hits. Workspace formatting and the explicit experiment formatting check passed. The native worker and integration evidence checks also passed. No remote CI, independent review or production approval is implied.

## Reproduction

From the repository root with the workspace toolchain installed, verify the recorded evidence offline.

```sh
bash experiments/sir-shadow/payload-free/run.sh verify
```

For a new database run, use a trusted stopped [native worker lab](../native-worker/README.md#reproduce) under the ignored `experiments/sir-shadow/private` directory. Preserve its original mirror paths, PostgreSQL version, extensions, verification key and signed outputs. Set `PGBIN` to that PostgreSQL binary directory. Configure `PW` for the installed Playwright CLI if the project wrapper is unavailable. Use a copy-capable filesystem or allow space for a full physical copy. The script creates and stops its own loopback server and retains the private trial for investigation.

```sh
bash experiments/sir-shadow/payload-free/run.sh run "$STOPPED_NATIVE_LAB"
```

The [input plan](PLAN.md) and [activation follow-up](ACTIVATION.md) define the failure conditions. [Checks](results/checks.json) and [per-revision measurements](results/snapshots.jsonl) contain public identifiers, normalized response commitments, timing samples in original question order, retained evidence digests and control results. Use the [frozen questions](../native-worker/results/pins.jsonl) and [eligible controls](../native-worker/results/controls.jsonl) for the corresponding request order. Keep cluster files, credentials, source and raw responses private.
