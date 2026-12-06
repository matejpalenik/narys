# Software integration — background_work_and_events

**Current version:** `0.1.0-draft.3`. Previous approved snapshots remain in `validation-reports/`.

## Dependencies

Offline schema composition: `software`. The `schema-dependencies.sha256` file pins the exact authored schema bytes. `composed.ttl` is generated, not a second source of truth.

## Applied changes

- 9 reused term declarations removed; canonical definitions are supplied by `software`. All original term IRIs are preserved.
- `has work operation` links Work definition to Operation when supported by pinned source evidence.
- `has handler callable` links Work handler to Callable when supported by pinned source evidence.
- `has admission call site` links Work admission to Call site when supported by pinned source evidence.
- `has retry behavior` links Retry policy to Behavior element when supported by pinned source evidence.

## Ownership

The [software reuse map](../software/reuse-map.tsv) identifies transferred terms. Any existing local glossary entry for a transferred term is contextual documentation, not a competing definition. Reuse the same instance identity when source identity is established.

## Validation and extraction

Keep all existing specialist shapes and fixture expectations. The existing manifest uses the composed schema and local specialist shapes (compatibility profile). For new canonical extraction, also validate against `software/shapes.ttl` and the software graph integrity query; use only the relevant specialist modules. Do not treat compatibility conformance as canonical completeness.

## New optional integration relationships

| Property and IRI | Domain | Range | Contract |
|---|---|---|---|
| has work operation — `urn:uuid:6cc80a3d-261a-5a4b-86ac-61e14ae2ffcb` | Work definition | Operation | Identifies the source-described operation specified by this work definition when these have distinct identities. If they denote the same source-defined capability, reuse its identity and applicable types. |
| has handler callable — `urn:uuid:bd90b724-95c5-552e-b2b0-20dce59f1db3` | Work handler | Callable | Identifies the callable that implements or serves as the entry to the contextual work handler. Do not infer invocation, dispatch, or runtime execution from this link alone. |
| has admission call site — `urn:uuid:925b4595-34d0-52e6-a716-9ebc724fa7d8` | Work admission | Call site | Identifies the source invocation responsible for recording or scheduling work in the applicable admission path. Does not assert that work was admitted at runtime. |
| has retry behavior — `urn:uuid:a2f6412d-b9a4-5f07-830e-7bc864a06d2f` | Retry policy | Behavior element | Identifies the existing source behavior that implements or enforces the retry policy when source establishes it. A retry policy does not by itself establish a syntactic loop. |

Each new property requires a source-supported subject, correctly typed target, and shared `has source evidence` span on the subject. It does not impose a required relationship on older instances.
