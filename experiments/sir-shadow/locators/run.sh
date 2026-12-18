#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
if [[ "${1:-}" = verify ]]; then
  (cd "$here" && shasum -a 256 -c checksums.sha256 >/dev/null)
  node "$here/verify.cjs" "$here/results"
  exit
fi
unset STUDY_TARGET QP QH PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD PGOPTIONS PGSSLMODE PGSERVICE
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
mkdir -p "$here/../private"
work=$(mktemp -d "$here/../private/locations.XXXXXX")
echo "Private output in $work" >&2
export DESTINATION="$work" S="$work" E="$here/../qualification/controls"
job() {
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
if [[ "${1:-}" = test ]]; then
  job --test "$here"/*.test.cjs
  exit
fi
: "${PGBIN:?Point PGBIN to the PostgreSQL bin directory}" "${NARYS_JENA_BIN:?Use the configured Jena bin directory}"
case "${1:-check}" in
  check)
    export JVM_ARGS=-Xmx2048m
    job "$here/../replica/prepare.cjs"
    pins=(0 1 2)
    ;;
  history)
    : "${NATIVE_CONTROL:?Use the authorized private study}" "${PIN:?Use the original authorized acquisition}"
    export S="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls" JVM_ARGS=-Xmx8500m
    for name in producer projection implementation;do shasum -a 256 -c "$E/$name.sha256" >/dev/null;done
    pins=(3 2 1 0)
    ;;
  *) echo 'Use test, check, history or verify' >&2; exit 2 ;;
esac
job - <<'NODE'
const root='./experiments/sir-shadow/qualification/reference/';
const trust=require(root+'trust.cjs');
const {trusted}=require(root+'binding.cjs');
trust.implementation().then(release=>require('node:assert/strict').equal(release,trusted().implementation));
NODE
export TRIAL_SOCKET
TRIAL_SOCKET=$(mktemp -d /private/tmp/narys-addresses.XXXXXXXX)
cleanup(){
  if [[ -f "$work/data/postmaster.pid" ]];then
    "$PGBIN/pg_ctl" -D "$work/data" -m fast -w stop >> "$work/lifecycle.log"
  fi
  rmdir "$TRIAL_SOCKET"
}
trap cleanup EXIT
"$PGBIN/initdb" -D "$work/data" --no-locale -E UTF8 -U narys_trial --auth-host=reject --auth-local=trust >"$work/init.log"
"$PGBIN/pg_ctl" -D "$work/data" -w -l "$work/pg.log" -o "-h '' -k $TRIAL_SOCKET -p 5432 -c unix_socket_permissions=0700" start >"$work/lifecycle.log"
for i in "${pins[@]}"; do
  job "$here/run.cjs" "${1:-check}" "$i" | tee -a "$work/run.jsonl"
done
