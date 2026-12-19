#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
if [[ "${1:-}" = verify ]];then
  (cd "$here" && shasum -c checksums.sha256 >/dev/null)
  node "$here/verify.cjs" "$here/results"
  exit
fi
: "${PGBIN:?Use the PostgreSQL 19 bin directory}" "${NARYS_JENA_BIN:?Use the pinned Jena bin directory}"
unset PGUSER PGHOST PGPORT PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS PGSSLMODE PGHOSTADDR PGAPPNAME NARYS_TEST_DATABASE_URL DATABASE_URL DIRECT_DATABASE_URL STUDY_TARGET QP QH
export CI=1 TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
export PROFILE=${2:-check}
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
case "$1" in
  build|properties)
    export OUTPUT
    OUTPUT=$(mktemp -d "$private/published.XXXXXXXX")
    echo "Private run in $OUTPUT" >&2
    printf '%s\n' "$PROFILE" >"$OUTPUT/profile"
    ;;
  read)
    : "${OUTPUT:?Use the private run path printed by build}"
    [[ "$OUTPUT" == "$private"/published.???????? && ! -L "$OUTPUT" && "$(cat "$OUTPUT/profile")" = "$PROFILE" && -f "$OUTPUT/ready" ]] || exit 2
    ;;
  *) echo 'Use build, read, properties or verify' >&2;exit 2;;
esac
case "$PROFILE" in
 check)
   export JVM_ARGS=-Xmx2048m S="$OUTPUT" E="$here/../qualification/controls"
   pins=(0 1 2)
   if [[ "$1" = build ]];then job "$here/../replica/prepare.cjs";fi
   ;;
 history)
   : "${NATIVE_CONTROL:?Use the signed controls}" "${PIN:?Use the authorized acquisition}"
   export S="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls" JVM_ARGS=-Xmx8500m
   for name in producer projection implementation;do shasum -a 256 -c "$E/$name.sha256" >/dev/null;done
   pins=(0 1 2 3)
   ;;
 *) exit 2;;
esac
export PGPORT
if [[ "$1" != read ]];then
  PGPORT=$(node -e 'const s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  echo "$PGPORT" >"$OUTPUT/port"
  passwd=$(openssl rand -hex 24)
  echo "$passwd" >"$OUTPUT/pass"
  "$PGBIN/initdb" -A scram-sha-256 -U narys_trial --pwfile="$OUTPUT/pass" -D "$OUTPUT/data" --no-locale -E UTF8 > "$OUTPUT/init.log"
  unlink "$OUTPUT/pass"
else
  PGPORT=$(cat "$OUTPUT/port")
fi
[[ "$PGPORT" =~ ^[0-9]{1,5}$ ]]
cleanup(){
 if [[ -f "$OUTPUT/data/postmaster.pid" ]];then
   "$PGBIN/pg_ctl" -D "$OUTPUT/data" -w -m fast stop >> "$OUTPUT/lifecycle.log"
 fi
}
trap cleanup EXIT
"$PGBIN/pg_ctl" -D "$OUTPUT/data" -w -l "$OUTPUT/pg.log" -o "-h 127.0.0.1 -p $PGPORT -k '' -c fsync=on -c full_page_writes=on -c synchronous_commit=on -c shared_buffers=512MB" start >>"$OUTPUT/lifecycle.log"
if [[ "$1" != read ]];then
  PGPASSWORD="$passwd" "$PGBIN/createdb" -h 127.0.0.1 -U narys_trial narys_test
  export NARYS_TEST_DATABASE_URL="postgresql://narys_trial:$passwd@127.0.0.1:$PGPORT/narys_test"
  unset passwd
  if [[ "$1" = properties ]];then
     bash "$here/properties.sh"
     exit
  fi
  job "$here/setup.cjs" | tee "$OUTPUT/version.json"
  unset NARYS_TEST_DATABASE_URL
  for i in "${pins[@]}";do
    job "$here/writer.cjs" "$i" |tee -a "$OUTPUT/writes.jsonl"
  done
  unlink "$OUTPUT/writer"
  touch "$OUTPUT/ready"
else
  export REPLAY
  REPLAY=$(mktemp -d "$OUTPUT/replay.XXXXXXXX")
  for i in "${pins[@]}";do
    job "$here/read.cjs" "$i" |tee -a "$REPLAY/reads.jsonl"
  done
fi
