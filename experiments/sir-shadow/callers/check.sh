#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
node --import ./apps/worker/node_modules/tsx/dist/loader.mjs --test "$here"/*.test.cjs
