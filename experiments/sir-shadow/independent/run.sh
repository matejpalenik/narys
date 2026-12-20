#!/usr/bin/env bash
# Read-only verification by default. A fresh run fetches only the pinned
# public histories and uses its own private, loopback-only PGDATA.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
unset NARYS_SHADOW_CALLERS NARYS_SHADOW_BATCH NARYS_SHADOW_NETWORK
if [[ "${3:-}" == --callers ]]; then export NARYS_SHADOW_CALLERS=1; fi
if [[ "${3:-}" == --batch ]]; then export NARYS_SHADOW_BATCH=1 NARYS_SHADOW_CALLERS=1; fi
if [[ "${3:-}" == --evidence-batch ]];then export NARYS_SHADOW_BATCH=evidence NARYS_SHADOW_CALLERS=1;fi
unset DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL PGHOST PGPORT PGPASSWORD PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS ARCHIVE PIN QP QH STUDY_TARGET
unset GIT_CONFIG_COUNT GIT_CONFIG_PARAMETERS GIT_DIR GIT_WORK_TREE GIT_ALTERNATE_OBJECT_DIRECTORIES
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
export CI=1 TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
verify(){
  (cd "$here" && shasum -c checksums.sha256 >/dev/null)
  bash "$here/../cross-repository/run.sh" verify >/dev/null
  bash "$here/../references/run.sh" verify >/dev/null
  node --test "$here"/*.test.cjs
  if [[ -n "${NARYS_SHADOW_BATCH:-}" ]];then node --import ./apps/worker/node_modules/tsx/dist/loader.mjs --test "$here/../network"/*.test.cjs;fi
  if [[ -n "${NARYS_SHADOW_CALLERS:-}" ]];then bash "$here/../callers/check.sh";fi
}
case "${1:-verify}" in
  verify) verify; exit 0 ;;
  run|replay) verify ;;
  *) echo 'Use verify, run or replay.' >&2; exit 2 ;;
esac
: "${PGBIN:?provide the directory containing initdb and pg_ctl}"
if [[ "$1" == run ]]; then : "${NARYS_JENA_BIN:?provide the pinned Jena bin directory}"; fi
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
lab=$(mktemp -d "$private/independent.XXXXXXXX")
echo "Private run in $lab" >&2
job(){ nice -n 10 node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"; }
if [[ "$1" == run ]];then
  repos="$lab/repos"
  if [[ -n "${2:-}" ]];then
    repos=$(cd "$2/repos" && pwd -P)
    [[ "$repos" == "$private/"* ]]
  else
    node "$here/../cross-repository/fetch.cjs" "$repos"
  fi
  node "$here/worker.cjs" "$repos" "$lab/worker" >"$lab/worker.log"
else
  previous=$(cd "${2:?prior private run}" && pwd -P)
  [[ "$previous" == "$private/"* ]]
  ln -s "$previous/worker" "$lab/worker"
fi
bash "$here/database.sh" "$lab" init
db(){ bash "$here/database.sh" "$lab" "$1"; }
webpid=''
cleanup(){
  if [[ -n "$webpid" ]];then
    touch "$lab/web-stop"
    wait "$webpid" || true
  fi
  if [[ -f "$lab/pg/data/postmaster.pid" ]];then db stop; fi
}
trap cleanup EXIT
db start
node "$here/database.cjs" "$lab"
count=$(node -p "require('$here/worker.cjs').pins.length")
for ((i=0;i<count;i++)); do
  job "$here/ingest.cjs" "$lab" "$i" > "$lab/ingest-$i.log"
done
db stop
db start
for ((i=0;i<count;i++)); do
  if [[ "$1" == replay ]];then
    cp "$previous/oracle-$i.jsonl" "$lab/oracle-$i.jsonl"
    continue
  fi
  E="$lab/worker/$i" S="$lab/worker" STUDY_TARGET="$lab/worker/$i/target.json" PROFILE=history job "$here/oracle.cjs" "$i" > "$lab/oracle-$i.jsonl"
done
strict=0
for round in session1 session2;do
  for ((i=0;i<count;i++)); do
    nice -n 10 node "$here/compare.cjs" "$lab" "$i" "$round" > "$lab/$round-$i.diff" || strict=1
    test -s "$lab/$round-$i.diff"
  done
done
job "$here/endpoints.cjs" "$lab" >"$lab/endpoints.jsonl" 2>"$lab/endpoints.err"
job "$here/rebuild.cjs" "$lab" >"$lab/rebuild.jsonl"
job "$here/recovery.cjs" "$lab" >"$lab/recovered.log" 2>"$lab/recovered.err"
RAYON_NUM_THREADS=2 node "$here/frontend.cjs" "$lab"
job "$here/web.cjs" "$lab" >"$lab/web.log" 2>"$lab/web.err" &
webpid=$!
for ((i=0;i<60;i++));do
  if [[ -s "$lab/web-port" ]];then break;fi
  sleep 1
done
test -s "$lab/web-port"
PLAYWRIGHT_CLI_SESSION="compact-$$" bash "$here/browser.sh" "$lab" >"$lab/browser2.log"
touch "$lab/web-stop"
wait "$webpid"
webpid=''
node "$here/audit.cjs" "$lab" >"$lab/audit.json"
node "$here/report.cjs" "$lab" "$lab/results"
node "$here/frames.cjs" "$lab" >"$lab/results/frames.jsonl"
# Keep this optional protocol out of the v1 publication and response gates.
job "$here/stable.cjs" "$lab" >"$lab/results/windows.jsonl"
if [[ -n "${NARYS_SHADOW_CALLERS:-}" ]];then
  nice -n 10 node "$here/../callers/qualify.cjs" "$lab"
fi
if ((strict));then echo 'At least one request was unserved. See the separate refusal and mismatch counts.' >&2; fi
exit "$strict"
