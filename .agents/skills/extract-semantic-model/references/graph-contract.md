# Semantic extraction contract

The formal ontology owns meaning. The runtime transport is a typed, attributed, directed multigraph: node candidates represent domain entities, claim candidates represent qualified relationship occurrences, evidence locates the supporting source, and unresolved observations describe incomplete knowledge. This is a proposed Narys transport format, not a standardized OWL serialization. The canonical ontology is not replaced by this format.

## Artifact boundaries

- `selection.json`: scoped module choices, exact bundle versions/digests, activation evidence and discovery gaps.
- `fragment-<task-id>.json`: one bounded, self-contained result. Its `selectionDigest` is the SHA-256 of the accepted selection artifact bytes. The caller validates and pins that selection before dispatch.
- Echo the caller-supplied `runId`, `taskId`, `attemptId`, `source`, `registryDigest` and `requestDigest` exactly. The selection has its own task identity. Its run, source and registry match extraction. A dependency with a null digest cannot prove that the input stayed unchanged.

Each reference inside an artifact is local to that artifact. Local IDs are not globally meaningful. The importer resolves identities, assigns canonical IDs and retains the mapping from artifact/local ID to stored entity or claim. To refer to a boundary entity in another fragment, include a supported candidate in this fragment; reconciliation merges only identity-compatible candidates. Otherwise record an unresolved observation. This intentionally simple V1 contract avoids dangling cross-fragment references.

If the artifact exceeds the byte budget, deduplicate identical spans and repeated links first. Keep each decisive evidence role, guard, and binding. If it still exceeds the limit, return a valid partial result for coherent paths and record the uncovered seeds so the caller can split the work.

## Records

| Record | Main fields | Invariant |
|---|---|---|
| Entity candidate | local ID, type IRIs, identity scheme/key, module, rule, label, attributes, evidence links | One candidate denotes one referent; types/attributes are authorized by its module contract |
| Claim candidate | local ID, predicate IRI, source/target IDs, occurrence key, module/rule, basis, qualifiers, evidence links | Source and target refer to existing local entities; rule minimum evidence is present |
| Evidence span | local ID, repository-relative path, file SHA-256, start/end UTF-8 bytes | File exists in this snapshot; offsets are zero-based, half-open, nonempty and valid UTF-8 boundaries |
| Evidence link | evidence ID, role, optional JSON Pointer field | Identifies what the span establishes, including a qualifier/attribute when material |
| Unresolved observation | local ID, source ID, predicate/rule, target hint, missing premise/reason, evidence links | No resolved target ID; never imported as a supported edge |
| Dependency | kind, key, digest or null | All consulted inputs that can affect the result, including lookup scopes, source, index, config and module rules |
| Coverage entry | seed ID, module, scope, status, reason | States which part of the task was examined; not a claim of whole-repo completeness |

Use the [schemas](../assets/schemas/) for required field names and JSON types. Attribute, qualifier, identity and occurrence-key objects are intentionally module-extensible; the caller must validate them against the exact module rule/schema, including any typed references inside them. Generic JSON Schema cannot establish semantic validity or reference integrity. No agent-supplied status of `verified` is accepted. A fragment's `complete-for-scope` status describes completion of the bounded investigation, not correctness or exhaustive knowledge of the repository. The backend decides admission and publication.

## Identity and provenance

The registry defines each identity scheme and normalizes its required key components. For example, a source-defined endpoint may require package/application scope plus HTTP method and resolved route pattern; a callable may require package and declaration identity; a database table may require resolved database binding, schema and table identity. A name or file path alone is insufficient in the general case. A raw SCIP symbol is a useful candidate key but may encode package versions, local document scope or unstable names. Distinguish logical identity across snapshots from the source occurrence observed in a snapshot.

Use canonicalized, typed identity keys for reconciliation; never merge based on label similarity alone. The server may hash a normalized key together with the repository ID and scheme version to obtain a deterministic snapshot entity ID. Persist the original key, check hash collisions and detect conflicting identities. Cross-revision identity correspondence must be supported by stable keys or explicit reconciliation; a rename is not automatically a deletion/new entity or identity match. Use conservative unknowns when evidence is missing.

A claim occurrence key distinguishes multiple calls/writes with the same endpoints. Preserve context and qualifiers rather than deduplicating solely on subject/predicate/object. Separate identity of the occurrence from its semantic payload and from revision-specific evidence. Compare both when computing a diff. Do not equate different call sites or guards merely because their visible endpoints coincide. For n-ary relationships, use an ontology-defined relation entity and participant claims when a binary edge with qualifiers is insufficient. If the ontology supports a derived shortcut, retain its derivation and underlying claim IDs; never replace the qualified meaning with an unqualified fact.

## Meaning and evidence

`basis` differentiates `declaration`, `possible-behavior` and `configuration` in this source-only transport. The selected rule supplies exact semantic meaning, including whether the source defines, permits, initiates or schedules an effect. Actual runtime observations and intended architecture are separate datasets with separate provenance, not additional basis values invented by the worker. A README or ADR can explain rationale; it cannot prove the implementation or execution. Attach rationale separately if an approved module supports it; otherwise leave a gap.

Source spans identify exact repository bytes, not generated snippets. Store file digest and canonical offsets; derive human line/column locators and source links in the application. Evidence links carry the role (such as declaration, invocation, target-binding or guard); use the module's actual required role vocabulary. A byte-range check establishes that a span exists, not that it entails the candidate. Verify extraction semantics using rule-specific checkers, source review or calibrated independent review; distinguish checked structural validity from semantic support. Reject or quarantine contradictory/unsupported candidates. Only admitted facts appear as supported in the published graph.

## Backend call recipe

Use this recipe when `backend` is selected and the caller requests a cross-file call. `inputs/project-imports.json` can include `callCandidates` with the written target, names, and pinned byte ranges for `invocation`, `reference`, and `declaration`. Read those ranges under `inputs/source/` and confirm the invocation and its implementation. Use the supplied file hash and half-open byte offsets for each confirmed span. Treat a missing candidate as a coverage gap unless you can establish a binding from other supplied source.

Use `backend` as `moduleId` for all three nodes and both claims. For each node set `ruleId` and the sole `typeIris` entry to the type IRI shown below. Use distinct local IDs and the source occurrence as the identity key.

| Node ID | Type IRI | Attributes | Evidence |
|---|---|---|---|
| `binding` | `urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c` | `{"urn:uuid:09949274-86bf-42c5-bff3-33259bf7a1d4":"implementation"}` | `invocation` |
| `reference` | `urn:uuid:7a751fd7-59e8-423c-9689-ccea9c664d53` | Set `urn:uuid:7d4680cb-9138-4e29-bd37-2a2870846e7a` to the exact `writtenTarget` | `reference` |
| `callable` | `urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16` | `{}` | `declaration` |

For **both** claims set `basis` to `possible-behavior`. Set `ruleId` and `predicateIri` to the same IRI for each row.

| Source | Target | Predicate and rule IRI | Qualifiers | Evidence |
|---|---|---|---|---|
| `binding` | `reference` | `urn:uuid:bd588432-ebdb-4aa7-9093-0991b9f7e080` | `{}` | `reference` |
| `binding` | `callable` | `urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000` | `{"resolutionLevel":"implementation"}` | `invocation` |

Use `urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4` as the evidence link `role` for these nodes and claims. Reuse the same evidence ID for each shared span. Add coverage only for modules selected for the request's `scope.id` and describe the remaining work in `limitations`.

When the request supplies `scope.seedIds`, use those IDs for fragment coverage. The scoped import index lists the seed path for each ID and the written span for entry-point and binding seeds. Keep distinct anchors in one file under their assigned IDs. A dependency can support a finding while another investigation owns that dependency's primary coverage. Keep the assigned seed unresolved when its required binding could not be established.

## Ontology handoff recipe

When `inputs/project-imports.json` contains `onboardingCandidates`, check the cited pinned bytes and the binding that makes each candidate possible. Use the existing ontology predicates below. Preserve the invocation and event binding excerpts for each distinct occurrence, including calls to the same helper. A candidate supplies source locations for the worker to verify. A follow-up can revisit a seed with more of its import context.

| Candidate | Claim module and predicate | Source node and evidence role | Target node and evidence role |
|---|---|---|---|
| Browser request reaches an API | `frontend_backend_bridge`, `urn:uuid:4ae4197e-1f57-47fd-a16b-2acdbd2edad5` | `frontend_backend_bridge`, Receiver assessment `urn:uuid:996b4660-60d7-49b6-b35f-ce30bcadc1a6`, `request` | `backend`, HTTP operation `urn:uuid:b01c6130-7f50-4012-b216-e81f8fb96b74`, `operation` |
| API queues work in SQLite | `backend_sql_bridge`, `urn:uuid:5cb948dd-d0aa-48a1-958d-ccea6e05a11e` | `backend_sql_bridge`, Write claim `urn:uuid:82261fbb-4580-423b-a4d2-f9111b0f271a`, `operation` | `sql_database`, Statement effect `urn:uuid:bcc06fbe-eb77-450d-b318-d354e989505d`, `write-effect` |
| Worker can claim stored work | `background_work_and_events`, `urn:uuid:a060f6fe-8364-4c98-a1a5-44151b025cea` | `background_work_and_events`, Work attempt `urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda`, `claim-update` | `background_work_and_events`, Work item `urn:uuid:b66a5ef5-bd04-4fa3-99c1-b897ff2d2181`, `queued-write` |
| Worker uses a GitHub App credential | `auth`, `urn:uuid:1b6694cf-7877-4d5e-bb38-37022151f553` | `auth`, Credential use binding `urn:uuid:1b394c25-dd22-4708-8c9f-4534c048761b`, `credential-use` | `auth`, Credential `urn:uuid:1b61ca07-23ab-4a25-90fb-06ee33ec4ab5`, `credential-request` |
| Worker reads the accepted Git tree | `background_work_and_events`, `urn:uuid:13d959c2-c7a2-449b-8907-d6ac7d04a313` | `background_work_and_events`, `urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda`, `inventory-invocation` | `background_work_and_events`, `urn:uuid:64c7f9a2-7c64-48dc-89df-53a40ca2246e`, `tree-read` |
| Browser sign-in selects the configured provider | `auth`, `urn:uuid:a263d85b-1d45-4914-87a8-f970abef24ee` | `auth`, `urn:uuid:131d6634-3e23-4352-828c-1bd715845439`, `sign-in` | `auth`, `urn:uuid:791b8d84-aee2-4278-b69e-348ab42b9a7b`, `provider` |
| Workspace request uses the configured session store | `auth`, `urn:uuid:8919f31f-acc7-4cdc-bc54-a298001dea68` | `auth`, `urn:uuid:29d578dd-8bf6-440f-b73d-f890a839f6a2`, `session-lookup` | `auth`, `urn:uuid:40284f7a-9c3a-41bd-af58-8c085a52530f`, `session-storage` |
| Workspace authorization guards the read | `auth`, `urn:uuid:cb730c4d-a38b-4c64-ae25-ae3c3a76ce71` | `auth`, `urn:uuid:62d517ba-dfa4-4dc4-8706-d5e821055e11`, `permission-gate` | `auth`, `urn:uuid:45209650-ad36-4733-ae59-92d6d8cffb41`, `protected-read` |
| Managed session uses its configured provider credential | `auth`, `urn:uuid:1b6694cf-7877-4d5e-bb38-37022151f553` | `auth`, `urn:uuid:1b394c25-dd22-4708-8c9f-4534c048761b`, `managed-invocation` | `auth`, `urn:uuid:1b61ca07-23ab-4a25-90fb-06ee33ec4ab5`, `provider-credential` |
| Worker publishes a sealed checked projection | `background_work_and_events`, `urn:uuid:b4e6c377-1410-47c3-8143-c3911531ee9d` | `background_work_and_events`, `urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda`, `admitted-output` | `background_work_and_events`, `urn:uuid:3895cbc9-3e10-4031-b57e-caab34c26353`, `promotion` |

Use the predicate IRI for the claim's `ruleId`, `possible-behavior` for `basis`, and an empty `qualifiers` object for this recipe. Use the node's type IRI for its `ruleId` and sole `typeIris` member. Link all of the candidate's decisive evidence spans, using the listed role for each one. The worker projects the SQL effect onto the resolved table and the work attempt onto the worker that can claim it. If the context leaves a binding unresolved, preserve the gap. A reused route pattern or table name supplies no binding on its own.

## Checked detail recipe

Use `presentationEvidence` as optional locators for supported detail. The decisive `evidence` array still defines the roles required for the handoff. On a configure-permission claim, cite both `validation-guard` and `validation-rejection` when the guard tests the parsed input used by that invocation and the rejected branch returns before configuration. Keep the two branch paths distinct. For the worker, tie a work claim to the exact dispatch and queue, and distinguish an inventory claim from a lease for a later scan.

For declared SQLite detail, use the selected `sql_database` module. Set `basis` to `declaration`, `qualifiers` to `{}`, the claim `ruleId` and `predicateIri` to the same property IRI, and each node `ruleId` and `typeIris` to its type. Put each decisive span on its endpoint and on the relationship with the source evidence role `urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4`.

| Property | Property IRI | Source type | Target type |
|---|---|---|---|
| Has column | `urn:uuid:44021f5b-4b2b-4b31-bba8-aefb897ddbf1` | Table `urn:uuid:461ce55d-dfc0-49f0-9121-78807f25f264` | Column `urn:uuid:9c28dbba-fc7c-4d2f-8a6f-590af825aa77` |
| Has integrity constraint | `urn:uuid:ea1ca59b-d1cf-4905-b764-65362bfcf898` | Same table type | Integrity constraint `urn:uuid:772efc5c-a15c-46fb-a210-b0bf272d6211` |
| Indexes relation | `urn:uuid:8509c0f7-cddd-4beb-9e04-22eb7ad4b370` | Index `urn:uuid:688e6075-5128-4b85-adc7-c30ad148c9a8` | Same table type |
| Specifies schema change | `urn:uuid:96672eb9-873f-4870-b6cc-adf22a74f5d3` | Migration definition `urn:uuid:d660a36b-a021-4e6b-a76f-f890feca6837` | Schema change `urn:uuid:8eaa85a3-3faf-47b1-9cd9-53c753b0f771` |

Use the bound table declaration and the complete direct Drizzle column, constraint, or index expression as evidence of its shape. An index must name columns from the same table callback. For a migration, cite its tag in the SQLite journal, its exact DDL statement through the last token before the semicolon, and the checked migration runner invocation and entry in the relationship. Connect it to the same resolved database and table evidenced by the storage handoff. Keep strings, comments, unregistered migration files and unresolved database identities outside admitted schema changes.

## Consumer contract

Semantic containment is an ontology relation with its own evidence; distinguish deployment hierarchy, lexical containment, ownership and workflow membership. Define one explicit projection view with an acyclic primary containment forest (or a reviewed handling of multiple parents). Do not require the entire semantic graph to be acyclic. A workflow loop, a call cycle and a database relationship are not display-parent edges. Do not create domain nodes named `Columns` merely to make a collapsible UI group unless the ontology actually defines such an entity; use a derived presentation group instead.

For a view, project each supported claim's endpoints to their visible ancestors according to the approved containment rules. Group only compatible predicates and qualifiers, preserving underlying claim IDs, direction, counts, uncertainty and evidence. A display aggregate is not an ontology assertion. When either side expands, use the same canonical nodes and claims. Do not generate separate graphs for overview, component view and workflow view. Store pan, zoom, layout and expansion preferences separately from semantic facts.

Example: a call from an endpoint to a callable and a write from an operation within that callable to a table are two independently supported claims. The collapsed backend-to-database edge can summarize the write via a justified projection. It does not assert a direct call to the database or that the write executed.

## Structural validation and admission

Validate schemas with a JSON Schema Draft 2020-12 validator, then check unique local IDs, all local references, scope/module membership, selected versions/digests, actual byte spans, selected type and predicate IRIs, rule evidence roles, endpoint compatibility, qualifier schemas, typed references in extension fields and cross-module identity. Validate composed OWL modules offline in registry CI; use SHACL on a defined RDF projection if the registry requires it. Record the entailment regime and mapping; preserve qualified claims and their provenance. Do not assert an unqualified triple for an unresolved claim. Neither JSON Schema, SHACL nor OWL reasoning proves that an extraction is faithful to the source.

Before publication reconcile fragments, resolve conflicts or preserve them as explicit gaps, assess coverage and verify the resulting snapshot. Reject malformed artifacts. A partially covered snapshot may be published only under an explicit caller policy with visible coverage limits. Use immutable reports and exact input digests. The [synthetic transport fixture](../assets/example/README.md) illustrates the result envelope. For semantic tests use the reviewed cases in [evaluation](evaluation.md).

## Endpoint certification

For a candidate with a pinned proof locator, use its exact ontology module and type on each endpoint. Each endpoint links to evidence in its named source or target role. The relationship separately cites its decisive locators with the exact roles in the proof. Reuse an evidence ID only when the independently checked pinned bytes establish each attached role. If a candidate remains unsupported, record its missing binding and evidence without claiming completion.

With structured-coverage-1, use coverage.reasonCode on partial, unexamined, or blocked rows. The allowable codes are unfinished-analysis, tool-budget, output-budget, binding-unproved, unsupported-construct, and input-unavailable. Keep coverage.reason as a factual explanation. Use the same seed ID for continued work and preserve its original path and range.
