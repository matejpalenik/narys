#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
unset STUDY_TARGET QP QH PGHOST PGPORT PGPASSWORD PGDATABASE DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL
if [[ "${1:-}" = verify ]]; then
  (cd "$here"; shasum -a 256 -c checksums.sha256 >/dev/null)
  node "$here/verify.cjs"
  exit
fi
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
export PROFILE=${1:-check}
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
: "${NARYS_JENA_BIN:?Use the pinned Jena bin directory}"
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
export OUTPUT
OUTPUT=$(mktemp -d "$private/reuse.XXXXXXXX")
echo "Private run in $OUTPUT" >&2
openssl rand 32 >"$OUTPUT/secret"
case "$PROFILE" in
  check)
    export S="$OUTPUT" E="$here/../qualification/controls" ARCHIVE="$OUTPUT/native" JVM_ARGS=-Xmx2048m
    pins=(0 1 2)
    hold=1
    audits=(0 1 2)
    job "$here/../replica/prepare.cjs"
    ;;
  history)
    : "${NATIVE_CONTROL:?Use the original signed store}" "${PIN:?Use the original acquisition}"
    export S="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls" JVM_ARGS=-Xmx8500m
    export ARCHIVE="$S/persistent"
    pins=(0 1 2 3)
    hold=3
    audits=(3)
    for name in producer projection implementation;do
      shasum -a 256 -c "$E/$name.sha256" >/dev/null
    done
    ;;
  *) echo 'Use check, history or verify.' >&2; exit 2;;
esac

for pin in "${pins[@]}"; do
  job "$here/control.cjs" "$pin" >>"$OUTPUT/$PROFILE-full.jsonl"
done
job "$here/withhold.cjs" "$hold"
export ARCHIVE="$OUTPUT/withheld"
for pin in "${pins[@]}"; do
  job "$here/trial.cjs" "$pin" | node "$here/metrics.cjs" >>"$OUTPUT/$PROFILE-trial.jsonl"
done
if [[ "$PROFILE" = history ]];then
  mkdir -p "$OUTPUT/read/trust" "$OUTPUT/input"
  cp "$S/trust/verify.pem" "$S/trust/release" "$OUTPUT/read/trust/"
  cp "$E/revisions" "$E/scope.json" "$OUTPUT/input/"
  export S="$OUTPUT/read" E="$OUTPUT/input"
  unset NATIVE_CONTROL
fi
for pin in "${pins[@]}"; do
  job "$here/probe.cjs" "$pin" | node "$here/metrics.cjs" >>"$OUTPUT/$PROFILE-probe.jsonl"
done
for pin in "${audits[@]}"; do
  job "$here/audit.cjs" "$pin" >>"$OUTPUT/$PROFILE-audit.jsonl"
done
if [[ "$PROFILE" = check ]];then
  job --test --test-reporter=spec "$here"/*.test.cjs | tee "$OUTPUT/check-tests.txt"
fi
node "$here/verify.cjs" "$OUTPUT" "$PROFILE"
