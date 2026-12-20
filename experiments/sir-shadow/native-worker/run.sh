#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
integration="$here/../integration"
case "${1:-verify}" in
 verify)
  (cd "$here" && shasum -c checksums.sha256 >/dev/null)
  bash "$integration/run.sh" verify >/dev/null
  node --import ./apps/worker/node_modules/tsx/dist/loader.mjs --test "$here"/*.test.cjs
  node --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$integration/check.cjs" "$here/results"
  node "$here/check.cjs" "$here/results"
  ;;
 run)
  shift
  exec bash "$integration/run.sh" native "$@"
  ;;
 *) echo 'Use verify or run.' >&2; exit 2 ;;
esac
