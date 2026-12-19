#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
source_dir="$here/../qualification/reference"
case_dir="$here/../dependencies"
unset STUDY_TARGET QP QH PGHOST PGPORT PGPASSWORD PGDATABASE DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL
bash "$case_dir/run.sh" verify >/dev/null
if [[ "${1:-verify}" == verify ]];then
  (cd "$here"; shasum -c checksums.sha256 >/dev/null)
  node "$here/verify.cjs"
  exit
fi
: "${NARYS_JENA_BIN:?Use the pinned Jena bin directory}"
export PROFILE="$1" NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
run=$(mktemp -d "$private/assembly.XXXXXXXX")
echo "Private run in $run" >&2
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
trial(){
  local name="$1" driver="$2"
  mkdir "$run/$name"
  (
    export OUTPUT="$run/$name"
    unset ARCHIVE NATIVE_CONTROL
    job "$here/$driver.cjs"
  ) >"$run/$name.jsonl"
}
probe(){
  local name="$1" mode="$2" log="$3" last="$4"
  for ((i=0;i<=last;i++));do
    job "$here/audit.cjs" "$run/$name/archive" "$i" "$mode" >>"$run/$log.jsonl"
  done
}
export OUTPUT="$run"
case "$PROFILE" in
  generated)
    export S="$run/example" JVM_ARGS=-Xmx2048m E="$here/../qualification/controls"
    export ARCHIVE="$S/native"
    mkdir "$S"
    (
      export OUTPUT="$S"
      openssl rand 32 >"$OUTPUT/secret"
      job "$case_dir/prepare.cjs"
      job "$case_dir/compare.cjs" >"$run/controls.jsonl"
    )
    job --test --test-reporter=spec "$here/assembly.test.cjs" "$here/support.test.cjs" | tee "$run/checks.txt"
    trial small trial
    probe small export edits 9
    ;;
  history)
    : "${NATIVE_CONTROL:?Use the original signed store}" "${PIN:?Use the original acquisition}"
    export S="$run/reader" E="$run/input" ARCHIVE="$NATIVE_CONTROL/private/persistent"
    mkdir -p "$S/trust" "$E"
    cp "$NATIVE_CONTROL/private/trust/verify.pem" "$NATIVE_CONTROL/private/trust/release" "$S/trust/"
    cp "$NATIVE_CONTROL/controls/revisions" "$NATIVE_CONTROL/controls/scope.json" "$E/"
    for name in producer projection implementation;do
      shasum -c "$NATIVE_CONTROL/controls/$name.sha256" >/dev/null
    done
    for name in stream serial;do
      for i in 0 1 2 3;do
        job "$source_dir/publish.cjs" "$i" "$run/$name-$i" "$run/$name" 1024 4 >>"$run/$name.jsonl"
      done
    done
    trial one trial
    trial two trial
    probe two roots roots 3
    probe one export audit 3
    trial matched control
    probe matched roots matched-roots 3
    node "$here/inventory.cjs" "$run" >"$run/inventory.jsonl"
    ;;
  *) echo 'Use verify, generated or history.' >&2;exit 2;;
esac
node "$here/verify.cjs" "$run" "$PROFILE"
