#!/usr/bin/env bash
set -euo pipefail

sql_fixture_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
sql_source="$sql_fixture_root/source"
sql_scratch=$(mktemp -d /tmp/narys-sql.XXXXXXXX)
sql_pg_bin=${SQL_POSTGRES_BIN:-}
sql_pg_port=35437

pg_tool() {
  local sql_command=$1
  shift
  if [[ -n "$sql_pg_bin" ]]; then
    "$sql_pg_bin/$sql_command" "$@"
  else
    "$sql_command" "$@"
  fi
}

cleanup() {
  if [[ -f "$sql_scratch/pg/postmaster.pid" ]]; then
    pg_tool pg_ctl -D "$sql_scratch/pg" -m fast -w stop >/dev/null
  fi
}
trap cleanup EXIT

expect() {
  local sql_check=$1 sql_expected=$2 sql_actual=$3
  if [[ "$sql_actual" != "$sql_expected" ]]; then
    printf '%s\nexpected: %s\nactual: %s\n' "$sql_check" "$sql_expected" "$sql_actual" >&2
    return 1
  fi
  printf '%s\n' "$sql_check"
}

postgres_as() {
  local sql_role=$1
  shift
  pg_tool psql -X -qAt -w -v ON_ERROR_STOP=1 --host="$sql_scratch" --port="$sql_pg_port" \
    --username="$sql_role" --dbname=postgres "$@"
}

pg_tool postgres --version
pg_tool initdb -D "$sql_scratch/pg" --no-locale --encoding=UTF8 \
  --auth-local=trust --auth-host=reject --username=fixture_owner --no-sync >/dev/null
pg_tool pg_ctl -D "$sql_scratch/pg" -l "$sql_scratch/postgres.log" \
  -o "-k $sql_scratch -c listen_addresses= -p $sql_pg_port" -w start >/dev/null
postgres_as fixture_owner --file="$sql_source/postgresql-schema.sql"
sql_before=$(postgres_as fixture_owner -c \
  "SELECT attnum FROM pg_attribute WHERE attrelid='public.files'::regclass AND attname='user_id'")
postgres_as fixture_owner --file="$sql_source/postgresql-rename.sql"
sql_after=$(postgres_as fixture_owner -c \
  "SELECT attnum FROM pg_attribute WHERE attrelid='public.files'::regclass AND attname='owner_id'")
expect "PostgreSQL rename preserves column identity" "3:3" "$sql_before:$sql_after"

sql_columns=$(postgres_as fixture_owner -c "
  SELECT string_agg(column_name || ':' || data_type, ',' ORDER BY ordinal_position)
  FROM information_schema.columns WHERE table_schema='public' AND table_name='files'")
expect "PostgreSQL files column names and types" \
  "id:bigint,team_id:bigint,owner_id:bigint,created_at:text,reserved:boolean" "$sql_columns"

sql_primary_key=$(postgres_as fixture_owner -c "
  SELECT c.conname || ':' || a.attname
  FROM pg_constraint c
  JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
  WHERE c.conrelid='public.files'::regclass AND c.contype='p' AND cardinality(c.conkey)=1")
expect "PostgreSQL files primary key" "files_pkey:id" "$sql_primary_key"

sql_index=$(postgres_as fixture_owner -c "
  SELECT string_agg(a.attname, ',' ORDER BY k.ordinality)
  FROM pg_index i CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum, ordinality)
  JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum
  WHERE i.indexrelid='public.files_owner_created_idx'::regclass AND k.ordinality <= i.indnkeyatts")
expect "PostgreSQL index key order" "owner_id,created_at" "$sql_index"

sql_pairs=$(postgres_as fixture_owner -c "
  SELECT string_agg(src.attname || '->' || dst.attname, ',' ORDER BY k.ordinality)
  FROM pg_constraint c
  CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY k(srcnum, dstnum, ordinality)
  JOIN pg_attribute src ON src.attrelid=c.conrelid AND src.attnum=k.srcnum
  JOIN pg_attribute dst ON dst.attrelid=c.confrelid AND dst.attnum=k.dstnum
  WHERE c.conrelid='public.files'::regclass AND c.conname='files_owner_fkey'
    AND c.confrelid='public.users'::regclass")
expect "PostgreSQL ordered foreign key counterparts" "team_id->team_id,owner_id->id" "$sql_pairs"

sql_grants=$(postgres_as fixture_owner -c "
  SELECT string_agg(privilege_type, ',' ORDER BY privilege_type)
  FROM information_schema.role_table_grants
  WHERE grantee='app_writer' AND table_schema='public' AND table_name='files'")
expect "PostgreSQL declared table grants" "INSERT,SELECT,UPDATE" "$sql_grants"

postgres_as fixture_owner -c "INSERT INTO public.users (team_id, id) VALUES (7, 42)"
sql_workload=$(postgres_as app_writer --file="$sql_source/postgresql-workload.sql")
expect "PostgreSQL upload as app_writer returns ID and reads the committed flag" $'101\nt' "$sql_workload"

sqlite3 --version
sqlite3 -batch -bail "$sql_scratch/cache.sqlite" < "$sql_source/sqlite-schema.sql"
sql_sqlite_columns=$(sqlite3 -batch -bail "$sql_scratch/cache.sqlite" "
  SELECT group_concat(name || ':' || type || ':' || pk, ',') FROM
  (SELECT name, type, pk FROM pragma_table_info('cache_entries') ORDER BY cid)")
expect "SQLite declared columns, types, and primary key" \
  "cache_key:TEXT:1,payload:TEXT:0,expires_at:INTEGER:0" "$sql_sqlite_columns"

sql_sqlite_index=$(sqlite3 -batch -bail "$sql_scratch/cache.sqlite" "
  SELECT group_concat(name, ',') FROM
  (SELECT name FROM pragma_index_xinfo('cache_expiry_idx') WHERE key=1 ORDER BY seqno)")
expect "SQLite index key order" "expires_at,cache_key" "$sql_sqlite_index"

sql_sqlite_rows=$(
  {
    printf '%s\n' '.parameter init' '.parameter set @payload payload' '.parameter set @expires 100'
    for sql_key in first second; do
      printf '.parameter set @key %s\n' "$sql_key"
      cat "$sql_source/sqlite-insert.sql"
    done
  } | sqlite3 -batch -bail -noheader "$sql_scratch/cache.sqlite"
)
expect "SQLite runs the same insert definition twice and returns distinct keys" $'first\nsecond' "$sql_sqlite_rows"
