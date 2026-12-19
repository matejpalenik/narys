#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
previous="$here/../assembly"
reference="$here/../graph-delta"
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
run=$(mktemp -d "$private/declarations.XXXXXXXX")
echo "Private run in $run" >&2
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
trial(){
  local key="$1" mode="$2"
  local script="$here/trial.cjs" input="$run/$PROFILE/split/archive"
  if [[ "$key" == matched || "$key" == repeated ]];then
    script="$reference/trial.cjs"
    input="$run/$PROFILE/archive"
  fi
  if [[ "$key" == second || "$key" == small ]];then
    OUTPUT="$run/$key" job "$script" "$input" "$mode" "$run/$PROFILE-wire.jsonl" >"$run/$key.jsonl"
  else
    OUTPUT="$run/$key" job "$script" "$input" "$mode" >"$run/$key.jsonl"
  fi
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
if [[ "$PROFILE" == history ]];then
  trial matched incremental
fi
mkdir "$OUTPUT/split"
OUTPUT="$OUTPUT/split" job "$here/stage.cjs" >"$run/$PROFILE-split.jsonl"
if [[ "$PROFILE" == history ]];then
  trial first incremental
  trial second incremental
  trial repeated incremental
  mkdir "$run/history-repeat" "$run/history-split-repeat"
  OUTPUT="$run/history-repeat" job "$previous/trial.cjs" >"$run/history-repeat.jsonl"
  OUTPUT="$run/history-split-repeat" job "$here/stage.cjs" >"$run/history-split-repeat.jsonl"
  LAYOUT=mixed OUTPUT="$run/compare-mixed" job "$here/isolate.cjs" "$run/history/archive" incremental >"$run/compare-mixed.jsonl"
  LAYOUT=split OUTPUT="$run/compare-split" job "$here/isolate.cjs" "$run/history/split/archive" incremental >"$run/compare-split.jsonl"
  NATIVE_CONTROL="$control" ARCHIVE="$control/private/persistent" job "$here/../admission/reference.cjs" >"$run/bindings.jsonl"
else
  trial small incremental
  export OUTPUT="$run/negative"
  mkdir "$OUTPUT"
  job --test --test-concurrency=1 --test-reporter=spec "$here/session.test.cjs" | tee "$run/checks.txt"
fi
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
node "$here/verify.cjs" "$run" "$PROFILE"
