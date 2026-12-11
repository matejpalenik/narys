---
title: 'ADR-0025: Use PostgreSQL for application persistence'
status: 'Accepted'
date: '2026-12-06'
authors: 'Product owner'
tags: ['architecture', 'decision', 'persistence']
supersedes: 'ADR-0011'
superseded_by: ''
---

# ADR-0025: Use PostgreSQL for application persistence

## Status

**Accepted** on December 6, 2026 in the PostgreSQL migration brief.

## Context

The web application and analysis worker share authentication, workspace, delivery, job, and canonical software model state. Concurrent writers must preserve the delivery watermark, revision leases, and the atomic publication of sealed snapshots. The persistence foundation must support self-hosting, Neon, and future vector retrieval. The existing model and its revision-bound evidence remain authoritative. [Compatibility and inventory](../research/2026-12-06-postgresql-persistence.md)

## Decision

Use one PostgreSQL 19 database with pgvector 0.8.7. Use Drizzle ORM and the `pg` Node.js driver. Use a single checked-in Drizzle Kit migration history. An operator applies migrations before web and worker startup. Both applications use standard PostgreSQL connections and can share a self-hosted database or a Neon project. Keep the existing repository ports and Better Auth GitHub provider.

Keep semantic identifiers as text and retain the original canonical JSON for digest verification. Use PostgreSQL JSONB for operational signal and job metadata. Use UTC `timestamptz` for Better Auth dates and keep epoch milliseconds in the existing job and workspace protocols. Capture source inventories and extraction artifacts in the existing shared artifact directory.

Serialize order-sensitive transactions by workspace. Claim a due revision with a row lock. Use the same transaction for the sealed snapshot, eligible head, and completed job. Preserve the existing foreign keys, snapshot guards, and retry fences. The web and worker hold no database transaction during remote acquisition or model calls.

## Consequences

### Positive

- **POS-001** A shared PostgreSQL database supports concurrent work across workspaces and keeps atomic updates within a workspace.
- **POS-002** One extension migration makes vector types available across local, hosted, and self-hosted deployments.

### Negative

- **NEG-001** Operators must back up the database and the evidence artifact directory, and coordinate their recovery.
- **NEG-002** Operators must apply schema changes through a direct connection and check the application role before switching traffic.

## Alternatives Considered

- **ALT-001** The SQLite design in ADR-0011 used a database file shared by both processes. PostgreSQL replaces that host-local coordination when writers connect from multiple processes or hosts. [ADR-0011](adr-0011-v1-persistence.md)

## Implementation Notes

- **IMP-001** Use the pinned image and persistent volume in Compose. Use the same major version for CI and hosted deployment. [Compose](../../compose.yaml)
- **IMP-002** Back up and import existing canonical SQLite data with the one-time cutover command. Preserve earlier non-canonical files with their matching historical release. [Operations guide](../how-to/postgresql.md)

## References

- **REF-001** PostgreSQL 19 release and Neon availability. [PostgreSQL release](https://www.postgresql.org/about/news/postgresql-19-released-3449/) · [Neon release note](https://neon.com/docs/changelog/2026-11-20#postgres-19)
