#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
unset STUDY_TARGET QP QH
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
if [ "${1:-}" = verify ]; then
  (cd "$here" && shasum -a 256 -c checksums.sha256 >/dev/null)
  node "$here/verify.cjs" "$here/results"
  exit
fi
test -e apps/worker/node_modules/tsx/dist/loader.mjs
mkdir -p "$here/../private"
work=$(mktemp -d "$here/../private/replica.XXXXXX")
echo "Private output in $work" >&2
export S="$work" E="$here/../qualification/controls"
nodejob() {
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
case "${1:-check}" in
  check)
    : "${NARYS_JENA_BIN:?Set NARYS_JENA_BIN to the configured Jena executable}"
    export JVM_ARGS=-Xmx2048m
    nodejob "$here/prepare.cjs"
    nodejob "$here/acceptance.cjs" | tee "$work/cases.jsonl"
    ;;
  points)
    for n in 512 224 224 512; do
      nodejob "$here/points.cjs" "$n" | tee -a "$work/points.jsonl"
    done
    nodejob "$here/catalog.cjs" | tee "$work/catalog.jsonl"
    node "$here/verify.cjs" "$work" points
    ;;
  history)
    : "${NATIVE_CONTROL:?Use the authorized private native admission study}"
    : "${PIN:?Use the original authorized acquisition artifacts}"
    : "${NARYS_JENA_BIN:?Use the original Jena environment}"
    export S="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls"
    export DESTINATION="$work" JVM_ARGS=-Xmx8500m
    for name in producer projection implementation; do
      shasum -a 256 -c "$E/$name.sha256" >/dev/null
    done
    nodejob - <<'NODE'
const root='./experiments/sir-shadow/qualification/reference/';
const trust=require(root+'trust.cjs');
const {trusted}=require(root+'binding.cjs');
trust.implementation().then(release=>require('node:assert/strict').equal(release,trusted().implementation));
NODE
    leaf=${2:-224}
    case $leaf in 224|512) ;; *) echo "Use a 224 or 512 row point leaf." >&2; exit 2 ;; esac
    for i in 3 2 1 0; do
      nodejob "$here/history.cjs" "$i" "$leaf" | tee -a "$work/history.jsonl"
    done
    ;;
  *)
    echo 'Usage: bash experiments/sir-shadow/replica/run.sh [check|points|history|verify]' >&2
    exit 2
    ;;
esac
