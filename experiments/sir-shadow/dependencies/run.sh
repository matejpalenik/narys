#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
reuse="$here/../reuse"
unset STUDY_TARGET QP QH PGHOST PGPORT PGPASSWORD PGDATABASE DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL
(cd "$reuse";shasum -a 256 -c checksums.sha256 >/dev/null)
if [[ "${1:-verify}" == verify ]];then
  (cd "$here";shasum -a 256 -c checksums.sha256 >/dev/null)
  node "$here/verify.cjs"
  exit
fi
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
: "${NARYS_JENA_BIN:?Use the pinned Jena bin directory}"
export PROFILE="$1" NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
run=$(mktemp -d "$private/dependencies.XXXXXXXX")
echo "Private run in $run" >&2
session(){
  export OUTPUT="$run/$1"
  mkdir "$OUTPUT"
  openssl rand 32 >"$OUTPUT/secret"
}
trial(){
  job "$here/../reuse/withhold.cjs" "$2"
  ARCHIVE="$OUTPUT/withheld" job "$here/history.cjs" | node "$reuse/metrics.cjs" >"$run/$1.jsonl"
}
case "$PROFILE" in
  history)
    : "${NATIVE_CONTROL:?Use the original signed store}" "${PIN:?Use the original acquisition}"
    export S="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls" JVM_ARGS=-Xmx8500m
    export ARCHIVE="$S/persistent"
    for name in producer projection implementation;do
      shasum -a 256 -c "$E/$name.sha256" >/dev/null
    done
    session first
    trial first 3
    session second
    trial second 3
    export OUTPUT="$run/first"
    mkdir -p "$OUTPUT/read/trust" "$OUTPUT/input"
    cp "$S/trust/verify.pem" "$S/trust/release" "$OUTPUT/read/trust/"
    cp "$E/revisions" "$E/scope.json" "$OUTPUT/input/"
    export S="$OUTPUT/read" E="$OUTPUT/input" ARCHIVE="$OUTPUT/withheld"
    unset NATIVE_CONTROL
    for i in 0 1 2 3;do job "$here/replay.cjs" "$i" >>"$run/audit.jsonl";done
    ;;
  check|generated)
    session examples
    export S="$OUTPUT" E="$here/../qualification/controls" ARCHIVE="$OUTPUT/native" JVM_ARGS=-Xmx2048m
    if [[ "$PROFILE" == check ]];then
      job "$here/../replica/prepare.cjs"
      trial small 1
      export ARCHIVE="$OUTPUT/withheld"
      for i in 0 1 2;do job "$here/replay.cjs" "$i" >>"$run/small-audit.jsonl";done
      job --test --test-reporter=spec "$here/session.test.cjs" | tee "$run/session-tests.txt"
    else
      job "$here/prepare.cjs"
      job "$here/compare.cjs" >"$run/generated.jsonl"
    fi
    ;;
  *) echo 'Use check, generated, history or verify.' >&2;exit 2;;
esac
node "$here/verify.cjs" "$run" "$PROFILE"
