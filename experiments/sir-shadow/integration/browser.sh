#!/usr/bin/env bash
# Run the production Next build in an isolated loopback process per arm.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=${OUTPUT:?Missing private trial directory}
count=$(node -p "require('./experiments/sir-shadow/independent/worker.cjs').pins.length")
export PLAYWRIGHT_CLI_SESSION="trial-$$"
arms=(primary shadow)
if (( $# )); then
  [[ $# == 1 && ( $1 == primary || $1 == shadow ) ]] || exit 2
  arms=("$1")
fi
for arm in "${arms[@]}"; do
  client="$root/browser-$arm"
  mkdir "$client"
  NODE_ENV=production nice -n 10 node --expose-gc --max-old-space-size=7850 \
    --import ./apps/worker/node_modules/tsx/dist/loader.mjs \
    "$here/server.cjs" "$arm" "$count" >"$client/server.log" 2>"$client/server.err" &
  pid=$!
  trap 'touch "$client/web-stop"; wait "$pid" || true' EXIT
  while ! test -s "$client/web-port"; do
    kill -0 "$pid" || exit 1
    sleep 2
  done
  bash "$here/../independent/browser.sh" "$client" > "$client/flows.log"
  bash "$here/withheld.sh" "$client" "$count" > "$client/withheld.log"
  touch "$client/web-stop"
  wait "$pid"
  trap - EXIT
done
