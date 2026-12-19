#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
bash "$here/../replay-cost/run.sh" verify >/dev/null
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
case "${1:-verify}" in
  verify|strict)
    node --test "$here/harness.test.cjs"
    node "$here/report.cjs" | cmp - "$here/results/summary.json"
    if [[ "${1:-verify}" == strict ]]; then
      node "$here/verify.cjs" "$here/results" "$here/targets.txt" 10 --require-exact
    else
      node "$here/verify.cjs"
    fi
    ;;
  fetch|run|report|cache)
    op=$1
    shift
    unset GIT_CONFIG_COUNT GIT_CONFIG_PARAMETERS GIT_DIR GIT_WORK_TREE GIT_ALTERNATE_OBJECT_DIRECTORIES
    export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
    node "$here/$op.cjs" "$@"
    ;;
  *) echo 'Use verify, strict, fetch, run, cache or report.' >&2; exit 2 ;;
esac
