---
title: 'PostgreSQL compatibility and Narys persistence inventory'
date: 2026-12-06
scope: technology
status: complete
---

# PostgreSQL compatibility and Narys persistence inventory

## 1. Summary

PostgreSQL 19.0 and pgvector 0.8.7 meet the version requirements. Neon offers that PostgreSQL major for new projects. The local canonical SQLite database contains user and workspace state, so the change includes a one-time import. [ADR-0025](../adr/adr-0025-postgresql-persistence.md)

## 2. Research question and scope

Identify the PostgreSQL release that works with the current runtime, ORM, auth adapter, container platform, and hosted target. Establish what existing Narys persistence must carry forward. The checkout and configured local database are the evidence for the implementation inventory. The hosted environment was outside the local data inspection.

## 3. Standards and authoritative guidance

| Source | Applicability | Guidance |
| --- | --- | --- |
| PostgreSQL release and official image | Supported stable server and reproducible local storage | PostgreSQL 19 reached general availability on November 19, 2026. PGDATA is `/var/lib/postgresql/19/docker` in the upstream image. [S01](#s01) |
| Neon product and extension documentation | Hosted server, extensions, connection behavior | New projects can select PostgreSQL 19. The hosted extension matrix lists pgvector 0.8.7. Use the direct endpoint for migration sessions. [S02](#s02) |
| pgvector and Docker Hub metadata | Local and CI image availability | The pinned 0.8.7 image supports Linux AMD64 and ARM64. [S03](#s03) |
| Drizzle, node-postgres, and Better Auth documentation | Existing ORM and auth compatibility | Drizzle supports `pg` connections and Better Auth supports its PostgreSQL adapter. Use a bounded pool and hostname-verified TLS for remote connections. [S04](#s04) |

## 4. Findings

| Area | Previous implementation | PostgreSQL implementation | Material risk |
| --- | --- | --- | --- |
| Connections and migrations | `better-sqlite3`, WAL, filesystem path, SQLite Drizzle journal | Process-owned `pg` pools and one PostgreSQL journal applied by the operator | Missing migration privileges, connection exhaustion and replica startup |
| Authentication and workspace | Better Auth dates stored as epoch milliseconds, synchronous workspace and role adapters | Better Auth with Drizzle `pg`, timezone-aware auth timestamps, asynchronous stores | Duplicate identities, token encryption, grant expiry and OAuth behavior |
| GitHub delivery and jobs | SQLite identity and serialized writers | PostgreSQL identity, workspace transaction locks, row-locked claims | Receipt sequence allocation and commit can otherwise occur in different orders |
| SIR and projections | Canonical snapshot rows, database seal triggers and SQLite version-based read cache | PostgreSQL constraints, equivalent seal guards, and a cache guarded by snapshot and payload versions | Retain snapshot identities and digest checks. Keep lease, head, and completion in one transaction |
| Files and extraction evidence | Artifact directory derived from the parent of the database file | Shared artifact directory configured independently of the connection | A database backup alone cannot restore artifact references |
| Tests and shipment | Temporary SQLite files and a shared runtime volume | Isolated PostgreSQL databases, same pgvector image in Compose and CI | Test isolation, PostgreSQL volume layout and provider differences |

The configured local SQLite database has nine application rows across authentication, workspace access, and SIR job state. It has no sealed snapshot, active lease, unresolved legacy provider submission, or foreign-key violation. The SQLite schema journal matches the first two canonical migrations. Earlier backups include populated non-canonical map and inventory tables. Keep those backups with their historical release. The artifact directory contains 3,170 digest-named blobs and one inventory pointer with a present target. The analysis ontology, source fixtures, and recognizers for SQLite in external software stay in the repository.

## 5. Alternatives and trade-offs

The existing SQLite deployment avoided a database service and depended on host-local serialized writes. The approved PostgreSQL design adds a database service and moves order-sensitive transactions to the workspace scope. Standard TCP gives the Node.js runtime transactions and reusable pools on both self-hosted PostgreSQL and Neon.

## 6. Conclusions

Use PostgreSQL 19 and pin the pgvector image to the verified multi-platform index digest. Keep JSON whose lexical form matters to SIR in PostgreSQL `json` columns. Preserve the current atomicity rules and verify imports before switching traffic. [ADR-0025](../adr/adr-0025-postgresql-persistence.md)

## 7. Limitations

Neon product support establishes version availability. A specific project, the production data volume, and the hosted privileges still require deployment-side verification. The local database contained no sealed snapshot. The SIR round-trip and import fixtures exercise seals independently.

## 8. Sources

### S01

- PostgreSQL Global Development Group release announcement, November 19, 2026. [PostgreSQL 19](https://www.postgresql.org/about/news/postgresql-19-released-3449/)
- PostgreSQL Docker Community image layout. [Official image volume guidance](https://hub.docker.com/_/postgres)

### S02

- Neon changelog, November 20, 2026, extensions matrix, and connection pooling. [Postgres 19](https://neon.com/docs/changelog/2026-11-20#postgres-19) · [Extensions](https://neon.com/docs/extensions/pg-extensions) · [Pooling](https://neon.com/docs/connect/connection-pooling)

### S03

- pgvector release and Docker Hub multi-platform tag metadata. [pgvector 0.8.7](https://github.com/pgvector/pgvector/releases/tag/v0.8.7) · [Image index and platforms](https://hub.docker.com/v2/namespaces/pgvector/repositories/pgvector/tags/0.8.7-pg19-trixie)

### S04

- Driver, TLS, and authentication integration documentation. [Drizzle PostgreSQL](https://orm.drizzle.team/docs/get-started-postgresql) · [node-postgres TLS](https://node-postgres.com/features/ssl) · [Better Auth Drizzle adapter](https://better-auth.com/docs/adapters/drizzle)
