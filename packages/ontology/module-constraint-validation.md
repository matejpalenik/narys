# Module constraint ownership update

**Status: working-draft validation amendment; formal release gates remain open.**

The OWL schema and term identifiers are unchanged. Only SHACL ownership, the associated validation profile, documentation, tests, and SIR catalogue metadata change. The previous OWL ontology version IRIs and authored/composed schema checksums therefore remain valid. The federation manifest now pins the changed shape graphs separately.

## Ownership

15 named shape definitions move or split from Next.js into `software/shapes.ttl`, including 3 shared evidence helpers. The foundation enforces source module identity, static reference fields, resolution fields and target/evidence/continuation invariants. `resolved` requires a located module, never a Next.js application. Usage remains optional; unknown usage is not runtime value usage. The Next.js shapes keep checked-application context, component/client/server and routing semantics. Context-specific constraints apply to explicitly checked resolutions and resolution paths selected by the Next.js specialist.

## Validation profiles

Canonical validation uses authored `software/shapes.ttl` plus the selected authored specialist shape graphs. Do not select `composed-shapes.ttl` or `compatibility-only-shapes.ttl` as runtime extraction context. The existing Next.js validation manifest uses a generated compatibility composition to preserve the old scoped fixture contract (resolved bindings require a checked application and continuations must share it). `shape-composition.json` records its inputs and closure; `shape-dependencies.sha256` pins the inputs. The composition is derived, not a second authority for canonical extraction.

## Executed checks

| Check | Result |
|---|---|
| New standalone generic fixture | Passed local predicate and SPARQL checks; no Next.js classes/properties required. The module dependency graph contains a cycle, but the selected resolution path is acyclic. |
| Nine independent generic negative probes | All detected at the expected focus and shape/constraint. |
| Canonical software + Next.js shape union on the generic fixture | Passed. |
| Checked continuation with missing application and selected path with missing application | Both detected. |
| Original bank-account positive and negative fixtures | Expectations preserved. |
| Original Next.js fixtures, local SHACL Core subset | All seven expectations preserved. |
| Original Next.js fixture named negative shape checks | All 17 expected named focus/shape pairs detected, including the renamed core shape IDs. |
| Original Next.js fixture SPARQL comparison | No new failures in the five previously failing positive fixtures or the one passing positive fixture; the existing `ContextEntry` query yields the same ten local violations before and after the amendment. |
| Existing software/Next.js competency and golden assertions | 21/21 passed. |
| Generated compatibility composition | RDF graph isomorphic to the declared union and shared-root closure. |
| Transferred rules | Every referenced ontology UUID belongs to `software`. |

## Limits and outstanding gates

These checks used RDFLib and an independent predicate checker, not a standards-compliant SHACL engine. In particular, the pre-existing Next.js `ContextEntry` SPARQL rule produced local false/failed expectations on five expected-positive fixtures under the independent checker; the same focus/shape hits occurred on the original baseline. The rule has not been edited as part of this ownership amendment. Verify it with the repository's pinned SHACL toolchain before approving the release. The existing ordinary-file-registration property-level SHACL report assertion and the new violation-query reports have not been executed against a standards-compliant SHACL report. Full SHACL, OWL 2 DL/HermiT and full federation regression validation remain required. See the JSON delta results and initial federation baseline report. No extraction runtime, persisted model or application code is changed.

## Reproduction

Run from the Narys repository root after applying the overlay:

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/software/validation.json --stage 7
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 7
```

Run the remaining federation manifests before releasing the updated federation. The old runtime extraction catalog is deliberately not regenerated here; replacing it is part of the planned SIR rewrite. The current scoped module representation describes static named imports and re-exports, not arbitrary language/module semantics.
