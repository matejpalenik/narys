# ADR-0032 — Separate projection policy and implementation identity

## Status

**Accepted** on December 11, 2026 for the engineering standards refactor.

## Context

SPEC-042 requires equivalent projection inputs and policy to produce stable
identities and ordering. SPEC-043 requires saved scopes to use their exact
snapshot and policy or disclose that the view is unavailable. The draft.3
policy digest originally included hashes of the TypeScript implementation.
Changing private members would change the digest and invalidate saved requests
even if their outputs stayed identical.

## Decision

Keep the published draft.3 policy digest and wire schema. The original pin
manifest records the inputs that established that identity. The generator checks
the published schema and the declarative inputs to the policy.

Generate a separate implementation provenance manifest. It records hashes of
the current projector, semantic-model source, and scoped contract tooling.
Verification checks these hashes against the candidate. A new implementation
of draft.3 must pass replay of pinned journeys and the equivalence checks for
the affected readers, witnesses, and limits.

A change to the meaning of the policy requires a new policy identity and a
compatibility decision for historical requests. Review the semantic change
before publishing that identity.

## Alternatives considered

- Continue binding policy identity to source bytes. This keeps one exact
  fingerprint but makes saved views unavailable after implementation-only changes.
- Regenerate the draft.3 digest and retire the original digest. This would require
  users to reopen affected views and would change their saved-view behavior.

## Consequences

The application can replay draft.3 requests with the original digest after a
verified refactor. The implementation manifest changes with the source, so a
reviewer can still identify the exact tested code. Compatibility depends on
review and independent behavior checks across the supported readers.

## References

- [Scoped projection amendment](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#10-scoped-semantic-projection-amendment)
- [ADR-0026 — Use a bounded semantic reader for projection](adr-0026-bounded-semantic-reader.md)
- [Scoped policy generator](../../packages/projection/contract/scoped/generate.mjs)
