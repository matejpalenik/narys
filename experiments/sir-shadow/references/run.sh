#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
unset STUDY_TARGET QP QH PGHOST PGPORT PGPASSWORD PGDATABASE DATABASE_URL DIRECT_DATABASE_URL NARYS_TEST_DATABASE_URL
export NARYS_SIR_ONTOLOGY_DIR="$PWD/packages/ontology"
if [[ "${1:-}" = verify ]]; then
 (cd "$here";shasum -a 256 -c checksums.sha256 >/dev/null)
 node "$here/verify.cjs" "$here/results"
 exit
fi
job(){
  node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"
}
private="$PWD/experiments/sir-shadow/private"
mkdir -p "$private"
export PROFILE=${2:-check}
case "${1:-}" in
  prepare|test)
    export OUTPUT
    OUTPUT=$(mktemp -d "$private/references.XXXXXXXX")
    echo "Private run in $OUTPUT" >&2
    printf '%s\n' "$PROFILE" >"$OUTPUT/profile"
    if [[ "$1" = test ]];then
      job --test "$here"/*.test.cjs
      job "$here/scale.cjs"
      exit
    fi
    mkdir "$OUTPUT"/{sources,v2}
    openssl rand 32 >"$OUTPUT/secret"
    ;;
  replay|audit)
    : "${OUTPUT:?Use the private run path printed by prepare}"
    [[ "$OUTPUT" == "$private"/references.???????? && ! -L "$OUTPUT" && "$(cat "$OUTPUT/profile")" = "$PROFILE" && -f "$OUTPUT/ready" ]] || exit 2
    ;;
  *) echo 'Use prepare, replay, audit, test or verify.' >&2;exit 2;;
esac
case "$PROFILE" in
  check)
    export S="$OUTPUT" E="$here/../qualification/controls" ARCHIVE="$OUTPUT/native" JVM_ARGS=-Xmx2048m
    pins=(0 1 2)
    if [[ "$1" = prepare ]];then job "$here/../replica/prepare.cjs";fi
    ;;
  history)
    : "${NATIVE_CONTROL:?Use the original signed store}"
    export S="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls" JVM_ARGS=-Xmx8500m
    export ARCHIVE="$S/persistent"
    pins=(0 1 2 3)
    if [[ "$1" = prepare ]];then
      : "${PIN:?Use the original acquisition}"
      for name in producer projection implementation;do shasum -a 256 -c "$E/$name.sha256" >/dev/null;done
    fi
    ;;
  *) exit 2;;
esac
if [[ "$1" = prepare ]];then
  : "${NARYS_JENA_BIN:?Use the pinned Jena bin directory}"
  for pin in "${pins[@]}";do
    job "$here/prepare.cjs" "$pin" | tee -a "$OUTPUT/writes.jsonl"
    job "$here/bookmark.cjs" "$pin" >> "$OUTPUT/visits.jsonl"
  done
  touch "$OUTPUT/ready"
else
  unset PIN
  if [[ "$1" = audit ]];then
    for pin in "${pins[@]}";do job "$here/audit.cjs" "$pin";done
  else
    job "$here/replay.cjs" "${pins[@]}"
  fi
fi
