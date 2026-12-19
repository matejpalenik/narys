#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
previous="$here/../assembly"
reference="$here/../declaration-validation"
bash "$reference/run.sh" verify >/dev/null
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
run=$(mktemp -d "$private/replay-cost.XXXXXXXX")
echo "Private run in $run" >&2
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
trial(){
  local key="$1"
  local script="$here/trial.cjs"
  local VERIFIER=candidate
  if [[ "$key" == control1 || "$key" == control2 ]];then VERIFIER=control;fi
  export VERIFIER
  shasum -c "$run/archive.sha256" >/dev/null
  if [[ "$key" == second || "$key" == small ]];then
    OUTPUT="$run/$key" job "$script" "$run/$PROFILE/archive" incremental "$run/$PROFILE-wire.jsonl" >"$run/$key.jsonl"
  else
    OUTPUT="$run/$key" job "$script" "$run/$PROFILE/archive" incremental >"$run/$key.jsonl"
  fi
  shasum -c "$run/archive.sha256" >/dev/null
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
if [[ "$PROFILE" == generated ]];then unset PIN;fi
job "$previous/trial.cjs" >"$run/$PROFILE.jsonl"
shasum -a 256 "$OUTPUT/archive/blocks.sqlite" >"$run/archive.sha256"
if [[ "$PROFILE" == history ]];then
  NATIVE_CONTROL="$control" ARCHIVE="$control/private/persistent" job "$here/../admission/reference.cjs" >"$run/bindings.jsonl"
  trial first
  trial control1
  trial control2
  trial second
  for key in old1 new1 new2 old2;do
    arm=candidate
    if [[ "$key" == old* ]];then arm=control;fi
    shasum -c "$run/archive.sha256" >/dev/null
    OUTPUT="$run/$key" VERIFIER="$arm" job "$here/diagnostic.cjs" "$run/history/archive" >"$run/$key.jsonl"
    shasum -c "$run/archive.sha256" >/dev/null
  done
else
  trial small
  job "$here/pressure.cjs" >"$run/pressure.jsonl"
  cmp "$run/pressure.jsonl" "$here/results/pressure.jsonl"
  job "$here/overflow.cjs" >"$run/overflow.jsonl"
  cmp "$run/overflow.jsonl" "$here/results/overflow.jsonl"
  export OUTPUT="$run/negative"
  mkdir "$OUTPUT"
  job --test --test-concurrency=1 --test-reporter=spec "$here/session.test.cjs" | tee "$run/checks.txt"
fi
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
node "$here/verify.cjs" "$run" "$PROFILE"
