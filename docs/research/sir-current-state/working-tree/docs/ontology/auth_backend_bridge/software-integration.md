# Software integration — auth_backend_bridge

**Current version:** `0.1.0-draft.3`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`, `auth`, `backend`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- Keep the assessed auth call site, selected contextual gate and evidence; the call site and any separately established gate behavior reuse canonical software identities.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Keep all existing specialist shapes and fixture expectations. The existing manifest uses the composed schema and local specialist shapes (compatibility profile). For new canonical extraction, also validate against `software/shapes.ttl` and the software graph integrity query; use only the relevant specialist modules. Do not treat compatibility conformance as canonical completeness.
