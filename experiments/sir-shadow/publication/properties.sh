#!/usr/bin/env bash
# Called only by run.sh in a new private cluster.
set -euo pipefail
: "${OUTPUT:?}" "${NARYS_TEST_DATABASE_URL:?}"
unset NARYS_BROWSER_DEMO_PROJECT
pnpm --filter @narys/semantic-model generate:fixtures >"$OUTPUT/fixtures.log" 2>&1
status=0
pnpm --filter @narys/app exec vitest run --maxWorkers=1 --testTimeout=30000 \
  tests/unit/sir-inspector.test.ts tests/unit/sir-workspace-reads.test.ts \
  tests/integration >"$OUTPUT/app.log" 2>&1 || status=1
grep -E 'Test Files|Tests +|Duration|FAIL ' "$OUTPUT/app.log" | tail -15 || true
pnpm test:browser >"$OUTPUT/browser.log" 2>&1 || status=1
grep -E '[[:digit:]]+ (passed|failed|skipped)|Tasks: ' "$OUTPUT/browser.log" | tail -10 || true
exit "$status"
