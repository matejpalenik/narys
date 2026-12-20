#!/usr/bin/env bash
# Use a private, disposable PostgreSQL cluster. No ambient service settings.
set -euo pipefail
umask 077
: "${PGBIN:?set the directory of PostgreSQL binaries}"
root=${1:?private scratch directory}
dir="$root/pg"
unset PGHOST PGDATABASE PGPASSWORD PGPORT PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
case "${2:?init, stop or start}" in
  init)
    mkdir "$dir"
    openssl rand -hex 32 > "$dir/pass"
    "$PGBIN/initdb" -A scram-sha-256 -U trial --pwfile="$dir/pass" -D "$dir/data" --no-locale -E UTF8 > "$dir/init.log"
    ;;
  stop)
    "$PGBIN/pg_ctl" -D "$dir/data" -w -m fast stop >> "$dir/lifecycle.log"
    ;;
  start)
    if [[ ! -s "$dir/port" ]]; then
      port=$(node -e 'const s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
      echo "$port" > "$dir/port"
    fi
    port=$(cat "$dir/port")
    [[ "$port" =~ ^[0-9]{1,5}$ ]]
    "$PGBIN/pg_ctl" -D "$dir/data" -l "$dir/server.log" -w -o "-h 127.0.0.1 -p $port -k '' -c fsync=on -c full_page_writes=on -c synchronous_commit=on -c shared_buffers=128MB" start >> "$dir/lifecycle.log"
    ;;
  *) exit 2 ;;
esac
