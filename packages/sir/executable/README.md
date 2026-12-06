# Narys executable SIR reference contract

The workspace package generates the `0.1.0-draft.4` contract and includes the `0.1.0-draft.3` schema used to read earlier snapshots.

## Installation and verification

Run the checks from the repository root with its pinned Node.js and pnpm versions.

```bash
pnpm install --frozen-lockfile
pnpm --filter @narys/sir verify:inputs
pnpm --filter @narys/sir generate
pnpm --filter @narys/sir typecheck
pnpm --filter @narys/sir test
```

The `verify:inputs` command checks the exact authoritative repository files at `packages/ontology/federation.json`, `packages/sir/ontology-mapping.json`, and `packages/sir/extension-registry.json`. Resolve an input mismatch before regenerating the types and schemas together.

`pnpm --filter @narys/sir test` uses the pinned Ajv and ajv-formats dependencies. For an independent offline check with Python `jsonschema` 4.26.0 installed, run `SIR_TEST_SCHEMA_BACKEND=python-jsonschema pnpm --filter @narys/sir test`. The app uses the Ajv adapter for snapshot validation.

## Package contents

| Path | Purpose |
|---|---|
| `inputs/` | Exact pinned reviewed mappings, extension registry and federation manifest. Copies for reproducibility, not a second semantic authority. |
| `src/compiler.ts` | Foundational predicate binding table; specialist compiler; closed schemas and readonly TypeScript types. |
| `src/identity.ts` | Branded identity allocation, canonical snapshot digest, revision-aware file cache and UTF-8 coordinates. |
| `src/schema-adapter.ts` | Standard schema validation port, Ajv Draft 2020-12 adapter, structured violations. |
| `src/validation.ts` | Graph invariants, mandatory source/ontology admission ports and immutable snapshot aggregate. |
| `src/extraction.ts` | Bounded task-specific fact proposal schemas and policy validation. |
| `src/rdf.ts` | Bidirectional named-triple mapping, registered semantic closure and metadata sidecar. |
| `src/verify-inputs.ts` | Verify reference copies against reviewed authoritative repository files. |
| `generated/` | Generated readonly types, snapshot schema, scoped task/batch schema and examples, canonical bank-account fixture and RDF sidecar. |
| `fixtures/` | Authored bank-account and Fastify fixtures, source bytes and evidence manifests. |
| `tests/` | Golden round trips, standard schema tests and negative cases. |
| `validation-results.json`, `test-results.txt` | Recorded local verification results; production blockers. |

## Deliberate boundaries

The reference codec reads/writes named triples. Its small fixture Turtle reader is test-only. Connect a standards-compliant RDF adapter and the existing pinned SHACL and SPARQL validation runner for production; do not extend the test parser. Reconciliation, provider adapters and source-aware identity/semantic verification remain application services to be integrated with deterministic source analysis. The source reader must serve pre-acquired immutable bytes for the requested repository and revision; never silently read a live working tree. Additional evidence origins require a trusted `verifyEvidenceRevision` callback backed by the acquisition manifest. `sourceRevisionId` remains the primary subject revision; each span references its actual evidence revision. Origin-aware span keys supersede draft.2 keys. There is no backwards-compatibility migration for unpublished reference snapshots.

The specialist registry encodes conditional cardinalities and domain conditions that the full ontology gate must exercise. The generated JSON Schema enforces the closed structural contract and primitive types. The runtime graph validator checks actual classes rather than assuming a possible facet has been established. A supporting context does not create another ordinary association. A qualified contextual finding must use its ontology-backed identity rule.

`SirSnapshot.admit` requires both ontology and source-validation adapters. Test fixtures never pass through production publication; a fixture key or fixture provenance is prohibited there. Do not use the generated example snapshot as extracted production data. Generic `EffectClaim` admission remains blocked until its effect-kind vocabulary is approved. No source truth, evidence or missing gap claims are invented by the reference.

The reference is not a production performance benchmark or production admission certificate. Complete the remaining release gates before starting persistence or canvas integration.

## Federation regression

`pnpm --filter @narys/sir test:federation` independently parses the 38 existing representative/positive ontology graphs using Python 3 and `rdflib` (7.5.0 used locally). It reads the checked-in `packages/ontology` fixtures and reports exact registered-vocabulary round trips, complete-graph failures, and explicit in-memory correction probes. It is not a source-aware admission test. Its transport-only sidecar does not manufacture evidence coordinates or provenance. The assertions encode the reviewed baseline, including known failures; when a fixture is deliberately corrected, update the expected baseline through review. See `../federation-equivalence.md` and `federation-equivalence-results.json`.
