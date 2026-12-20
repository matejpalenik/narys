#!/usr/bin/env bash
# Default verification needs the committed receipts and workspace dependencies only.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
integration="$here/../integration"
independent="$here/../independent"
native="$here/../native-worker"
unset DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL PGHOST PGPORT PGPASSWORD PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
unset NARYS_SHADOW_NETWORK NARYS_SHADOW_PAYLOAD_FREE ARCHIVE PIN QP QH STUDY_TARGET
unset GIT_CONFIG_COUNT GIT_CONFIG_PARAMETERS GIT_DIR GIT_WORK_TREE GIT_ALTERNATE_OBJECT_DIRECTORIES
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
export CI=1 TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
engine(){ nice -n 10 node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"; }
case "${1:-verify}" in
  verify)
    (cd "$here" && shasum -c checksums.sha256 >/dev/null)
    bash "$native/run.sh" verify >/dev/null
    node "$here/check.cjs"
    node --test "$here/check.test.cjs"
    exit 0 ;;
  run) ;;
  *) echo 'Use verify or run.' >&2; exit 2 ;;
esac
: "${PGBIN:?provide the same PostgreSQL binaries and extensions as the native trial}"
export NARYS_SHADOW_NATIVE_WORKER=1 NARYS_SHADOW_BATCH=evidence NARYS_SHADOW_CALLERS=1
private=$(cd experiments/sir-shadow/private && pwd -P)
old=$(cd "${2:?provide a cleanly stopped native worker trial}" && pwd -P)
[[ "$old" == "$private/"* ]]
test -f "$old/results/native.json"
test ! -e "$old/pg/data/postmaster.pid"
"$PGBIN/pg_controldata" "$old/pg/data" | grep -Eq 'cluster state: +shut down$'
test -z "$(find "$old/pg/data" -type l -print -quit)"
node "$native/check.cjs" "$old/results" >/dev/null
lab=$(mktemp -d "$private/payload-free.XXXXXXXX")
export OUTPUT="$lab"
echo "Private run in $lab" >&2
mkdir "$lab/pg"
cp "$old/pg/pass" "$lab/pg/pass"
if [[ $(uname -s) == Darwin ]];then
  cp -cR "$old/pg/data" "$lab/pg/data"
else
  cp -a --reflink=auto "$old/pg/data" "$lab/pg/data"
fi
test ! "$old/pg/data/PG_VERSION" -ef "$lab/pg/data/PG_VERSION"
test ! -e "$old/pg/data/postmaster.pid"
db(){ bash "$independent/database.sh" "$lab" "$1"; }
trap 'if [[ -f "$lab/pg/data/postmaster.pid" ]]; then db stop; fi' EXIT
db start
PGPORT=$(cat "$lab/pg/port")
export PGPORT
test "$PGPORT" != "$(cat "$old/pg/port")"
count=$(node -p "require('./experiments/sir-shadow/independent/worker.cjs').pins.length")
arm(){
  export OUTPUT="$lab/$1"
  if [[ $1 == shadow ]];then export NARYS_SHADOW_PAYLOAD_FREE=1; else unset NARYS_SHADOW_PAYLOAD_FREE; fi
}
engine "$here/prepare.cjs" "$old" > "$lab/provision.json"
(arm shadow; engine "$here/isolation.cjs" > "$lab/before.json")
for reader in primary shadow;do
  (
    arm "$reader"
    for ((i=0;i<count;i++)); do
      engine "$here/exercise.cjs" "$reader" "$i" > "$OUTPUT/measured-$i.jsonl" 2> "$OUTPUT/measured-$i.err"
    done
  )
done
engine "$here/compare.cjs" > "$lab/compare.json"
(
  arm shadow
  for ((i=0;i<count;i++)); do
    engine "$integration/windows.cjs" "$i" "$old/audit-$i.jsonl" > "$lab/windows-$i.jsonl"
  done
  engine "$here/recovery.cjs" > "$lab/recovery.jsonl" 2> "$lab/recovery.err"
  engine "$here/isolation.cjs" after > "$lab/separate.json"
  engine "$here/colocate.cjs" > "$lab/colocate.json"
  engine "$here/activation.cjs" > "$lab/activations.jsonl" 2> "$lab/activations.err"
)
db stop
db start
node "$integration/next-fixture.cjs" "$lab"
(cd "$lab/next" && RAYON_NUM_THREADS=2 nice -n 10 node node_modules/next/dist/bin/next build --webpack) >"$lab/next-build.log" 2>&1
(
  arm shadow
  for ((i=0;i<count;i++)); do
    engine --no-turbo-fast-api-calls "$here/inventory.cjs" "$i" > "$lab/inventory-$i.jsonl"
  done
)
for reader in shadow primary;do
  (
    arm "$reader"
    ln -s "$lab/next" "$OUTPUT/next"
    bash "$integration/browser.sh" "$reader"
  )
done
(arm shadow; engine "$here/isolation.cjs" after > "$lab/after.json")
node "$here/report.cjs"
node "$here/check.cjs" "$lab/results"
