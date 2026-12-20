#!/usr/bin/env bash
# No network or database on the default verification path.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
independent="$here/../independent"
native="$here/../native-worker"
unset NARYS_SHADOW_NATIVE_WORKER
publisher="$here/jobs.cjs"
audit="$here/bind.cjs"
restart="$here/reopen.cjs"
unset DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL PGHOST PGPORT PGPASSWORD PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS ARCHIVE PIN QP QH STUDY_TARGET
unset GIT_CONFIG_COUNT GIT_CONFIG_PARAMETERS GIT_DIR GIT_WORK_TREE GIT_ALTERNATE_OBJECT_DIRECTORIES NARYS_SHADOW_NETWORK
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
export CI=1 TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
export NARYS_SHADOW_BATCH=evidence NARYS_SHADOW_CALLERS=1
engine(){ nice -n 10 node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"; }
case "${1:-verify}" in
  verify)
    (cd "$here" && shasum -c checksums.sha256 >/dev/null)
    bash "$independent/run.sh" verify private --evidence-batch
    engine --test "$here"/*.test.cjs
    engine "$here/check.cjs" "$here/results"
    exit 0 ;;
  run) ;;
  native)
    export NARYS_SHADOW_NATIVE_WORKER=1
    publisher="$native/publish.cjs"
    audit="$native/audit.cjs"
    restart="$native/reopen.cjs"
    ;;
  *) echo 'Use verify, run or native.' >&2; exit 2 ;;
esac
: "${PGBIN:?provide initdb and pg_ctl with pgvector available}"
: "${NARYS_JENA_BIN:?provide the pinned Jena bin directory}"
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
lab=$(mktemp -d "$private/comparison.XXXXXXXX")
export OUTPUT="$lab"
echo "Private run in $lab" >&2
repos=$(cd "${2:?pass a qualification directory containing the public mirrors}/repos" && pwd -P)
[[ "$repos" == "$private/"* ]]
prior=''
if [[ -n "${3:-}" ]];then
  prior=$(cd "$3" && pwd -P)
  [[ "$prior" == "$private/"* ]]
fi
nice -n 10 node "$independent/worker.cjs" "$repos" "$lab/worker" > "$lab/worker.log"
db(){ bash "$independent/database.sh" "$lab" "$1"; }
db init
trap 'if [[ -f "$lab/pg/data/postmaster.pid" ]]; then db stop; fi' EXIT
db start
export PGPORT
PGPORT=$(cat "$lab/pg/port")
node "$independent/database.cjs" "$lab"
engine "$here/setup.cjs"
if [[ -n "${NARYS_SHADOW_NATIVE_WORKER:-}" ]];then
  engine "$native/database.cjs"
else
  engine "$here/bind.cjs" init
fi
count=$(node -p "require('$independent/worker.cjs').pins.length")
for ((i=0;i<count;i++)); do
  engine "$independent/ingest.cjs" "$lab" "$i" > "$lab/ingest-$i.log"
  export E="$lab/worker/$i" S="$lab/worker" STUDY_TARGET="$lab/worker/$i/target.json" PROFILE=history
  if [[ -n "$prior" ]];then
    cp "$prior/oracle-$i.jsonl" "$lab/oracle-$i.jsonl"
  else
    engine "$independent/oracle.cjs" "$i" > "$lab/oracle-$i.jsonl"
  fi
  if [[ -n "${NARYS_SHADOW_NATIVE_WORKER:-}" ]];then
    # Node 26 can abort in Buffer.copy while reading many compact excerpts.
    engine --no-turbo-fast-api-calls "$native/base.cjs" "$i" > "$lab/base-$i.jsonl"
  fi
  engine "$here/control.cjs" "$i" > "$lab/control-$i.jsonl"
  engine "$publisher" "$i" > "$lab/job-$i.jsonl"
  engine "$audit" "$i" > "$lab/audit-$i.jsonl"
  engine "$here/paired.cjs" "$i" > "$lab/paired-$i.jsonl" 2> "$lab/paired-$i.err"
  engine "$here/windows.cjs" "$i" > "$lab/windows-$i.jsonl"
  engine "$publisher" "$i" positive > "$lab/active-$i.jsonl"
  if [[ -n "${NARYS_SHADOW_NATIVE_WORKER:-}" ]];then
    engine "$audit" "$i" positive > "$lab/bound-$i.jsonl"
  else
    engine "$here/positive.cjs" "$i" > "$lab/bound-$i.jsonl"
  fi
  engine "$here/paired.cjs" "$i" 0 1 positive > "$lab/live-$i.jsonl" 2> "$lab/live-$i.err"
  engine "$here/limits.cjs" "$i" > "$lab/limits-$i.jsonl"
done
unset E S STUDY_TARGET PROFILE
db stop
db start
node "$independent/audit.cjs" "$lab" > "$lab/audit.json"
engine "$restart" > "$lab/reopen.json"
node "$here/next-fixture.cjs" "$lab"
(cd "$lab/next" && RAYON_NUM_THREADS=2 nice -n 10 node node_modules/next/dist/bin/next build --webpack) >"$lab/next-build.log" 2>&1
bash "$here/browser.sh"
engine "$here/report.cjs" "$lab" "$lab/results"
engine "$here/check.cjs" "$lab/results"
if [[ -n "${NARYS_SHADOW_NATIVE_WORKER:-}" ]];then
  engine "$native/report.cjs" "$lab" "$lab/results"
  engine "$native/check.cjs" "$lab/results"
fi
