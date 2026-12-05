# Narys ontology federation

The `software` ontology is the common source-backed vocabulary for software structure, executable behavior, contracts, interpretation and evidence. Specialist ontologies extend or relate to this foundation. Bridges qualify relationships between domains. The ontology is not a canvas schema.

## Modules

| Module | Responsibility | Offline dependencies |
|---|---|---|
| [software](software/README.md) | Framework-independent structure, behavior and evidence | None |
| [backend](backend/software-integration.md) | HTTP dispatch and selected behavior | software |
| [frontend](frontend/software-integration.md) | Browser interactions and requests | software |
| [sql_database](sql_database/software-integration.md) | Relational schema, data access and SQL effects | software |
| [auth](auth/software-integration.md) | Authentication and authorization | software |
| [background_work_and_events](background_work_and_events/software-integration.md) | Work, delivery and retry semantics | software |
| [nextjs_app_router](nextjs_app_router/software-integration.md) | Next.js module and routing context | software, backend |
| [backend_sql_bridge](backend_sql_bridge/software-integration.md) | Supported HTTP-to-SQL write claim | software, backend, sql_database |
| [frontend_backend_bridge](frontend_backend_bridge/software-integration.md) | HTTP receiver assessment | software, frontend, backend |
| [auth_backend_bridge](auth_backend_bridge/software-integration.md) | Auth handoff assessment | software, auth, backend |

## Composition

- `ontology.ttl` is the authoritative authored schema for a module. Shared term definitions belong to `software`; never redeclare them in specialists.
- `composed.ttl` is generated for each dependent module. It contains the module and its pinned dependency closure, with one ontology header. It is not a separate vocabulary. Use the composed file for the existing validation runner. Do not select only the local file when validation needs inherited classes.
- `federation.json` records module dependencies, current version IRIs, digests and optional cross-domain properties. `schema-dependencies.sha256` pins dependency bytes. No live web imports are used.
- Select ontology modules by the repository's supported technologies and domain evidence. Always include `software`. Use the union of **authored** schemas for extraction context (or a single appropriate composition); do not ingest historical validation-report schemas or every composed artifact as independent definitions.
- Reuse the same instance identity when a specialist class is a specialization of a core concept. Contextual assessments, claims and source occurrences may be distinct and must not be collapsed merely because they share a name.

## Validation

The local compatibility profiles retain existing fixtures and scoped validation expectations (Next.js uses generated `composed-shapes.ttl`; canonical validation uses authored `shapes.ttl` files only); they are not a guarantee of canonical model completeness. For new extraction, enforce the software shapes and graph integrity rules **plus** the selected specialist rules. Older fixtures lacking canonical source evidence or call references can remain valid under their legacy profiles but must be enriched from evidence before claiming canonical conformance.

See [federation validation report](federation-validation.md), [migration record](../migrations/software-ontology.md), [software development record](software/development.md) and [projection principles](../design/projection-principles.md). The projection contract is outside the ontology; implementation is not part of this migration.

Historical validation reports and approved records remain unchanged. The integrated version is a working release candidate, not an already approved OWL/SHACL release.
