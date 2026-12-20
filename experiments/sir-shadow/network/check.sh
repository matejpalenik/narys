#!/usr/bin/env bash
# Offline verification of the private protocols and published measurements.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
(cd "$here" && shasum -c checksums.sha256 >/dev/null)
bash "$here/../independent/run.sh" verify "" --evidence-batch
node "$here/verify.cjs"
