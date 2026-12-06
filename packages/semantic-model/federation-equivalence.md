# SIR federation equivalence — draft.3

## Objective and scope

Verify the reviewed ontology-to-SIR mapping against the existing federation and detect contract omissions before persistence design. Inputs are the exact integrated federation, the module-constraint amendment, the approved extension registry and the consolidated draft.2 executable package. `verify:inputs` confirmed all three authoritative input files match the pinned copies. No ontology definitions or source fixtures were changed. No new extraction or model execution was performed.

## Method

- Independently parse all 36 top-level `fixtures/representative/*.ttl` graphs across the nine specialist and bridge ontologies, plus the foundational bank-account and valid generic module-reference graphs. Exclude assembly parts and the general negative-shape fixture suites from this transport corpus.
- Round-trip the entire asserted graph through the actual SIR RDF codec. Repeat the test against registered predicates only, explicitly report every omitted predicate, and compare the emitted triples exactly and under registered subclass/subproperty closure. Source evidence offsets, source acquisition authorization and producer provenance are not manufactured for transport-only tests. The test sidecar deliberately is not an admissible snapshot.
- Preserve the original graphs. Run a separately identified in-memory diagnostic that substitutes the correct caller predicate in the two legacy frontend bridge graphs.
- Run the full executable contract regression suite, including four added tests for independently pinned evidence origins. The existing bank-account and Fastify tests exercise their authored bytes and stronger validation boundary; the 38-graph transport suite does not establish source truth or canonical admission.

## Results

| Module | Graphs | Complete RDF round trips | Exact registered-predicate round trips |
|---|---:|---:|---:|
| software | 2 | 2 | 2 |
| backend | 4 | 4 | 4 |
| frontend | 3 | 0 | 3 |
| sql_database | 4 | 3 | 4 |
| auth | 4 | 0 | 4 |
| background_work_and_events | 5 | 0 | 4 |
| nextjs_app_router | 4 | 0 | 4 |
| backend_sql_bridge | 4 | 4 | 4 |
| frontend_backend_bridge | 5 | 0 | 3 |
| auth_backend_bridge | 3 | 0 | 3 |
| Total | 38 | 13 | 35 |

10,109 asserted RDF triples examined; 9,869 use registered predicates (including rdf:type). All 9,558 registered assertions in the 35 passing graphs are preserved exactly. Two additional graphs (285 registered assertions) pass after the separate caller-predicate correction probe. The remaining graph is an authored refusal control, not a fully typed software graph. The 240 non-registered assertions are 238 rdfs:label statements and 2 owl:differentFrom statements. Full, unchanged RDF equivalence is not established for all 38 graphs.

The full executable test suite passed 24/24 in one run. Strict TypeScript compilation, regeneration and pin checks passed in the available Node 22.16.0 / TS 5.8.3 environment. The schema adapter was independently exercised with Python jsonschema 4.26.0, not the intended Ajv/Node 24 dependency environment. Per-graph hashes and results are in `executable/federation-equivalence-results.json`; the test output is in `executable/test-results.txt`.

## Findings and disposition

### F1 — External evidence origins (corrected in executable draft.3)

`packages/ontology/auth/fixtures/representative/narys-complete.ttl`, `narys-declarations.ttl` and `narys-partial.ttl` describe the Narys Git revision plus the immutable installed Better Auth release (`npm:better-auth`, version 1.7.29, integrity SHA-512 recorded in `source-evidence.json`). In the complete graph, `oauthCallback` and `sessionCreation` source spans refer to that package revision. Draft.2 required exactly one SourceRevision record and verified all spans against that revision. This rejects legitimate third-party source evidence and cannot distinguish equal path/range pairs from different sources.

Decision: preserve one **primary repository revision** per snapshot and permit additional independently authorized immutable evidence origins. `sourceRevisionId` remains the primary subject revision; `SourceSpan.revisionId` identifies the actual evidence origin. The application must establish additional origins from a trusted acquisition manifest; an agent cannot allocate or authorize them. Origin repository and revision are part of the span identity key. Verify each file against the correct pinned source reader; never substitute same-path primary bytes. Reject duplicate origin identities and unauthorized origins before reading their files. The snapshot still scopes all canonical record IDs to its primary revision. Module declarations and module-resolution analysis remain primary-repository scoped in this draft; dependency code may supply supporting evidence but is not yet a second onboarded model.

The existing ontology vocabulary already expresses this distinction, so no OWL term changes were needed. The executable change is versioned as draft.3; draft.2 span keys are superseded. No compatibility migration is needed for unpublished reference snapshots. The reference implements the validation port and per-origin cache; the actual acquisition-manifest authorization adapter remains application work. Four synthetic tests establish separate identities for equal coordinates, unauthorized-origin rejection without an external read, incorrect-origin byte rejection, and duplicate-origin rejection. They do not prove that the real npm package bytes were acquired or verified.

### F2 — Legacy caller predicate (diagnosed, original fixtures unchanged)

`packages/ontology/frontend_backend_bridge/fixtures/representative/parts/two-app-frontend.ttl` and its assembled `two-app.ttl` / `two-app-unresolved.ttl` use `is in callable` (urn:uuid:8b058da5-37fe-4de2-83dd-e72fddb888e9) on `sx:fetch-call`, a CallSite. That property has domain BehaviorPath. The correct property is `has call site caller` (urn:uuid:0ef5db93-f227-4a16-9ee0-595cbd82af9c). Replacing the predicate in memory makes both graphs round-trip exactly over registered predicates. Update the authored part and regenerate its assemblies in a reviewed fixture-maintenance change; rerun the pinned competency and ontology validators. The fixture still lacks information required for strict SIR placement and written-reference admission. Do not invent it.

### F3 — Refusal control is not a canonical graph (preserve)

`packages/ontology/background_work_and_events/fixtures/representative/narys-refused.ttl` has two untyped subjects, `deniedPath` and `conflictPath`, each with labels and evidence. The existing competency query checks that these authored refusal controls have no new admission. They are not fully typed executable paths and have no established owning callable. Preserve this negative control and its query. Do not assign arbitrary classes or publish the graph as a canonical snapshot. A future source-backed model of refusal paths can be authored against the approved behavior/claim vocabulary.

### F4 — Legacy RDF vocabulary outside the SIR mapping (preserve, migrate explicitly)

The 238 rdfs:label assertions are legacy annotations; the SIR has an existing `descriptiveName` field mapped to the approved `has descriptive name` property. A reviewed migration may map equivalent unambiguous labels to that field while preserving original RDF fixtures and expected query results. Do not add a generic metadata bag or silently discard conflicting labels. The 2 owl:differentFrom assertions in `sql_database/fixtures/representative/sqlite.ttl` distinguish first/second statement executions and results. These are explicit semantic distinctness assertions, not display annotations. Keep the original scenario fixture. Do not assume RDF unique-name semantics or discard these assertions in a full-equivalence claim. The production static model does not assert runtime executions; a future scenario-analysis migration must preserve their distinctness explicitly.

### F5 — Legacy source coverage (not changed)

The SQL representative graphs contain no SourceRevision/SourceSpan instances. The three Narys auth fixtures cite a dependency release whose actual full source bytes were not included in the audited fixture material. The frontend/backend Narys bridge graph has two revision nodes identifying the same repository and commit; a real canonical assembler must reconcile them to one origin. Some other fixtures require historical Git bytes. These graphs remain useful ontology competency and transport fixtures. They are not automatically valid SIR snapshots. The strict SIR boundary requires real pinned evidence and coverage, not invented metadata or a relaxed validator.

## Release gates and next design step

Full standards-compliant SHACL and OWL reasoning, legacy fixture migration where necessary, actual production source acquisition/verification, reconciliation and pinned Ajv integration remain outstanding. Generic EffectClaim admission is still blocked pending its controlled vocabulary. These are implementation and release gates; they need not prevent designing the physical persistence model against the corrected single-primary-revision, multi-origin-evidence contract. Do not represent the current contract as a production-certified release.

Run the checks from the repository root with the pinned Node.js and pnpm versions, Python 3, and rdflib 7.5.0.

```sh
pnpm --filter @narys/semantic-model verify:inputs
pnpm --filter @narys/semantic-model generate
pnpm --filter @narys/semantic-model typecheck
pnpm --filter @narys/semantic-model test
pnpm --filter @narys/semantic-model test:federation
```

Use the explicit independent schema test backend only in offline test environments. See `README.md` and `validation-results.json` for the actual local commands. The federation regression asserts the reviewed baseline, not a blanket success; changes to fixture counts, facts or expected failures require review. No Narys application, database, canvas or extraction pipeline code was modified.
