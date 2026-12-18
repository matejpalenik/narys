#!/bin/bash
set -euo pipefail
umask 077
: "${LAB:?}" "${PGBIN:?}" "${NARYS_JENA_BIN:?}"
export C="$LAB/prototype" OUT="$LAB/evidence" TESTROOT="$LAB/private/work"
export NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1 CI=1 JVM_ARGS=-Xmx2048m
export NARYS_SIR_ONTOLOGY_DIR="$TESTROOT/packages/ontology"
home=$(mktemp -d "$LAB/private/pg.XXXXXX")
printf '%s\n' "$home" >"$LAB/private/last-cluster"
port=$(node -e 'let s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
export PGUSER=narys_temp PGPORT="$port" PGHOST=127.0.0.1 PGDATABASE=narys_test
export PGPASSWORD=$(openssl rand -hex 20)
echo "$PGPASSWORD" > "$home/pass"
"$PGBIN/initdb" -A scram-sha-256 -U "$PGUSER" --pwfile="$home/pass" -D "$home/data" --no-locale -E UTF8 > "$home/init.log"
unlink "$home/pass"
export NARYS_TEST_DATABASE_URL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:$port/narys_test"
finish(){
 if [ -e "$home/data/postmaster.pid" ];then "$PGBIN/pg_ctl" -D "$home/data" -m fast -w stop >> "$home/lifecycle.log";fi
}
trap finish EXIT
"$PGBIN/pg_ctl" -D "$home/data" -w -l "$home/postgres.log" -o "-h 127.0.0.1 -p $port -k '' -c fsync=on -c full_page_writes=on -c synchronous_commit=on -c shared_buffers=256MB" start >>"$home/lifecycle.log"
"$PGBIN/createdb" narys_test
"$PGBIN/psql" -XAt -v ON_ERROR_STOP=1 -c 'create extension vector' -c "select current_setting('server_version'),extversion,current_setting('fsync'),current_setting('synchronous_commit') from pg_extension where extname='vector'"
case "$1" in
 probe) ;;
 app)
   cd "$TESTROOT"
   pnpm --filter @narys/semantic-model generate:fixtures >"$home/fixtures.log"
   status=0
   pnpm --filter @narys/app exec vitest run --maxWorkers=1 --testTimeout=30000 \
      tests/unit/sir-inspector.test.ts tests/unit/sir-workspace-reads.test.ts \
      tests/integration/{pinned-git-source,sir-postgres-publication,sir-worker-cutover,migrations,postgres-concurrency,sqlite-cutover,merge-continuity-model,sir-ontology}.test.ts >"$home/app.log" 2>&1 || status=1
   grep -E 'Test Files|Tests +|Duration|FAIL ' "$home/app.log"|tail -20
   pnpm --filter @narys/app test:browser > "$home/ui.log" 2>&1 || status=1
   grep -E '^[ ]+[0-9]+ (passed|failed|skipped)' "$home/ui.log"|tail -15
   exit "$status" ;;
 pg|original|ui|metered|ordered)
   args=(--check)
   if [ "$1" = original ]; then args+=(--original);fi
   if [ "$1" = ui ]; then args+=(--ui);fi
   if [ "$1" = metered ]; then args+=(--ui --metered);fi
   if [ "$1" = ordered ]; then args+=(--ui --metered --ordered);fi
   node --expose-gc --max-old-space-size=2900 --import ./apps/worker/node_modules/tsx/dist/loader.mjs "$C/postgres.cjs" "${args[@]}" >"$home/pg.jsonl"
   grep -q '"case":"end"' "$home/pg.jsonl"
   cp "$home/pg.jsonl" "$OUT/pg-$1.jsonl" ;;
esac
