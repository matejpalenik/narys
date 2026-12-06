# Narys — executable SIR contract

Version: `0.1.0-draft.3`  
Status: executable reference for production implementation and review; not a published production schema.

## 1. Objective

Define the smallest complete, closed software representation that preserves the meaning of the ontology federation, admits only supported facts, and can be verified independently of the extractor and canvas. Each canonical SIR snapshot describes exactly one repository revision. A second interpretation of the same revision is a second immutable snapshot. The application selects an active snapshot explicitly.

### First principles

1. A software referent and a classification of that referent are different things. Identity must not change when compatible classifications are established.
2. A source occurrence, its referenced target, contextual binding and semantic interpretation are different facts. Do not collapse them into one edge.
3. An accepted snapshot must be reproducible given its bytes and ontology pins. A successful JSON parse is not graph integrity or evidence of source truth.
4. A partial model can be valid. A positive fact must satisfy all applicable constraints even in a partial model. Missing extraction is not negation.
5. The canonical representation must remain independent of agent output, persistence, framework conventions and presentation.

## 2. Authority and generation

The ordered contracts are the authored `packages/ontology/` federation, `sir-record-catalogue.md`, `ontology-mapping.json` following the module-constraint amendment, `extension-contract.md` and `extension-registry.json`. They are the semantic inputs; this document specifies the wire and admission policies. No RDF vocabulary changes are required.

Generate the TypeScript serialization types and Draft 2020-12 JSON Schema together from an explicit foundational binding table and the reviewed specialist registry. Reject unknown or duplicate terms at generation time. The reference compiler checks the federation and core mapping digests before compiling. Its copied inputs are exact pinned bytes for reproducibility, not a second ontology authority. Production CI must check them against the repository's authoritative files or read those files directly.

| Generated contract | Count |
|---|---:|
| Registered ontology classes | 154 |
| Foundational + specialist properties | 80 + 240 |
| Concrete foundational primary records | 46 |
| Specialist primary record variants | 94 |
| Typed facets (including record-or-facet classifications) | 16 |
| Typed associations | 83 |
| Specialist literal / intrinsic reference / association predicates | 72 / 95 / 73 |

The five core abstract class families and the SemanticRole vocabulary class are not primary records. Eight facet-only specialist classes are represented by their concrete core primary plus classification. Eight further classes support either primary or facet subject to the reviewed identity policies. A predicate has one normative storage representation. `EffectClaim` remains a record variant, but admission is deliberately disabled until a reviewed effect-kind vocabulary exists. Domain-specific SQL statement effects and qualified bridge records are unaffected.

## 3. Snapshot envelope and domain boundary

```mermaid
flowchart TD
  O[Reviewed ontology mappings] --> G[Contract compiler]
  G --> T[Readonly TypeScript unions]
  G --> J[JSON Schema]
  C[Deterministic facts and bounded proposals] --> R[Reconciliation]
  R --> V[Shape and graph admission]
  T --> V
  J --> V
  V --> E[Pinned ontology and source admission]
  E --> S[Immutable SIR snapshot]
  S --> P[Independent projections]
```

| Envelope member | Contract |
|---|---|
| `schemaVersion`, `snapshotId` | Version and content-derived snapshot identity. Changing accepted content creates a different snapshot. |
| `sourceRevisionId` | Refers to the primary repository revision, authoritative for snapshot scope and software identity allocation. Additional SourceRevision records may pin authorized evidence origins (for example an installed package). |
| `analysisMode` | Repository-static or explicitly source-described scenario. Static extraction cannot assert observed execution. |
| `ontology` | Exact federation manifest, core mapping and extension-registry SHA-256 pins; selected modules are dependency-closed. |
| `records` | Closed discriminated record union. The wire is an array; the admitted aggregate indexes it by ID. |
| `associations` | Closed discriminated relationship union. Not a generic graph edge type. |
| `contexts` | Registered kinds of compiler configuration, application resolution, domain context or scenario; separate from source evidence. |
| `coverage` | One status per subject and analysis scope; partial scopes cite AnalysisGap records. Complete scopes cannot have gaps. |
| `provenance` | Producer runs and fact/association-specific support metadata. References normalized facts; does not create an alternate graph. |

Each wire record is an immutable serialization value. The `SirSnapshot` aggregate constructs a private record index after admission and exposes only readonly data. No constructor accepts arbitrary `Record<string, unknown>` as a published graph. Internal raw JSON is untrusted until checked. Domain entities/value objects and domain services must not depend on ORM models, UI state or a particular LLM API.

### Record structure

- `id`, primary `kind`, trusted `identity`, and `evidenceIds` are common. `descriptiveName`, `writtenExpression` and `contextId` appear only with supported meaning. Descriptions never establish identity or source behavior.
- Core fields follow the explicit foundational catalogue. Placement is a discriminated root/child value; cleanup contains boundary, completion kind and token. No reverse containment array is stored.
- `facets` is present only on a compatible primary and contains exact registered classification discriminators and evidence. A facet has no independent ID. Infer superclass membership rather than duplicate it.
- `extensions` is a closed object of module-qualified, explicitly generated field keys. The values use typed sets of literals or record IDs. Generate an allowed field surface for each primary that includes its potentially compatible facets, then validate actual class membership at runtime. No arbitrary metadata or predicate map is admitted.
- Preserve role-specific evidence properties. The generic evidence view follows only actual subproperty axioms. Do not duplicate the generic assertion when derived from a more specific one.
- Association values have `kind`, `id`, `sourceId`, and `targetId`. The ID identifies the predicate and endpoints, independent of supporting context. Each association has exactly one provenance entry. Assertion provenance (both facts and associations) has a nonempty `supports` set with `runId`, optional `contextId`, `basis` and `evidenceIds` per support. Merge evidence for the same run/context/basis. Keep different contexts or bases as distinct supports. A context that changes the meaning of a finding belongs to an explicitly qualified record under its registered identity policy, not a second ordinary association. Subject and target type ranges are generated, but actual endpoint membership is checked on the accepted graph.

Example: the same dependency identified by two compiler configurations is stored once with two supports. A context-specific binding or effect is a distinct qualified record only when the ontology defines it as a different fact. A generic relationship entailed by a registered specialist relationship is not stored a second time; independent generic evidence may be attached to the entailed triple through fact provenance.

Use the full closed schema for canonical snapshots. Specialist cardinalities, conditional shape constraints and ontology integrity joins remain in the pinned shapes and queries, not a guessed global min/max schema. Set-like fields do not imply evaluation order. The wire uses explicit positive `sourceOrder` where lexical order matters.

### Identity and coordinates

`RecordId<K>`, `AssociationId`, `SnapshotId` and `Sha256` are branded string types. A brand is not a security or existence proof. IDs are allocated by the trusted application, not predicted by an extractor. The reference identity formula is:

- Record: SHA-256 of ordered JSON tuple `(repositoryIdentifier, revisionIdentifier, identity.policy, identity.key)`, prefixed `urn:narys:sir:record:`.
- Association: SHA-256 of `(associationKind, sourceId, targetId)`, prefixed `urn:narys:sir:association:`.
- Snapshot: SHA-256 of canonical JSON for the complete envelope except `snapshotId`, prefixed `urn:narys:sir:snapshot:`. Sort object keys and set elements deterministically. Keep ordering only where encoded as a scalar position.

| Trusted identity policy | Canonical basis |
|---|---|
| Revision | Repository identifier and revision identifier. |
| Source span | Evidence-origin repository and revision, origin-relative path, verified UTF-8 start and end byte boundaries, granularity. |
| Source module | One source module per repository/revision/path. |
| Source declaration / occurrence | Pinned file and lexical/symbol scope plus source occurrence or declaration anchor. For multiple calls on one line use precise positions. |
| Logical boundary | Verified referent/allocation in applicable configuration. Never a display name alone. |
| Contextual finding | Stable participating record IDs and the applicable context/discriminator defined by the registry. Resolution/enrichment does not allocate another identity for the same finding. |
| Synthetic control | Owner, governing construct, point/transition role, source-backed discriminator. |

Additional evidence revisions must be authorized against the trusted acquisition manifest before any source read. Uniqueness is based on the actual repository/revision pair. Verify a span against the bytes from its own referenced origin, never the primary checkout by default. Software record IDs remain scoped to the primary repository revision; the evidence identity key includes the actual evidence origin. SourceModule and module-reference analysis remain scoped to the primary repository in this version. No agent may create or authorize additional evidence origins.

The policies for revision, module and span are executable in the reference. For other identities the key is produced and verified by a trusted allocator against the approved catalogue's identity basis and source/context facts. Production must implement and test the policies, including every qualified specialist kind, before that kind can be published. `fixture` keys are test-only aliases and are prohibited at production admission. Reconciliation, not string equality of names, establishes same referent across compatible classes. Cross-revision continuity is a separate model.

Source spans use one-based inclusive lines and optional one-based inclusive columns with Unicode scalar-value columns. Record UTF-8 offsets as start-inclusive/end-exclusive and verify SHA-256 against actual pinned file bytes. A line-only interval includes the original line terminator where present; preserve missing columns as missing. Do not use JavaScript UTF-16 offsets as UTF-8 byte offsets. Source paths are repository-relative and must not escape the source reader's checkout. The production resolver must verify the repository/revision, not just the hash supplied by the proposed record.

## 4. Admission contract

| Gate | Checks | Authority |
|---|---|---|
| Serialization | Required fields, discriminators, closed objects, values, syntactic ID/range format | Generated Draft 2020-12 schema |
| Graph integrity | Record existence/type, unique IDs, module closure, ownership, containment, selected paths/resolutions, associations and provenance | Domain validators |
| Ontology | Conditional counts, enums, joins, qualified findings, OWL inheritance and exact SHACL/SPARQL constraints | Pinned ontology federation and authored shapes/queries |
| Source-aware | Real source bytes, lexical identity, source-supported behavior, contextual binding and semantic claims | Trusted source verifier |
| Publication | All gates pass; deep freeze; derive new snapshot ID; no mutation | Aggregate |

The reference implements serialization and substantial generic graph checks, including duplicate/dangling IDs, actual facet compatibility, scoped specialist property endpoints, source-byte verification, one callable root, sibling source order, composition and containment cycles, intra-callable CFG endpoints, guards, branch cases, cleanup tokens, call binding association, group descendants, module-resolution joins, selected trace cycles, coverage and fact provenance. The reference now requires a standard Draft 2020-12 validator at the schema boundary. The included Ajv 8 adapter is the intended Node implementation; it has no permissive fallback. The production integration must use the pinned ontology validation runner. Graph checks do not replace source analysis or conditional SHACL. Production publication fails closed when any required adapter is absent or reports violations.

Use the original `software` module's generic module-reference constraints independently of Next.js. The specialist extension adds checked-application semantics only where applicable. Do not certify a facet that happens to pass shape validation without source-supported identity reconciliation.

## 5. Bounded extraction contract

The extractor is a producer of **proposals**, never a writer of canonical records. The application supplies a trusted task: ontology pins, dependency-closed modules, existing local handles, bounded new-record slots with trusted identity anchors, evidence handles, context handles and exact allowed class and property terms. Generate a task-specific strict JSON Schema. Do not give an LLM the entire federation for each task.

Each output is identified by the original task ID and contains a bounded array of discriminated proposals: `proposeRecord`, `attachFacet`, `assertLiteral`, `assertReference`, `assertVocabulary`, `assertAssociation` or `withhold`. Every variant has closed fields, exact per-task discriminators, bounded evidence handles and an explicitly nullable authorized context handle. The runtime verifies that referenced handles exist, actual classes admit the proposed facts, the slots and anchors are authorized and duplicate proposals for the same assertion and context are rejected. The same classification may receive independent support from another context. The schema contains no canonical ID allocation and permits no unknown properties. Provider-specific structured-output adapters may compile the provider-supported subset; the full generated schema and graph gates remain authoritative at the boundary.

Keep deterministic source identities and source facts authoritative. The semantic producer may propose only permitted domain facts, classifications, qualified records and gaps; it cannot establish SourceRevision/SourceSpan or replace deterministic source coordinates. Reconcile all contributions against the trusted index, merge evidence for identical facts, allocate canonical IDs, then apply admission. If evidence is insufficient to satisfy a required field, withhold the candidate record and create or update an AnalysisGap on its supported subject. Reconciliation is an application service, not an LLM task or a permissive graph merge.

An executable example task adds an HTTP facet to an existing Operation, a request-input facet to an existing OperationInput, a method field and the specialist HTTP-input association. The generic association is derived, not stored a second time. This example output is a fragment; the complete operation still needs all authored shape requirements before publication.

## 6. RDF codec

The codec has two directions over named RDF triples. An RDF syntax adapter parses/serializes Turtle (or another standard RDF syntax); do not implement a production Turtle parser in the SIR domain. The mapping is total over registered terms:

| SIR | RDF |
|---|---|
| Primary kind / facet | Registered class IRI. Omit a redundant inherited assertion. |
| Core field or extension reference | Registered predicate and typed literal or identified target. |
| Typed association | Exact predicate triple, retaining specialist predicate. |
| Placement, control points, protected/catch/finally | Direction-correct derived triples. |
| Role classification | Registered ontology individual IRI, not a source record. |

Export the ontology fact graph plus a separate versioned SIR sidecar for non-ontology metadata: identity keys, context, evidence attribution for facets and associations, source digests/byte intervals, coverage and analysis provenance. The sidecar is not a second authoritative graph; each association identity must match a triple in the fact graph, and each fact provenance entry must identify an asserted or formally derived fact. Independent support for an entailed generic relationship is retained in fact provenance, not another canonical association. Each direct association uses its own single association provenance entry. Do not invent ontology predicates for application metadata.

Import checks registered class/predicate/datatype membership, chooses the approved primary/classification combination, reconstructs the explicit wire fields and associations and rejects missing or conflicting metadata. Importing bare RDF cannot invent byte offsets, IDs, context or provenance. Use a trusted source-aware fixture or migration adapter. The round-trip comparison is over registered named-class inheritance and subproperty closure, with bijective fixture IRI remapping where required; this is not a general OWL reasoner, blank-node equivalence algorithm, or claim of SHACL conformance.

## 7. Verification and release gates

| Check | Result |
|---|---|
| Input pins | All three copied inputs match the reviewed federation/mapping/registry archives. Run `npm run verify:inputs` after overlaying the package. |
| Contract compiler | 154 classes, 320 predicates, 140 primary record variants, 16 facet variants, 83 associations. |
| Golden fixtures | Bank account: 320 records, 14 associations, 1,974 asserted triples. Fastify: 74 records, 27 associations, 360 asserted triples. The two unplaced Fastify call sites remain withheld by the stricter SIR coverage policy. |
| Schema and regression tests | See `executable/validation-results.json` and `executable/test-results.txt` for exact current-run results and environment. |

Production release gates remain: Node 24 / pinned dependency installation and Ajv execution; full pinned SHACL/SPARQL and OWL checks; production source-aware identity and semantic verification; trusted reconciliation of extraction contributions; remaining specialist fixture equivalence and negative tests; provider-specific structured-output compatibility; and cross-revision continuity. The independent Python `jsonschema` test harness is a standards-based test-only adapter, not a production dependency or fallback. Do not waive any production gate.

### Wire compatibility

This version intentionally changes association identity, assertion provenance and extraction proposal context fields from the two draft.1 packages. Regenerate fixtures and discard draft.1 snapshots; do not migrate unused draft data or maintain a second canonical format. Ontology UUIDs and the reviewed registry are unchanged. The source reader now takes repository, revision and path, and must be backed by pre-acquired pinned source. A per-admission cache copies the file bytes, decodes UTF-8 once and caches the file digest and line offsets. Schema validation, domain checks, ontology adapters and source adapters observe the same frozen clone. Validation reports use structured `code`, `subject` and `detail` fields.

## 8. Next implementation boundary

Implement the SIR as a domain boundary in Narys using `implementation-brief.md`. Replace the semantic modelling bounded context when the implementation slice is ready; any temporary branch-level isolation must not become a permanent dual representation. Do not introduce permanent dual authority or a compatibility graph. Stop before changing database persistence, extraction orchestration or the canvas. Once admission and equivalence pass, the canonical serialization is the input to those later slices.
