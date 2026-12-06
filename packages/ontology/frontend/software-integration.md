# Software integration — frontend

**Current version:** `0.1.0-draft.3`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- 20 reused term declarations removed; canonical definitions are supplied by `software`. All original term IRIs are preserved.
- Web frontend specializes Software application; existing event-handler and request-call-site bindings reuse the canonical callable and call site.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Keep all existing specialist shapes and fixture expectations. The existing manifest uses the composed schema and local specialist shapes (compatibility profile). For new canonical extraction, also validate against `software/shapes.ttl` and the software graph integrity query; use only the relevant specialist modules. Do not treat compatibility conformance as canonical completeness.
