# Operate Narys PostgreSQL

Narys uses PostgreSQL 19 and pgvector 0.8.7. The Next.js web app and Node.js worker connect to the same database and share the repository artifact directory. [Architecture decision](../adr/adr-0025-postgresql-persistence.md)

## Configure a deployment

| Setting                          | Purpose                                                                                                                                                                                                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                   | Required on web and worker. Use a `postgresql` or `postgres` URL with a host and database name.                                                                                                                                                                                                                          |
| `DIRECT_DATABASE_URL`            | Operator connection for migrations, import, and seal verification. Import and seal verification require an explicit direct URL.                                                                                                                                                                                          |
| `NARYS_REPOSITORY_ARTIFACTS_DIR` | Shared source inventory and extraction evidence path. Compose uses `/data/repository-artifacts`. Local commands use `apps/narys/.data/repository-artifacts` by default.                                                                                                                                                  |
| `NARYS_TEST_DATABASE_URL`        | Integration and browser test connection. Set it for the `narys_test` database on a numeric loopback address and explicit port. Tests create and remove uniquely named databases and scoped reader and writer roles. The test role needs `CREATEDB`, `CREATEROLE`, and permission to install `vector` in those databases. |

The [local setup](../../README.md#run-the-application-starter) starts the pinned Compose database and applies migrations. The full self-hosted Compose installation starts `db`, runs the `migrate` service, and then starts `web` and `worker`. Set the GitHub, model, and authentication settings for the intended environment first. Keep PostgreSQL data in the `narys-postgres` volume. PostgreSQL 19 uses `/var/lib/postgresql/19/docker` inside the mounted `/var/lib/postgresql` directory. Keep source artifacts in the shared `narys-data` volume. Set `NARYS_POSTGRES_PASSWORD` to a deployment-specific password for a self-hosted Compose installation. Compose passes that value separately from the connection URL. [Compose](../../compose.yaml)

For a separately operated server, install a pgvector release compatible with PostgreSQL 19 on that server. Create the database. Give the migration role permission to create the schema objects and install `vector`. The runtime role needs to connect, use the application and `drizzle` schemas, read `drizzle.__drizzle_migrations`, read and write the application tables, and use their identity sequences. Grant the runtime role access for new objects after each migration, or establish matching default privileges for the migration role. Supply secrets through the deployment's secret store.

Run the following command as a deployment step from the release checkout. Start the new web and worker processes after it succeeds.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
```

To add a migration, run `pnpm db:generate` for Drizzle-managed tables or use a custom migration for SIR constraints and operator SQL. Review the SQL and journal under [PostgreSQL migrations](../../packages/shared/src/feature/architecture/infrastructure/migrations/postgresql/). Keep applied migration files unchanged. Web and worker startup checks the journal.

## Upgrade SIR provenance storage

Apply migration `0018_local_fact_provenance` with the migration role before starting the updated services. It adds a nullable reference to a producer run in the same snapshot. Existing normalized rows require no rewrite. Keep the existing web and worker permission split.

Apply `0019_incremental_publication` with the migration role. It marks existing snapshots as storage version 1. No historical payload needs conversion. Apply the following grants in addition to the existing role split. Keep the migration owner separate from application roles.

- Grant both runtime roles `SELECT` on `sir_traversal_page`, `sir_traversal_binding`, `sir_excerpt_block`, `sir_page_reference`, `sir_published_reference` and `sir_published_class`. The views use the caller's table privileges.
- Grant the worker `INSERT` on the three new tables. The writer also needs its existing permissions for the snapshot, legacy indexes, proof, evidence and job.
- Remove direct and inherited write, trigger and truncate privileges from the web role on these tables and on `sir_reference_index`, `sir_class_index` and `sir_index_state`. Check startup with `NARYS_SCOPED_STRUCTURE_READS=pilot` before admitting traffic.

Apply `0020_incremental_records` with the migration role. Plan for a table lock and constraint validation on `sir_record`. This retains existing stored columns and changes how PostgreSQL derives them on future writes. Grant both runtime roles `SELECT` on `sir_record_block` and `sir_resolved_record`. Grant the worker `INSERT` on `sir_record_block`. Keep both objects read-only for the web role, including inherited privileges. Keep the migration role as the owner of the view and functions. Use `sir_resolved_record.record_json` for record exports across all versions.

Apply `0021_incremental_record_directory` with the migration role during a maintenance window. It takes table locks, validates existing rows, and rebuilds the identity, caller and region indexes. Allow space for index construction. It leaves historical payloads in place. Grant the web and worker roles `SELECT` on `sir_directory_binding` and `sir_directory_page`. Grant the worker `INSERT` on both tables. Check that the web role has no write, trigger or truncate privileges, including through role membership.

Drain old readers and deploy the updated readers before starting the updated worker. They accept proof versions 1 and 2 for storage version 1. Storage version 2 with inline records keeps proof version 3. Storage version 2 with record format 2 keeps proof version 4. New native admissions use storage version 2 with record format 3 and proof version 5. A changed payload epoch invalidates any of these page-based proofs. Verify the backup or publish a new, independently admitted correction if a repair invalidates a seal. Do not relabel or re-stamp it.

On rollback, stop new writes. Retain the compatible reader, the migration, the shared blocks, all directories and all historical proofs. Back them up together. After a format 3 record has been published, use a reader that supports migration 0021. Read logical ownership, placement and flow fields from `sir_resolved_record` across versions. Use `sir_published_reference` and `sir_published_class` for logical index audits across both encodings.

Verify a newly published head, a pre-upgrade seal, one source inspection and a paged read. Include the locally expanded facts when comparing evidence. Counting `sir_assertion` rows alone undercounts the admitted facts. [Encoding and verification](../../packages/semantic-model/persistence/README.md#postgresql-implementation-for-draft4)

## Enable the protected structure pilot

The pilot serves the protected draft.2 source-module path and versioned draft.3 structure, workflows, executable detail, membership, and evidence. It opens supported record-anchored views through indexed selection and module lists through the pinned workspace inventory. Exact architecture comparison and eligible guest reads also use the pilot. Historical requests retain their versioned compatibility paths. Keep `NARYS_SCOPED_STRUCTURE_READS=off` until the environment has the matching web and worker release, current proofs for its admitted snapshots, and distinct database credentials for the migration owner, worker, and web reader. The shared-owner Compose defaults use the compatibility path. [Scoped read decision](../adr/adr-0026-bounded-semantic-reader.md) · [Projection development](../../packages/projection/DEVELOPMENT.md)

1. Apply the migrations and start the matching release with the pilot off.
2. Grant the web and worker roles their ordinary application access. Give the web role read-only access to the sealed payload and proof tables, `sir_workspace_head`, `sir_revision`, `merge_scan`, `merge_integration`, `sir_comparison`, `sir_architecture_pair`, `sir_completed_revision`, and `sir_retained_excerpt`. The web role still needs workspace setup, webhook receipt insertion, and `sir_scene_request` writes. Grant `SELECT` on `sir_worker_job` and limit its initial job insertion to `workspace_id`, `revision_identifier`, `created_at`, and `next_attempt_at`. Give the trusted worker `SELECT` and `INSERT` on `sir_snapshot_verification` and `SELECT` on `sir_snapshot_payload_version`. Remove broader proof and version grants, including inherited grants. The migration owner owns the database guards. The application checks the web role's effective privileges when configured for the pilot.
3. Backfill eligible storage version 1 production seals from a trusted publication record or controlled pre-migration backup. Create a JSON array with `workspaceId`, `snapshotId`, and `admissionReceipt` on each row. Take these values from the authorized historical record. The backfill verifies the complete stored payload and checks its receipt and current version before it inserts proof. A failed batch can be rerun against the same trusted file.
4. Verify the configured workspace's current and retained SIR draft.4 seals. Exercise a protected entry, continuation, source citation, unavailable proof, and exact comparison on a test deployment. Set `NARYS_SCOPED_STRUCTURE_READS=pilot` on the web process after rollout approval.

```sh
pnpm --filter @narys/app exec tsx scripts/sir-seal-backfill.ts --allowlist "$NARYS_SEAL_ALLOWLIST"
```

Set `NARYS_SEAL_ALLOWLIST` to an absolute path and use the owner-approved `DIRECT_DATABASE_URL`. Storage version 2 requires the proof issued with the original directories. Restore it with the complete backup. Backfill cannot re-create it from a receipt alone. Backfill takes at most 1,000 explicit entries per invocation. It verifies and commits each entry independently. The same canonical digest check runs inside the existing publication transaction for fresh admitted snapshots.

The row and byte budgets include the cost of expanding local assertions, supports and evidence links. The counters can differ between normalized and compact encodings. Each continuation must still identify the same ordered scope.

The pilot logs scoped statement, row, byte and elapsed-time counts without source or request identifiers. Its initial per-request limits are 400 statements, 24,000 rows, 24 MiB, 48,000 semantic items, and 10 seconds after authentication. The POST transport cap is 4 MiB. Use the fixed-neighborhood and fan-out tests to review changes to those limits.

For rollback, set the flag to `off` and restart the web process on the same release. Keep the additive schema and proof records. Startup checks the exact migration journal for its binaries. After an integrity incident, verify affected seals and the role boundary before reopening protected reads.

The worker commits retained excerpts with new sealed publications. Include these rows in the PostgreSQL backup and protect the backup as private source evidence. Existing historical snapshots without stored excerpts can still verify authorized bytes at the original Git revision. A seal backfill creates a verification proof and leaves the original contents and evidence unchanged. A missing original file can still make an older citation unavailable.

## Reanalyze the same commit

Use the worker's PostgreSQL role and workspace configuration. Record the current repository, tracked commit, desired generation, and active snapshot before requesting a correction. Queue one attempt with that exact state.

```sh
pnpm --filter @narys/worker sir:correct \
  --repository "$NARYS_CORRECTION_REPOSITORY" \
  --revision "$NARYS_CORRECTION_COMMIT" \
  --generation "$NARYS_CORRECTION_GENERATION" \
  --snapshot "$NARYS_CORRECTION_SNAPSHOT"
```

The command requires the worker's `DATABASE_URL` and `NARYS_WORKSPACE_ID`. If the current generation, active seal, or tracked frontier has moved, inspect the new workspace state before retrying. The normal worker claims the corrective attempt. An eligible correction that changes the admitted content publishes a separate immutable seal and a comparison marked as an analysis correction. Continue to retain the preceding seal and its evidence.

Retrieve the active correction with `GET /api/workspaces/{workspaceId}/comparison?format=architecture&purpose=same-revision-correction`. The ordinary latest comparison continues to surface verified integration pairs. An authorized reader can reopen either exact pair by ID.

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

If the read-only backup fails because SQLite needs to recover its journal, keep writes stopped. Copy the database and any matching `-wal` or `-journal` file to protected scratch storage and run `.backup` from that copy. The imported workspace starts private. PostgreSQL starts workspace publication and job attempts at generation one and restores completed revisions from their sealed production snapshots.

A failed import leaves the destination's application tables empty. Correct the reported problem and retry against the migrated database. Before any new production writes, rollback means bringing the previous SQLite release back with its original database, artifacts, and settings. After PostgreSQL accepts new writes, pause the service and preserve a PostgreSQL backup before choosing how to reconcile those writes.

## Back up and restore PostgreSQL

Take a PostgreSQL backup and an artifact backup at the same operational checkpoint. Pause writes for a coordinated backup when the artifact store and database lack a shared snapshot mechanism. Use `pg_dump` and test restoring into an independent empty database. Reapply the runtime grants and check the workspace pointer, associated artifacts, auth and unresolved jobs before routing traffic. On Neon, qualify the configured branch and restore retention separately. The artifact store has its own recovery timeline.

```sh
pg_dump --dbname=service=narys-direct --format=custom --file=narys.dump
pg_restore --exit-on-error --dbname=service=narys-restore narys.dump
```
