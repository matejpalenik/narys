# Software integration — auth

**Current version:** `0.1.0-draft.4`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- 9 reused term declarations removed; canonical definitions are supplied by `software`. All original term IRIs are preserved.
- `has gate behavior` links Authorization gate to Behavior element when supported by pinned source evidence.
- `has protected capability` links Protected operation to Operation when supported by pinned source evidence.
- `has authorization guard` links Authorization condition to Guard condition when supported by pinned source evidence.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Keep all existing specialist shapes and fixture expectations. The existing manifest uses the composed schema and local specialist shapes (compatibility profile). For new canonical extraction, also validate against `software/shapes.ttl` and the software graph integrity query; use only the relevant specialist modules. Do not treat compatibility conformance as canonical completeness.

## New optional integration relationships

| Property and IRI | Domain | Range | Contract |
|---|---|---|---|
| has gate behavior — `urn:uuid:e40b64cb-a790-5599-9b91-cfc39f2a86a8` | Authorization gate | Behavior element | Identifies the existing source occurrence or region that realizes the authorization check in the applicable context. Do not equate the contextual gate record with a decision or invocation. |
| has protected capability — `urn:uuid:96560f20-6553-5b48-af1c-5c934207bb80` | Protected operation | Operation | Identifies the canonical operation subject to the contextual authorization assessment. Does not imply that all contexts for the operation have the same authorization gate. |
| has authorization guard — `urn:uuid:f092c943-0901-5636-b9f8-797be2853862` | Authorization condition | Guard condition | Identifies a corresponding source control predicate when its role in the authorization condition is established. Does not equate all authorization conditions with generic control-flow guards. |

Each new property requires a source-supported subject, correctly typed target, and shared `has source evidence` span on the subject. It does not impose a required relationship on older instances.
