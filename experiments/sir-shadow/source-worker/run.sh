#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
previous="$here/../standalone-worker"
case "${1:-verify}" in
  verify)
    unset REHEARSAL_RESULTS
    (cd "$here" && shasum -c checksums.sha256 >/dev/null)
    bash "$previous/run.sh" verify >/dev/null
    node "$here/check.cjs"
    node --test "$here/check.test.cjs"
    ;;
  run) exec bash "$previous/run.sh" run-source "${2:?provide a cleanly stopped native worker lab}" ;;
  *) echo 'Use verify or run.' >&2; exit 2 ;;
esac
