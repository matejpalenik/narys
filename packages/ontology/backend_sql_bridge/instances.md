# Pinned examples for the backend–SQL bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 7 release candidate for CQ-001 through CQ-003. The fixtures are authored examples derived from the [standalone backend cases](../backend/instances.md). Each framework has a new source revision with a declared SQLite primary key. [Source evidence index](fixtures/representative/source-evidence.json) · [Approved questions](development.md#competency-questions)

## Flask first

The app registers the same files blueprint under `/api` and `/v2`. On each `POST`, the false branch of `not filename` reaches `insert_file`. The two mounted operations have distinct handoffs and claim IDs. They reach the same insert effect and the same scoped `main.files` table. The declaration provides `id INTEGER PRIMARY KEY` and `filename TEXT NOT NULL`. A second `:memory:` allocation defines a separate table of the same name and is outside this path. [Mounts](fixtures/representative/source/flask/app.py#L8-L9) · [Guard and call](fixtures/representative/source/flask/file_routes.py#L9-L16) · [Allocation, schema, and insert](fixtures/representative/source/flask/storage.py#L3-L9) · [Separate allocation](fixtures/representative/source/flask/other_storage.py#L3-L4) · [SQLite allocation semantics](https://www.sqlite.org/inmemorydb.html)

The [unresolved-table graph](fixtures/representative/flask-unresolved.ttl) withholds the allocation and schema ranges from the checked input. It keeps both claim IDs, the supported path and insert, and the written `files` reference. The resolved graph adds the allocation, table, SQL resolution, and evidence without changing those facts. The source revision and written target stay the same.

## Fastify comparison

The storage app registers `/api/files` with the SQL repository. The handler calls `service.create`, which forwards to the configured `repository.save`. The storage implementation runs the prepared insert on its own SQLite allocation. The logging app uses the same mounted path and written call with a different concrete implementation. Its resolved path supplies no SQL write claim. [Registration and configuration](fixtures/representative/source/fastify/app.mjs) · [Delegation](fixtures/representative/source/fastify/service.mjs) · [Storage](fixtures/representative/source/fastify/repository.mjs) · [Logger](fixtures/representative/source/fastify/logging-repository.mjs)

The [unresolved-implementation graph](fixtures/representative/fastify-unresolved-implementation.ttl) withholds `repository.mjs`. It keeps the selected `this.repository.save` invocation visible and leaves the storage implementation unresolved. The logging binding can still be resolved independently.

## Expected answers

| Question | Exact acceptance boundary |
|---|---|
| CQ-001 | Flask `/api/files` and `/v2/files` each return a distinct claim for the same table IRI. The Fastify storage path returns one claim for its own scoped table. Keep the false guard and the exact path, effect, and table-binding evidence. Rejected branches, GET paths, the logger, and the unresolved implementation contribute no writes. Substituting a same-name table from the other allocation or using a stale allocation span yields no table answer. |
| CQ-002 | Reverse lookup returns the same operation, table, and claim identities, plus the two declared columns and the `id` primary key with their declaration span. The projection probe covers all four independent expansion states and preserves the contributing claims and source spans. |
| CQ-003 | Withheld table binding preserves the exact Flask claim, effect, written target, guard, and path and effect spans. Both claims have no table link. Withheld Fastify implementation retains the written `save` call and its gap. The storage path supplies no bridge claim in that graph. |

## Verification

From the repository root, use the [pinned ontology tools](development.md#source-register) and the existing framework dependencies. The Stage 7 runner checks the composed OWL, representative fixtures, bridge SHACL, and seven ASK cases. The supplemental verifier checks the file and source span pins, standalone shapes, integrity queries, exact SELECT rows, projection, and wrong-scope and stale source mutations. It probes OWL non-entailment by adding the negative table resolution to the unresolved graph. The same negative assertion contradicts the resolved control. The runtime command exercises the local fixture apps and SQLite separately.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/backend_sql_bridge/validation.json --stage 7
node packages/ontology/backend_sql_bridge/fixtures/representative/verify-instances.mjs
BACKEND_FIXTURE_DEPS=/path/to/pinned/framework/dependencies \
  bash packages/ontology/backend_sql_bridge/fixtures/representative/verify-frameworks.sh
```

Each graph contains authored assertions about possible source behavior. The exact answers apply to these pinned inputs. The projection runs in a test model. Automatic extraction, other database engines, production canvas integration, and runtime history remain outside this candidate.
