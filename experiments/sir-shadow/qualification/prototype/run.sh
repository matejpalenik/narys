#!/bin/bash
set -euo pipefail
umask 077
src=$(cd "$(dirname "$0")/.." && pwd)
if [ "$1" = verify ];then
  cd "$src"
  shasum -a 256 -c checksums.sha256 >/dev/null
  node prototype/verify.cjs | cmp - evidence/verified.json
  node prototype/capacity.cjs | cmp - evidence/capacity.json
  echo 'Evidence checks passed, including expected failures.'
  exit
fi
test -e apps/worker/node_modules/tsx/dist/loader.mjs
mkdir -p "$src/private"
LAB=$(mktemp -d "$src/private/repeat.XXXXXX")
export LAB
mkdir -p "$LAB/private" "$LAB/evidence"
cp -R "$src/reference" "$src/prototype" "$LAB/"
export S="$LAB/private" C="$LAB/prototype" OUT="$LAB/evidence" E="$src/controls"
echo "Local rerun in $LAB"
unset STUDY_TARGET QP QH
export JVM_ARGS=-Xmx2048m
nodejob(){ node --expose-gc --max-old-space-size=7850 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"; }
light(){ node --expose-gc --max-old-space-size=640 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$@"; }
historical(){
  : "$NATIVE_CONTROL" "$PIN"
  export NE="$NATIVE_CONTROL/evidence" NS="$NATIVE_CONTROL/private" E="$NATIVE_CONTROL/controls"
  export SRCSTORE="$NS/persistent"
  test -s "$NE/native.jsonl"
  for name in producer projection implementation;do shasum -a 256 -c "$E/$name.sha256" >/dev/null;done
}
case "$1" in
 smoke)
   light "$C/run-a.cjs" 435 > "$OUT/a.jsonl"
   light "$C/support.cjs" > "$OUT/support.jsonl" ;;
 navigation)
   for n in 435 1000 4350 10000 17000 50000 100000;do
    light "$C/run-a.cjs" "$n" >> "$OUT/a.jsonl"
   done
   light "$C/longevity.cjs" > "$OUT/long.jsonl" ;;
 semantic)
   : "$NARYS_JENA_BIN"
   for n in context-fault run-b admission rule support;do nodejob "$C/$n.cjs" >"$OUT/$n.jsonl";done
   for n in fan pressure tail;do light "$LAB/reference/$n-test.cjs" >"$OUT/$n.json";done
   light "$C/crash.cjs" >"$OUT/crash.jsonl" ;;
 sql)
   : "$NARYS_JENA_BIN"
   for flag in standard --arithmetic;do
     name=effects
     if [ "$flag" = --arithmetic ];then name=effects-arithmetic;fi
     light "$C/effects.cjs" reference "$flag" >"$OUT/$name.jsonl"
     S=$(mktemp -d "$LAB/private/control.XXXXX") light "$C/effects.cjs" unmodified "$flag" >>"$OUT/$name.jsonl"
     S=$(node "$C/variant.cjs")
     light "$S/probes/effects.cjs" create "$flag" >>"$OUT/$name.jsonl"
     if [ "$flag" = --arithmetic ];then
       if light "$S/probes/effects.cjs" read "$flag" >>"$OUT/$name.jsonl" 2>"$S/failed-read.log";then
         echo 'Expected the arithmetic coverage failure. Re-evaluate the control.' >&2
         exit 1
       fi
       grep -F 'assert(found)' "$S/failed-read.log"
       grep -E '"exact":true,.*"reads":1,"writes":0' "$OUT/$name.jsonl"
       echo 'Reproduced missing arithmetic update in both readers.' >&2
     else
       light "$S/probes/effects.cjs" read "$flag" >>"$OUT/$name.jsonl"
     fi
   done ;;
 history)
   historical
   : "$NARYS_JENA_BIN"
   for rep in 1 2;do nodejob "$C/run-b.cjs" history >"$OUT/history-$rep.jsonl";done ;;
 requests)
   historical
   export S="$NS"
   for i in 0 1 2 3;do
    nodejob "$LAB/reference/check.cjs" "$i" cold >>"$OUT/real.jsonl"
    light "$LAB/reference/inspection-run.cjs" "$i" >>"$OUT/inspect.jsonl"
   done
   light "$C/pins.cjs" >"$OUT/pins-repeat.jsonl"
   cp "$src/evidence/oracle-order.jsonl" "$OUT/"
   for i in 3 2 1 0;do nodejob "$C/oracle.cjs" "$i" >>"$OUT/oracle.jsonl";done ;;
 external)
   : "$NARYS_JENA_BIN" "$ARCHIVES"
   for r in reduxjs/redux:v5.0.1 pmndrs/zustand:v5.0.5 colinhacks/zod:v3.24.2;do
     pkg=$(echo "$r"|cut -d : -f1)
     version=$(echo "$r"|cut -d : -f2)
     nodejob "$C/external.cjs" "$ARCHIVES/full-$(basename "$pkg")-$version.tar.gz" "$pkg" >> "$OUT/external.jsonl"
   done ;;
 scale)
   : "$NARYS_JENA_BIN"
   for k in single shared cycle packages overlap function;do nodejob "$C/shapes.cjs" "$k" 10000 >>"$OUT/shapes.jsonl";done
   for k in single giant;do nodejob "$C/shapes.cjs" "$k" 100000 >>"$OUT/shapes.jsonl";done
   nodejob "$C/shapes.cjs" monster 100000 >>"$OUT/big.jsonl"
   for n in 500000 1000000;do nodejob "$C/shapes.cjs" single "$n" >>"$OUT/big.jsonl";done ;;
 pool|ladder)
   for rep in 1 2;do
    counts=(1 2 4 8)
    if [ "$rep" = 2 ];then counts=(8 4 2 1);fi
    if [ "$1" = pool ];then
     for w in "${counts[@]}";do nodejob "$C/pool.cjs" "$w" "$rep" >>"$OUT/pool.jsonl";done
    else
     for n in 100000 500000 1000000 5000000 10000000;do
      for w in "${counts[@]}";do node --max-old-space-size=320 "$C/ladder.cjs" "$n" "$w" "$rep" >>"$OUT/ladder.jsonl";done
     done
    fi
   done ;;
 db)
   : "$PGBIN" "$NARYS_JENA_BIN"
   if [ "$2" != app ];then historical; export S="$NS";fi
   case "$2" in app|ui|metered|ordered)
     : "$ISOLATED_APP"
     test -d "$ISOLATED_APP/apps/narys/.next"
     test "$(cd "$ISOLATED_APP" && pwd -P)" != "$(pwd -P)"
     ln -s "$ISOLATED_APP" "$LAB/private/work" ;;
   esac
   bash "$C/db.sh" "$2" ;;
 *) echo 'Unknown experiment' >&2;exit 2 ;;
esac
