# Software integration — nextjs_app_router

**Current version:** `0.1.0-draft.3`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`, `backend`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- 13 reused term declarations removed; canonical definitions are supplied by `software`. All original term IRIs are preserved.
- Retain the existing Route Handler file specialization of Source module and the existing entry-callable and entry-module relationships; neutral module/reference definitions now resolve from software.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Generic module-reference and resolution rules are authored in `software/shapes.ttl`. Next.js owns application-context, client/server, component and routing constraints. Canonical validation combines the foundational and selected specialist authored shape graphs. The local Next.js validation manifest uses generated `composed-shapes.ttl` for the scoped historical fixtures; it includes only the applicable shared module rules and legacy-only checks. Never load the compatibility composition as a second authoritative set of rules. See [module constraint ownership update](../module-constraint-validation.md) for reproduction and validation status.
