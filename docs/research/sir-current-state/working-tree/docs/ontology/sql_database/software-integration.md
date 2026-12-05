# Software integration — sql_database

**Current version:** `0.1.0-draft.3`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- SQL database specializes Data resource; this describes a logical resource, not a live server or deployment.
- Relational schema object specializes Software structural element. SQL guard retains its own IRI and semantics.
- `has data access implementation` links Data access layer / Repository / Object–relational mapper (ORM) / Database client / Database driver / Migration runner to Software structural element when supported by pinned source evidence.
- `has statement invocation` links SQL statement definition to Call site when supported by pinned source evidence.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Keep all existing specialist shapes and fixture expectations. The existing manifest uses the composed schema and local specialist shapes (compatibility profile). For new canonical extraction, also validate against `software/shapes.ttl` and the software graph integrity query; use only the relevant specialist modules. Do not treat compatibility conformance as canonical completeness.

## New optional integration relationships

| Property and IRI | Domain | Range | Contract |
|---|---|---|---|
| has data access implementation — `urn:uuid:093f044f-166e-5dea-a33b-c10d756d2418` | Data access layer / Repository / Object–relational mapper (ORM) / Database client / Database driver / Migration runner | Software structural element | Identifies a source-defined structural element implementing or realizing a distinct data-access abstraction in the checked context. Reuse the same identity and assert both types when the participants are actually the same element. This relation does not establish a live connection or execution. |
| has statement invocation — `urn:uuid:73744c99-a534-50e8-a29a-9afb7cc8d931` | SQL statement definition | Call site | Identifies a source invocation supported as issuing or dispatching the statement definition in the checked context. Does not assert a runtime statement execution, a successful write, or a uniquely resolved driver implementation. |

Each new property requires a source-supported subject, correctly typed target, and shared `has source evidence` span on the subject. It does not impose a required relationship on older instances.
