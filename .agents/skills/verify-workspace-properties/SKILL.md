---
name: verify-workspace-properties
description: Check Narys private evidence, pinned Files and coverage disclosure, atomic PostgreSQL setup and publication, first-map recovery, and map continuity when workspace access, inventory, evidence, migrations, leases, or merge analysis changes.
---

# Verify workspace properties

Read the scoped [disclosure](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-001-revision-bound-disclosure.md), [publication](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-002-atomic-publication.md), and [map continuity](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-003-contiguous-map-advancement.md) property records and manifests. Use [maintain-formal-verification](../maintain-formal-verification/SKILL.md) to check correspondence, detect input drift and record renewed evidence.

Set `NARYS_TEST_DATABASE_URL` to the local PostgreSQL test cluster as documented in [database operations](../../../docs/how-to/postgresql.md). Run the property harnesses from the repository root.

```bash
pnpm --filter @narys/app exec vitest run --maxWorkers=1 \
  tests/unit/sir-inspector.test.ts \
  tests/unit/sir-workspace-reads.test.ts \
  tests/integration/pinned-git-source.test.ts \
  tests/integration/sir-postgres-publication.test.ts \
  tests/integration/sir-worker-cutover.test.ts \
  tests/integration/migrations.test.ts \
  tests/integration/postgres-concurrency.test.ts \
  tests/integration/sqlite-cutover.test.ts \
  tests/integration/merge-continuity-model.test.ts
pnpm test:browser
```

The database harnesses use isolated PostgreSQL databases with pgvector. The cutover harness uses a synthetic read-only SQLite import source. The disclosure checks cover the authorized snapshot, selection and evidence citation, pinned inventory, isolated dependency access and current viewer role. The publication checks cover expired and replaced leases, stale generations, rollback before job completion and retry. The worker replay covers one hosted receipt per revision and uses the actual ontology admission for the reconstructed candidates.

Set `NARYS_JENA_BIN` to the installed Apache Jena bin directory before running the worker replay. Record every skipped case. The bounded merge-event model still checks the approved contiguous-advancement property. The canonical worker tests verify generation fencing and exact comparison endpoints. They do not establish correspondence to the model's contiguous-advancement guarantee.

When reestablishing detection, use only a disposable checkout and database. Change one covered guard or transaction boundary. Confirm that the corresponding test fails, discard the change and run the unchanged candidate again. Record the tested revision, checker bounds, result and any missing evidence. Keep the bounded model result distinct from the observed application result.

The [historical #11](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/managed-extraction-issue-11-property-verification.md) and [#12](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/managed-extraction-issue-12-candidate.md#workspace-property-verification) checks apply to their recorded revisions. Use the current commands above for the canonical implementation.
