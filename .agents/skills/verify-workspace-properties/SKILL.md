---
name: verify-workspace-properties
description: Check Narys starting-map evidence disclosure and atomic SQLite publication when workspace access, evidence, migrations, leases, or publication changes.
---

# Verify workspace properties

Read the scoped [disclosure](../../../docs/verification/PROP-001-revision-bound-disclosure.md) and [publication](../../../docs/verification/PROP-002-atomic-publication.md) property records and manifests. Use [maintain-formal-verification](../maintain-formal-verification/SKILL.md) to check correspondence, detect input drift and record renewed evidence.

Run `pnpm --filter @narys/app exec vitest run tests/integration/workspace-properties.test.ts` from the repository root. Expect all Vitest cases to pass. The tests use temporary migrated SQLite databases. They check the exact evidence context and current role, and exercise stale leases, stale versions, interrupted publication, recovery and replay. For HTTP and browser changes also run `pnpm test:browser`.

When reestablishing detection, use only a disposable checkout and database. Change one covered guard or transaction boundary. Confirm that the corresponding test fails, discard the change and run the unchanged candidate again. Record the tested revision, checker bounds, result and any missing evidence. These checks are empirical and cover the starting map.
