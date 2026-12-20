#!/usr/bin/env bash
# Ensure that opening a withheld job does not silently load a retained snapshot.
set -euo pipefail
umask 077
lab=$1
url="http://127.0.0.1:$(cat "$lab/web-port")"
cli=${PW:-"$PWD/.agents/skills/playwright/scripts/playwright_cli.sh"}
session=${PLAYWRIGHT_CLI_SESSION:-narys-visibility-$$}
mkdir -p "$lab/output/playwright"
node -e 'const p=require("./apps/narys/node_modules/@playwright/test").chromium.executablePath();console.log(JSON.stringify({browser:{browserName:"chromium",launchOptions:{executablePath:p,headless:true},contextOptions:{viewport:{width:1360,height:950}}}}))' > "$lab/output/playwright/browser.json"
cd "$lab/output/playwright"
browser(){ nice -n 10 "$cli" -s="$session" "$@" </dev/null; }
count=$2
browser open about:blank --config browser.json >/dev/null
trap 'browser close >/dev/null || true' EXIT
for ((id=0;id<count;id++)); do
 browser goto "$url/job$id" >/dev/null
 for tick in {1..15}; do
   browser snapshot > "$id-check"
   if grep -Fq 'Analysis did not produce a map' "$id-check";then break;fi
   sleep 1
 done
 grep -Fq 'Analysis did not produce a map' "$id-check"
 if grep -Fq 'region "Repository architecture"' "$id-check";then exit 1;fi
 echo "$id withheld"
 browser goto "$url/active$id" >/dev/null
 for tick in {1..15};do
   browser snapshot > "$id-active"
   if grep -Fq 'button "Inspect ' "$id-active"; then break;fi
   sleep 1
 done
 grep -Fq 'region "Repository architecture"' "$id-active"
 ref=$(grep -F 'button "Inspect ' "$id-active" | sed -n 's/.*\[ref=\([fe0-9]*\)\].*/\1/p' |head -1)
 [[ "$ref" =~ ^(f[0-9]+)?e[0-9]+$ ]]
 browser click "$ref" >/dev/null
 browser snapshot > "$id-system"
 grep -Fq 'heading "Source locations"' "$id-system"
 grep -Fq 'complementary "Selection"' "$id-system"
 grep -Fq 'package.json' "$id-system"
 echo "$id eligible inspected"
done
