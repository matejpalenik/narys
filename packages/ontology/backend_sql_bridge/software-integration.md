# Software integration — backend_sql_bridge

**Current version:** `0.1.0-draft.3`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`, `backend`, `sql_database`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- Keep the existing Write claim identity and handoff/effect evidence. No generic duplicate effect claim or write assertion is introduced. Use the same canonical call site as the source handoff.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Keep all existing specialist shapes and fixture expectations. The existing manifest uses the composed schema and local specialist shapes (compatibility profile). For new canonical extraction, also validate against `software/shapes.ttl` and the software graph integrity query; use only the relevant specialist modules. Do not treat compatibility conformance as canonical completeness.
