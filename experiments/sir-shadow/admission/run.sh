#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
previous="$here/../assembly"
bash "$previous/run.sh" verify >/dev/null
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
case "${1:-verify}" in
  verify) node "$here/verify.cjs";exit 0;;
  generated|history) export PROFILE="$1";;
  *) echo 'Use verify, generated or history.' >&2;exit 2;;
esac
: "${NARYS_JENA_BIN:?Use the matching Jena installation}"
unset QP QH STUDY_TARGET DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL PGHOST PGPORT PGPASSWORD PGDATABASE ARCHIVE
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
run=$(mktemp -d "$private/admission.XXXXXXXX")
echo "Private run in $run" >&2
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
trial(){
  local key="$1" mode="$2"
  OUTPUT="$run/$key" job "$here/trial.cjs" "$run/$PROFILE/archive" "$mode" >"$run/$key.jsonl"
}
export OUTPUT="$run/$PROFILE"
mkdir "$OUTPUT"
if [[ "$PROFILE" == history ]];then
  : "${NATIVE_CONTROL:?Use the original signed store}" "${PIN:?Use the original acquisition}"
  control="$NATIVE_CONTROL"
  export S="$run" E="$run/inputs" JVM_ARGS=-Xmx8500m
  mkdir "$S/trust" "$E"
  cp "$control/private/trust/verify.pem" "$control/private/trust/release" "$S/trust/"
  cp "$control/controls/revisions" "$control/controls/scope.json" "$E/"
  for name in producer projection implementation;do
    shasum -c "$control/controls/$name.sha256" >/dev/null
  done
else
  export S="$OUTPUT" E="$here/../qualification/controls" JVM_ARGS=-Xmx2048m
  job - <<'NODE'
const fs=require('node:fs');
const {initialize}=require('./experiments/sir-shadow/qualification/reference/trust.cjs');
initialize().finally(()=>fs.unlinkSync(process.env.S+'/trust/issue.pem'));
NODE
fi
unset NATIVE_CONTROL
job "$previous/trial.cjs" >"$run/$PROFILE.jsonl"
if [[ "$PROFILE" == history ]];then
  trial first incremental
  trial cold cold
  trial second incremental
  NATIVE_CONTROL="$control" ARCHIVE="$control/private/persistent" job "$here/reference.cjs" >"$run/bindings.jsonl"
else
  trial small incremental
  trial base cold
  export OUTPUT="$run/negative"
  mkdir "$OUTPUT"
  job --test --test-reporter=spec "$here/admission.test.cjs" | tee "$run/checks.txt"
fi
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
node "$here/verify.cjs" "$run" "$PROFILE"
