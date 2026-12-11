# Standalone SQL module instance examples

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


These are synthetic source-backed examples. The PostgreSQL graph describes a file metadata upload and a schema migration. The SQLite graph describes an embedded cache and includes two local test executions of the same insert definition.

| Graph | What it exercises |
|---|---|
| [PostgreSQL](fixtures/representative/postgresql.ttl) | Named schema, ordered composite foreign key and index, pooled connection configuration, role and grants, guarded transaction, and rename continuity. |
| [PostgreSQL with withheld bindings](fixtures/representative/postgresql-partial.ttl) | The same names and source references remain visible without the resolved foreign key target, configured role, or rename target. |
| [SQLite](fixtures/representative/sqlite.ttl) | Direct access to a file-backed database, shared table and index concepts, and separate result identities for repeated executions. |
| [SQLite declaration only](fixtures/representative/sqlite-declaration.ttl) | The insert and its declared result remain visible in a graph with no execution or result occurrences. |

The [source evidence index](fixtures/representative/source-evidence.json) pins seven authored SQL and configuration files by SHA-256. Its one-based spans include verbatim text, the competency questions, the applicable graphs, and the graph subject IRIs. The two boundary graphs are strict subsets of the complete graphs. The PostgreSQL partial case deliberately withholds the target table, the configuration value that binds the role, and the evidence admitted for the migration target. Its separately declared grant remains available.

## Expected answers

| Question | Verified answer |
|---|---|
| CQ-004 · Declared schema | PostgreSQL `public.files` has `id`, `team_id`, and `owner_id` as `bigint`, `created_at` as `text`, and `reserved` as `boolean`. Its constraints are `files_pkey` on `id` and `files_owner_fkey`. Its secondary index is `files_owner_created_idx`. SQLite `cache_entries` has `cache_key TEXT`, `payload TEXT`, and `expires_at INTEGER`, a primary key on `cache_key`, and `cache_expiry_idx`. |
| CQ-005 · Index and foreign key | The PostgreSQL index orders its keys as `owner_id`, then `created_at`. The two foreign key slots pair `files.team_id → users.team_id` and `files.owner_id → users.id` in that order. SQLite's expiry index orders `expires_at`, then `cache_key`. |
| CQ-006 · Unresolved foreign key | The partial graph preserves the constraint, `public.users`, and the written column names. It has zero resolved remote table or column edges for the constraint. |
| CQ-007 · Connection and grants | The PostgreSQL client declares the `pg` driver, pooled access, metadata database destination, `app_writer` role, and `INSERT`, `SELECT`, and `UPDATE` grants scoped to `public.files`. The partial case keeps `UPLOAD_DB_ROLE` and the separate insert grant without binding that grant to the selected client role. |
| CQ-008 · Effects and transaction | The insert and guarded update target `public.files` inside the declared transaction. The update predicate is `id = 101 AND reserved = FALSE`. The insert declares `RETURNING id`. The read follows `COMMIT` and sits outside the scope. |
| CQ-009 · Migration | The rename records `user_id` and `owner_id` on one change. The prior and resulting declarations refer to the same column identity. The partial case preserves both names and the written selector with the target and shapes unresolved. |
| CQ-010 · Engine differences | Both examples resolve statement targets and relational structure. PostgreSQL reaches its database through a server. SQLite opens a file and contains no server node or server edge. [PostgreSQL architecture](https://www.postgresql.org/docs/18/tutorial-arch.html) · [SQLite embedded architecture](https://www.sqlite.org/serverless.html) |
| CQ-012 · Execution results | Two distinct SQLite executions reference one definition. Each execution has one distinct result and returned row. The declaration-only graph has zero executions of that definition. |

## Reproduce the verification

From the repository root, put the pinned tools from the [development record](development.md#local-verification-tools) on the command path.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/sql_database/validation.json --stage 7

node packages/ontology/sql_database/fixtures/representative/verify-instances.mjs
```

The manifest runs 18 SPARQL ASK assertions, checks coherence and SHACL conformance for the representative cases, and retains the intentionally invalid Step 6 probe. Positive answers check the expected bindings and exclude unexpected members where an exact set matters. The supplemental check verifies the source spans, the subset relationships, the key integrity query and a mutation that reverses the index order. HermiT also checks six explicit consistency and inconsistency cases for missing bindings, absent executions and the server boundary. Those cases distinguish a graph with no asserted link from a model that requires one.

Run the authored SQL against a local PostgreSQL installation and the SQLite CLI.

```bash
bash packages/ontology/sql_database/fixtures/representative/verify-engines.sh
```

Set `SQL_POSTGRES_BIN` to the PostgreSQL binary directory when the commands are outside the command path. The script starts a disposable cluster on a private Unix socket, stops it on exit, and uses a temporary SQLite file. PostgreSQL 18.6 and SQLite 3.51.0 passed the engine checks. They verify the SQL declarations and behavior exercised by the fixtures. The `pg` pool is documented in synthetic configuration. Its implementation and Narys's automatic extraction are separate application tests.

## Release candidate review

The examples keep structural relationships, declarations, and occurrences distinct. Both engines use the common SQL classes where their meanings coincide, and PostgreSQL-specific topology and authorization appear only in the PostgreSQL case. No additional OWL axioms, imports, or constraints were required to populate the examples. The approved ontology UUIDs and constraint revisions carry forward. The fixture IRIs identify evidence within these examples. Engine coverage is limited to the cases above.
