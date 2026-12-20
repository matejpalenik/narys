#!/usr/bin/env bash
# Run only against fresh local roles. No ambient PostgreSQL settings.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
source_dir=$(cd "${1:?private worker and oracle run}" && pwd -P)
private="$PWD/experiments/sir-shadow/private"
[[ "$source_dir" == "$private/"* ]]
unset DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL PGHOST PGPORT PGPASSWORD PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS ARCHIVE PIN QP QH STUDY_TARGET
unset GIT_CONFIG_COUNT GIT_CONFIG_PARAMETERS GIT_DIR GIT_WORK_TREE GIT_ALTERNATE_OBJECT_DIRECTORIES NARYS_SHADOW_BATCH NARYS_SHADOW_NETWORK
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
export NARYS_SHADOW_CALLERS=1 NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
lab=$(mktemp -d "$private/delay.XXXXXXXX")
echo "Private run in $lab" >&2
support="$here/../independent"
ln -s "$source_dir/worker" "$lab/worker"
db(){ bash "$support/database.sh" "$lab" "$1"; }
db init
trap 'if [[ -f "$lab/pg/data/postmaster.pid" ]]; then db stop; fi' EXIT
db start
node "$support/database.cjs" "$lab"
count=$(node -p "require('$support/worker.cjs').pins.length")
for ((i=0;i<count;i++)); do
  cp "$source_dir/oracle-$i.jsonl" "$lab/oracle-$i.jsonl"
  nice -n 10 node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$support/ingest.cjs" "$lab" "$i" > "$lab/ingest-$i.log"
done
db stop
db start
nice -n 10 node "$here/run.cjs" "$lab" "$lab/traces" "${2:-batch}" > "$lab/sessions.jsonl"
