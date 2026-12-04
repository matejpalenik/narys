---
name: verify-workspace-properties
description: Check Narys private evidence, pinned Files and coverage disclosure, atomic SQLite setup and publication, first-map recovery, and map continuity when workspace access, inventory, evidence, migrations, leases, or merge analysis changes.
---

# Verify workspace properties

Read the scoped [disclosure](../../../docs/verification/PROP-001-revision-bound-disclosure.md), [publication](../../../docs/verification/PROP-002-atomic-publication.md), and [map continuity](../../../docs/verification/PROP-003-contiguous-map-advancement.md) property records and manifests. Use [maintain-formal-verification](../maintain-formal-verification/SKILL.md) to check correspondence, detect input drift and record renewed evidence.

Run the property harnesses from the repository root.

```bash
pnpm --filter @narys/app exec vitest run --maxWorkers=1 \
  tests/integration/workspace-properties.test.ts \
  tests/integration/merge-publication.test.ts \
  tests/integration/merge-continuity-model.test.ts \
  tests/integration/repository-inventory.test.ts \
  tests/integration/migrations.test.ts \
  tests/integration/managed-extraction-protocol.test.ts \
  tests/integration/legacy-extraction-upgrade.test.ts \
  tests/integration/onboarding-source-evidence.test.ts \
  tests/integration/pinned-onboarding-handoffs.test.ts \
  tests/integration/mapping-range-coverage.test.ts
```

Expect all applicable cases to pass. The SQLite harnesses use temporary migrated databases. They check exact evidence contexts and current access for Files, coverage member paths and graph queries. The recorders check recovery of uploads and accepted turns, atomic investigation and coverage checkpoints, sealed graph pages, atomic promotion and replay. The single-session cases cover wrong proof profiles, missing endpoint roles, one corrective turn, and distinct queue and scan evidence. The browser fixture checks publication-bound Component search. The upgrade harness checks that an unfinished legacy checkpoint is held at the accepted revision. The continuity model checks bounded merge event sequences. The SQLite harness also rejects an initial map write when an existing revision owns the pointer.

For the opt-in cases, set `NARYS_TEST_ONBOARDING_CHECKOUT` to a local checkout at the pinned Narys revision recorded in the evidence. Set `NARYS_TEST_SCIP_NODE` and `NARYS_TEST_SCIP_TOOL_DIRECTORY` to the approved isolated TypeScript SCIP toolchain. Verify the source checkout SHA and record every skipped case. For HTTP and browser changes also run `pnpm test:browser`.

When reestablishing detection, use only a disposable checkout and database. Change one covered guard or transaction boundary. Confirm that the corresponding test fails, discard the change and run the unchanged candidate again. Record the tested revision, checker bounds, result and any missing evidence. Keep the bounded model result distinct from the observed application result.

Use the [#11 verification record](../../../docs/verification/managed-extraction-issue-11-property-verification.md) to reproduce the pinned Files, setup and inventory failure cases.
Use the [#12 verification record](../../../docs/verification/managed-extraction-issue-12-candidate.md#workspace-property-verification) for managed first-map disclosure, atomicity and pointer failure cases.
Use the [#12 repository map verification](../../../docs/verification/managed-extraction-issue-12-architecture-map.md) for staged publication, recovery and coverage failure cases.
