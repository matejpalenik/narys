---
name: verify-workspace-properties
description: Check Narys private evidence and pinned Files disclosure, atomic SQLite setup and publication, and map continuity when workspace access, inventory, evidence, migrations, leases, or merge analysis changes.
---

# Verify workspace properties

Read the scoped [disclosure](../../../docs/verification/PROP-001-revision-bound-disclosure.md), [publication](../../../docs/verification/PROP-002-atomic-publication.md), and [map continuity](../../../docs/verification/PROP-003-contiguous-map-advancement.md) property records and manifests. Use [maintain-formal-verification](../maintain-formal-verification/SKILL.md) to check correspondence, detect input drift and record renewed evidence.

Run the property harnesses from the repository root.

```bash
pnpm --filter @narys/app exec vitest run tests/integration/workspace-properties.test.ts tests/integration/merge-publication.test.ts tests/integration/merge-continuity-model.test.ts tests/integration/repository-inventory.test.ts
```

Expect all applicable cases to pass. The SQLite harnesses use temporary migrated databases. They check exact evidence contexts, current access, lease and version checks, interrupted publication, recovery and replay. The repository inventory harness checks pinned Files, current role at the SQLite read, and rollback and retry after interrupted setup and inventory writes. Its separate SCIP toolchain case is opt-in. The continuity model checks bounded event sequences. For HTTP and browser changes also run `pnpm test:browser`.

When reestablishing detection, use only a disposable checkout and database. Change one covered guard or transaction boundary. Confirm that the corresponding test fails, discard the change and run the unchanged candidate again. Record the tested revision, checker bounds, result and any missing evidence. Keep the bounded model result distinct from the observed application result.

Use the [#11 verification record](../../../docs/verification/managed-extraction-issue-11-property-verification.md) to reproduce the pinned Files, setup and inventory failure cases.
