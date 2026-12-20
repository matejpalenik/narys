#!/usr/bin/env bash
# The workspace has a live application API, no browser mocks.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
lab=$1
url="http://127.0.0.1:$(cat "$lab/web-port")"
cli=${PW:-"$PWD/.agents/skills/playwright/scripts/playwright_cli.sh"}
session=${PLAYWRIGHT_CLI_SESSION:-narys-compact-q}
mkdir -p "$lab/output/playwright"
node -e 'const p=require("./apps/narys/node_modules/@playwright/test").chromium.executablePath();console.log(JSON.stringify({browser:{browserName:"chromium",launchOptions:{executablePath:p,headless:true},contextOptions:{viewport:{width:1360,height:950}}}}))' > "$lab/output/playwright/browser.json"
cd "$lab/output/playwright"
browser(){ nice -n 10 "$cli" -s="$session" "$@" </dev/null; }
if [[ ${2:-new} == new ]];then
 browser open about:blank --config browser.json >/dev/null
fi
trap 'browser close >/dev/null || true' EXIT
snapshot(){
 local file=$1 target=$2
 for attempt in 1 2 3 4 5; do
   browser snapshot > "$file"
   if grep -Fq "$target" "$file"; then return 0;fi
   sleep 1
 done
 echo "Missing visible state $target" >&2
 return 1
}
click_current(){
 local file=$1 target=$2 ref
 ref=$(grep -F "$target" "$file" | sed -n 's/.*\[ref=\([fe0-9]*\)\].*/\1/p'|head -1)
 [[ "$ref" =~ ^(f[0-9]+)?e[0-9]+$ ]]
 browser click "$ref" >/dev/null
}
id=0
while read -r repo commit; do
 [[ -n "$repo" ]] || continue
 browser goto "$url/w$id" >/dev/null
 snapshot "$id-open" 'region "Repository architecture"'
 grep -Fq "$repo" "$id-open"
 grep -Fq "$commit" "$id-open"
 click_current "$id-open" 'button "Next page"'
 snapshot "$id-paged" 'Page 2'
 click_current "$id-paged" 'button "Inspect '
 snapshot "$id-inspect" 'heading "Source locations"'
 grep -Fq 'complementary "Selection"' "$id-inspect"
 click_current "$id-inspect" 'button "View module references"'
 snapshot "$id-references" 'heading "Module references"'
 click_current "$id-references" 'button "Back"'
 snapshot "$id-back" 'Page 2'
 grep -Fq "$commit" "$id-back"
 echo "$id $commit opened paged selected references returned"
 id=$((id+1))
done < "$here/../cross-repository/targets.txt"
