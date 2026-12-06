# Operate Narys PostgreSQL

Narys uses PostgreSQL 19 and pgvector 0.8.7. The Next.js web app and Node.js worker connect to the same database and share the repository artifact directory. [Architecture decision](../adr/adr-0025-postgresql-persistence.md)

## Configure a deployment

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | Required on web and worker. Use a `postgresql` or `postgres` URL with a host and database name. |
| `DIRECT_DATABASE_URL` | Operator connection for migrations and import. The migration command uses `DATABASE_URL` when the direct variable is absent. The import requires an explicit direct URL. |
| `NARYS_REPOSITORY_ARTIFACTS_DIR` | Shared source inventory and extraction evidence path. Compose uses `/data/repository-artifacts`. Local commands use `apps/narys/.data/repository-artifacts` by default. |
| `NARYS_TEST_DATABASE_URL` | Integration and browser test connection. Set it for the `narys_test` database on a numeric loopback address and explicit port. Tests create and remove uniquely named databases. The test role needs `CREATEDB` and permission to install `vector` in those databases. |

The [local setup](../../README.md#run-the-application-starter) starts the pinned Compose database and applies migrations. The full self-hosted Compose installation starts `db`, runs the `migrate` service, and then starts `web` and `worker`. Set the GitHub, model, and authentication settings for the intended environment first. Keep PostgreSQL data in the `narys-postgres` volume. PostgreSQL 19 uses `/var/lib/postgresql/19/docker` inside the mounted `/var/lib/postgresql` directory. Keep source artifacts in the shared `narys-data` volume. Set `NARYS_POSTGRES_PASSWORD` to a deployment-specific password for a self-hosted Compose installation. Compose passes that value separately from the connection URL. [Compose](../../compose.yaml)

For a separately operated server, install a pgvector release compatible with PostgreSQL 19 on that server. Create the database. Give the migration role permission to create the schema objects and install `vector`. The runtime role needs to connect, use the application and `drizzle` schemas, read `drizzle.__drizzle_migrations`, read and write the application tables, and use their identity sequences. Grant the runtime role access for new objects after each migration, or establish matching default privileges for the migration role. Supply secrets through the deployment's secret store.

Run the following command as a deployment step from the release checkout. Start the new web and worker processes after it succeeds.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
```

To add a migration, run `pnpm db:generate` for Drizzle-managed tables or use a custom migration for SIR constraints and operator SQL. Review the SQL and journal under [PostgreSQL migrations](../../packages/shared/src/feature/architecture/infrastructure/migrations/postgresql/). Keep applied migration files unchanged. Web and worker startup checks the journal.

## Verify persistence locally

After creating the local test database and setting `NARYS_TEST_DATABASE_URL`, run `pnpm test:integration` and `pnpm test:browser`. To include the ontology and worker replay checks locally, set `NARYS_JENA_BIN` to the Apache Jena 6.3.0 bin directory and `NARYS_SIR_ONTOLOGY_DIR` to the absolute path to `packages/ontology`. CI installs the same pinned Jena release as the worker image and runs those checks against PostgreSQL. [Verification workflow](../../.github/workflows/verify.yml)

## Use Neon

Select PostgreSQL 19 in a Neon project. Use the pooled connection from the Connect dialog as `DATABASE_URL`, and a direct connection to the same database as `DIRECT_DATABASE_URL`. Use `sslmode=verify-full` for hostname verification. A separate direct connection supports the session lock used during the migration. Reserve connections for other services when sizing web or worker replicas. Each process opens at most five application connections and allows ten seconds for connection acquisition. Test a cold connection when compute suspension is enabled. Keep the artifact directory accessible to both processes in the chosen hosting topology. [Neon PostgreSQL 19](https://neon.com/docs/changelog/2026-11-20#postgres-19) · [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)

After applying migrations in a new environment, check the installed version and extension over a direct connection. `narys-direct` below is a libpq service configured locally with the operator connection and TLS settings.

```sh
psql service=narys-direct -v ON_ERROR_STOP=1 \
  -c "SELECT current_setting('server_version') AS postgres, extversion FROM pg_extension WHERE extname = 'vector';"
```

Check startup with the runtime role, then verify GitHub sign-in, a queued worker job, and an authorized workspace read before routing traffic. [Neon pgvector](https://neon.com/docs/extensions/pgvector)

## Import an existing canonical SQLite database

The import accepts the last canonical SQLite history with either two or three checked-in migrations. For a two-migration database, reconcile queued earlier-format submissions with the last SQLite worker before cutover. Retain pre-canonical backups with their historical release. Their map and inventory tables require a separate migration decision if those records need to move.

1. Stop the SQLite web and worker processes. Keep writes stopped throughout the backup and verification.
2. Put the consistent SQLite backup and a copy of the complete artifact directory in protected backup storage. Keep the original application version, Better Auth secret and cookie origin for rollback.
3. Create a fresh PostgreSQL database and set `DIRECT_DATABASE_URL` to that destination. Apply the PostgreSQL migrations, then point the one-time importer at the SQLite backup.
4. Check the row counts and verified sealed snapshot count. Start web and worker against PostgreSQL using the same workspace configuration, secret, and artifact directory. Verify existing sign-in, retained evidence, and job recovery before resuming traffic.

```sh
umask 077
sqlite3 -readonly "$SQLITE_SOURCE" ".backup '$SQLITE_SNAPSHOT'"
pnpm db:migrate
pnpm db:import:sqlite --source "$SQLITE_SNAPSHOT"
```

Use absolute paths for `SQLITE_SOURCE` and `SQLITE_SNAPSHOT`. The importer opens the backup read-only and refuses a nonempty destination or an unsupported migration history. It verifies source foreign keys, preserves identifiers and encrypted auth values, restores snapshot seals and head generations, and advances PostgreSQL identity sequences. It checks row counts, representative rows, all available sealed snapshot digests, and PostgreSQL foreign keys before committing.

A failed import leaves the destination's application tables empty. Correct the reported problem and retry against the migrated database. Before any new production writes, rollback means bringing the previous SQLite release back with its original database, artifacts, and settings. After PostgreSQL accepts new writes, pause the service and preserve a PostgreSQL backup before choosing how to reconcile those writes.

## Back up and restore PostgreSQL

Take a PostgreSQL backup and an artifact backup at the same operational checkpoint. Pause writes for a coordinated backup when the artifact store and database lack a shared snapshot mechanism. Use `pg_dump` and test restoring into an independent empty database. Reapply the runtime grants and check the workspace pointer, associated artifacts, auth and unresolved jobs before routing traffic. On Neon, qualify the configured branch and restore retention separately. The artifact store has its own recovery timeline.

```sh
pg_dump --dbname=service=narys-direct --format=custom --file=narys.dump
pg_restore --exit-on-error --dbname=service=narys-restore narys.dump
```
