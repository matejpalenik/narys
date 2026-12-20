#!/usr/bin/env bash
# Default verification needs the committed receipts and workspace dependencies only.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
integration="$here/../integration"
independent="$here/../independent"
native="$here/../native-worker"
reads="$here/../payload-free"
unset DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL PGHOST PGPORT PGPASSWORD PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
unset NARYS_SHADOW_NETWORK NARYS_SHADOW_PAYLOAD_FREE NARYS_SHADOW_INDEPENDENT_WRITER REHEARSAL_RESULTS ARCHIVE PIN QP QH STUDY_TARGET
unset GIT_CONFIG_COUNT GIT_CONFIG_PARAMETERS GIT_DIR GIT_WORK_TREE GIT_ALTERNATE_OBJECT_DIRECTORIES
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
export CI=1 TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
engine(){ nice -n 10 node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"; }
mode="$here"
initial=initial
original=skip
unset BASE_REPORT
case "${1:-verify}" in
  verify)
    (cd "$here" && shasum -c checksums.sha256 >/dev/null)
    bash "$reads/run.sh" verify >/dev/null
    node "$here/check.cjs"
    node --test "$here/check.test.cjs"
    exit 0 ;;
  run) ;;
  run-source) mode="$here/../source-worker"; initial=empty; original=source ;;
  *) echo 'Use verify or run.' >&2; exit 2 ;;
esac
: "${PGBIN:?provide the same PostgreSQL binaries and extensions as the native trial}"
: "${NARYS_JENA_BIN:?provide the same Jena distribution as the native trial}"
export NARYS_SHADOW_NATIVE_WORKER=1 NARYS_SHADOW_BATCH=evidence NARYS_SHADOW_CALLERS=1
private=$(cd experiments/sir-shadow/private && pwd -P)
old=$(cd "${2:?provide a cleanly stopped native worker trial}" && pwd -P)
[[ "$old" == "$private/"* ]]
test -f "$old/results/native.json"
test ! -e "$old/pg/data/postmaster.pid"
"$PGBIN/pg_controldata" "$old/pg/data" | grep -Eq 'cluster state: +shut down$'
test -z "$(find "$old/pg/data" -type l -print -quit)"
node "$native/check.cjs" "$old/results" >/dev/null
lab=$(mktemp -d "$private/standalone.XXXXXXXX")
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
  if [[ $1 == shadow ]];then export NARYS_SHADOW_PAYLOAD_FREE=1 NARYS_SHADOW_INDEPENDENT_WRITER=1
  else unset NARYS_SHADOW_PAYLOAD_FREE NARYS_SHADOW_INDEPENDENT_WRITER; fi
}
engine "$mode/prepare.cjs" "$old" > "$lab/provision.json"
(
  arm shadow
  if [[ "$mode" != "$here" ]];then engine "$mode/trust.cjs";fi
  engine "$here/isolation.cjs" "$initial" > "$lab/initial.json"
  export S="$OUTPUT/worker" PROFILE=history
  for ((i=0;i<count;i++)); do
    export E="$S/$i" STUDY_TARGET="$S/$i/target.json"
    engine --no-turbo-fast-api-calls "$mode/publish.cjs" "$i" history > "$OUTPUT/job-$i.jsonl" 2> "$OUTPUT/job-$i.err"
    if (( i == 0 ));then engine "$here/isolation.cjs" during > "$lab/during.json";fi
    engine --no-turbo-fast-api-calls "$mode/publish.cjs" "$i" positive > "$OUTPUT/active-$i.jsonl" 2> "$OUTPUT/active-$i.err"
  done
)
if [[ "$mode" != "$here" ]];then
  for ((i=0;i<count;i++)); do
    cp "$lab/primary/control-$i.jsonl" "$lab/primary/oracle-$i.jsonl" "$lab/shadow/"
  done
fi
audit(){
  export S="$OUTPUT/worker"
  if [[ "$mode" != "$here" ]];then export BASE_REPORT="$lab/${1}bases.jsonl";fi
  engine "$mode/audit.cjs" > "$lab/${1}audit.jsonl"
}
for reader in primary shadow;do
  (
    arm "$reader"
    for ((i=0;i<count;i++)); do
      engine "$reads/exercise.cjs" "$reader" "$i" > "$OUTPUT/measured-$i.jsonl" 2> "$OUTPUT/measured-$i.err"
    done
  )
done
engine "$reads/compare.cjs" > "$lab/compare.json"
(
  arm shadow
  for ((i=0;i<count;i++)); do
    engine "$integration/windows.cjs" "$i" "$old/audit-$i.jsonl" > "$lab/windows-$i.jsonl"
  done
  if [[ "$mode" != "$here" ]];then engine "$mode/faults.cjs" > "$lab/faults.jsonl";fi
  audit pre
  engine "$here/isolation.cjs" published "$original" > "$lab/published.json"
)
db stop
db start
node "$integration/next-fixture.cjs" "$lab"
(cd "$lab/next" && RAYON_NUM_THREADS=2 nice -n 10 node node_modules/next/dist/bin/next build --webpack) >"$lab/next-build.log" 2>&1
(
  arm shadow
  audit ""
  for ((i=0;i<count;i++)); do
    engine --no-turbo-fast-api-calls "$reads/inventory.cjs" "$i" > "$lab/inventory-$i.jsonl"
  done
)
for reader in shadow primary;do
  (
    arm "$reader"
    ln -s "$lab/next" "$OUTPUT/next"
    bash "$integration/browser.sh" "$reader"
  )
done
(
  arm shadow
  engine "$here/recovery.cjs" > "$lab/recovery.jsonl" 2> "$lab/recovery.err"
  engine "$here/isolation.cjs" after "$original" > "$lab/after.json"
  engine "$here/storage.cjs" > "$lab/storage.json"
)
node "$mode/report.cjs"
node "$mode/check.cjs" "$lab/results"
REHEARSAL_RESULTS="$lab/results" node --test "$mode/check.test.cjs"
