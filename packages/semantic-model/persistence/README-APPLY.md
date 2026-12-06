# Verify the SIR persistence design

The authoritative application schema and migration history are in the [PostgreSQL migration directory](../../shared/src/feature/architecture/infrastructure/migrations/postgresql/). Set `NARYS_TEST_DATABASE_URL` as described in the [PostgreSQL operations guide](../../../docs/how-to/postgresql.md) and run the storage checks from the repository root.

```sh
pnpm --filter @narys/semantic-model test:persistence
```

`schema.sql` is a historical SQLite design reference. Apply the PostgreSQL migrations to initialize the application. [SIR persistence](README.md)
