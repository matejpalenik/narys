# Typed projection contract

**Version:** 0.1.0-draft.1  
**Scope:** Projection step 6 — transport DTOs, deterministic identities, strict serialization and reference checks.  
**Dependencies:** SIR draft.3, mapping-registry draft.1, navigation draft.1, relationship-policy draft.1. Exact digests are recorded in `generated/policy-pins.json`.

## Objective

Establish one typed API between the semantic modelling backend and the canvas. The SIR is the sole authority for software facts. The projection service selects and classifies admitted facts; the layout service and React Flow consume the resulting scene. Neither the layout nor the renderer can add semantic relationships.

![Projection contract and application boundary](assets/contract-boundary.svg)

## 1. Authority and implementation boundaries

| Concern | Owner |
|---|---|
| Source facts, contracts, evidence, coverage and canonical identity | SIR |
| Authorization, snapshot admission lookup, pinned context and policy selection | Projection application service |
| Scope selection, supported classifications, representation membership, endpoint ownership, relationship witnesses, bounded omissions | Projection domain |
| Validated transport DTOs | This contract |
| Geometry, placement, dimensions, edge routing | Layout engine |
| Viewport, selection, return frames, drag state, hover, local preferences | Canvas/session layer |

Do not import React Flow, renderer props, arbitrary labels supplied by the extraction agent, or pixel positions into this contract. The `variant` is a registered presentation classification, not a component class name or an ontology change. Renderers resolve variants and assets using the existing mapping registry. Unknown kinds, versions and recipes fail closed. Existing SVG icons remain under `../assets/icons/`; no new computational kinds or icons are introduced.

The generator is the executable source for the DTO schema, using the existing mapping registry and selected SIR vocabulary. Do not separately maintain handwritten TypeScript and JSON Schema alternatives. Re-run generation on an intentional policy change; verify input pins, review generated diffs, bump the version when compatibility changes, and rerun all golden scene tests.

## 2. Request and response

The application service first authorizes the caller to access the workspace and specified immutable snapshot. The workspace/tenant is an authenticated application context, not a caller-controlled assertion inside a projection. Cache and manifest access must also be scoped to that authorization context. Do not resolve an unpinned `latest` revision while rendering a scene or restoring a return frame.

### ProjectionRequest

- `schemaVersion` — transport version.
- `scope` — snapshot ID, explicit canonical anchor or workspace-index inventory, membership lens, perspective, compatible analysis-context selection, ordered route, projection policy version and digest.
- `detail` — overview, detailed or implementation.
- `mode` — membership (no execution-order claims), architecture, or control-flow.
- `budget` — maximum primary/member nodes, total nodes and edges. The agreed default is 24/48/80; validate `maxPrimary <= maxNodes`.
- `expandedNodeIds` — explicit view placement expansion set. Validate scope, eligibility and limits. It is not a list of canonical children.
- `cursor` — optional opaque, authenticated continuation bound to snapshot, scope, context, detail, ordering, mode and budget. A cursor cannot be accepted from another scope.

`contextless` selects only applicable contextless supports under the admission policy; it is not a union of every context. `selected` requires the backend to validate the context IDs and their compatibility. The local fixture reference accepts only an entirely contextless snapshot. Route steps must form a supported ordered route with an anchor-consistent destination and exact relationship/membership support; reference navigation may revisit a canonical subject. Workspace indexes must be validated against a selected repository inventory. The fixture accepts direct record anchors only.

### ProjectionScene

Two top-level discriminated alternatives:

| Kind | Required contents |
|---|---|
| `graph` | Pinned request, scope and scene IDs, source publication status, scope membership, actual coverage/disclosures, typed nodes, semantic ports and typed edges. For control-flow mode include the exact flow inventory. |
| `member-list` | Same pinned metadata, reason, bounded labelled member page, exact known eligible total, continuation if required, and applicable omitted-flow inventory. No graph nodes, ports or edges. |

`sourceStatus` is issued by the server, not trusted as a publication credential from a request. Only an authorized, admitted and sealed snapshot can be served as production `admitted` knowledge. The included reference scenes are `fixture` regardless of their SIR analysisMode. A fixture cannot be promoted merely by changing this value.

All DTO properties are closed. There is no `metadata: Record<string, unknown>`, React Flow `type`, geometry or arbitrary string edge predicate. The two schemas are Draft 2020-12 and have distinct entrypoints. Shape validation is necessary but does not prove semantic correctness.

## 3. Node contract

The generated discriminated `PrimaryNode` union covers **61 eligible canonical record kinds**, grouped into the approved visual kinds. The `BoundaryNode` alternative is a presentation-only alias of a known canonical record. Other record kinds contribute supporting knowledge, relationships and inspector details. The mapping defines conditional eligibility, perspective, scenario restrictions and the proper variant. A registered variant alone is not proof that its facet applies.

| Field | Meaning |
|---|---|
| `identity`, `id` | Primary or alias; deterministic visual placement ID. |
| `kind`, `recordKind`, `variant` | Registered visual kind, concrete SIR record kind and presentation variant. |
| `primaryId` / `canonicalId` | Canonical SIR identity, used for inspection, not replaced by a canvas ID. |
| `label`, `labelBasis` | Source-backed/attributed descriptive name, technical name or registered kind. A descriptive name may be an interpretation; not proof of behaviour. |
| `mode`, `parentNodeId` | Leaf, collapsed or expanded; optional visual placement parent, not a new SIR containment relationship. |
| `represented` | Exact set of canonical software members represented by the placement. |
| `endpointMembers` | Canonical participant set assigned exclusively to this placement for endpoint projection. An expanded container can represent descendants but must not claim endpoints already owned by visible children. |
| `membershipSupportIds`, `contributingRecordIds` | Exact relationship/record identities supporting the placement and additional knowledge. They do not create more primary nodes. |
| `facets`, `roles`, `supportBases` | Admitted, applicable specialist and semantic classifications; retain each role's actual claim basis. Assertion-support bases are not a confidence score or a guarantee of execution. |
| `navigation` | Explicit supported open-focus, expand-inline or follow-reference action. A follow-reference target requires established support. |
| `disclosures` | Explicit reasons for missing knowledge or hidden detail. |

Primary record IDs are unique per logical scope. Placement parent links must be acyclic and respect validated membership; only visible children count as their own endpoint owner. Overlapping represented sets can occur in an expanded container hierarchy, but endpoint membership must be single-valued. A summary is eligible only with exact established group membership. The schema includes canonical `BehaviorGroup` summaries; projection-only group creation and executable summary folding remain disabled until a separate verified recipe exists. `Await` and its nested call are not fused by this reference.

A boundary alias always points at an established canonical subject; distinguish `outside-scope` from `unrepresented-in-scope`. Never manufacture an alias to represent an unresolved invocation. The UI can resolve the actual canonical subject lazily; aliases must not duplicate a currently represented endpoint.

## 4. Edge and port contract

The `Edge` union distinguishes exact control-flow edges from other semantic relationships. The shape of a control-flow edge fixes `derivation` to `direct`. Normal, true/false, case, exception, cleanup and transfer kinds are canonical subtypes, not invented predicates. A control-flow edge references two semantic ports; the ports carry the original canonical endpoint IDs, node IDs, directions, endpoint representation reason and transition ID. Copy guard, case, context and `cleanup` token/kind/boundary exactly from the canonical transition; preserve owner ID and actual support bases.

The complete local incident cut is accounted for by:

```
incident = visible exact transitions ∪ hidden internal transitions ∪ disclosed omitted transitions
```

The sets must be disjoint. A control-flow graph has no budget-omitted mandatory transitions; if they do not fit, return the member-list fallback (or another explicitly permitted, truthful smaller scope). In the fallback, the full incident cut is recorded as omitted because no graph is presented. A collapsed region keeps `internalReachability: not-projected`; do not infer connections between its input and output ports. Never run reachability algorithms on the visual graph.

![Expanded, collapsed and fallback scenes for the same branch](assets/fixture-scenes.svg)

For non-control-flow relationships, `RelationEdge` has a registered family, direction and derivation (direct, derived, aggregated). Each contribution includes its exact original participant pair, scope relation, modality, selected context IDs, qualifier IDs, witness and actual support bases. `RelationWitness` distinguishes:

- An exact association kind/ID from the 83 registered association types.
- An applicable call-site/target-reference binding set and declared/implementation level.
- A registered qualified-finding record and ordered supporting witness.

The contract represents aggregation, but it does not authorize aggregation or a specialist derivation. A production projector must implement the approved edge-policy gates. Aggregate contributions must be compatible in predicate/recipe, direction, modality, context and qualifiers; preserve each original participant pair and witness. Duplicate evidence is not a second invocation. If a valid aggregate exceeds the 128-contribution transport limit, return explicitly bounded compatible groups or fallback, never silently truncate. Transitive flow contraction is not supported by this DTO version. In this reference only the exact CFG scenes and the capability/implementation association specimen are exercised; the schema's other alternatives are reserved for later verified implementations.

The renderer obtains endpoint label/style from the registered semantic family and qualifier, not a new free-text relationship type. A dependency must not become a call, a declaration reference must not become a guaranteed implementation, and persistence-role annotation must not become a proven database write.

## 5. Identity and caching

`ProjectionIdentity` uses canonical sorted object serialization and SHA-256, with type-specific prefixes. These are projection identities, not SIR record identities.

| Identifier | Identity basis |
|---|---|
| `scopeId` | Snapshot, anchor, lens, perspective, context selection, ordered route step kind and endpoints, policy version/digest. Route supporting IDs do not change the route's identity. |
| `sceneId` | Scope identity, detail, mode, budget, normalized expansion set and cursor. This is a deterministic request/cache key, not a content digest of arbitrary scene JSON. |
| Primary node ID | Scope + canonical record ID + primary discriminator. |
| Alias node ID | Scope + canonical target ID + boundary reason. |
| Port ID | Scope + placement + canonical endpoint + direction + original transition ID. |
| Flow edge ID | Scope + original transition + exact source and target port IDs. |
| Relation edge ID | Scope + family, derivation, visual endpoint pair and canonical semantic contribution identities. Support-basis changes alone do not add another relationship. |

Array order for unordered selections is normalized. Ordered route/witness sequences retain their order. Labels, geometry, page offsets, assertion-support order and display style do not change primary placement identity. The same canonical subject may have a different placement ID in a different route or snapshot. Cross-revision reconciliation remains a separate contract.

Scope membership is selected before visible filtering. The layout layer may cache positions keyed by placement IDs and a layout-engine version, not mutate projection records. Return frames retain the pinned request plus presentation state; do not silently rebase a previous scene to another revision. Scene generation must be a deterministic function of the authorized request and immutable model; the fixture selector uses a documented deterministic, deliberately conservative placement policy.

## 6. Bounded sets and uncertainty

`RecordSet` is either an inline unique ID set (maximum 256) or a bounded manifest handle with count and digest of the complete canonical ID set. Canonicalize a manifest as a sorted unique ID array before digesting it. Use a server-generated authorization-scoped handle, bound to snapshot, scope, policy and the relevant subject/field. Revalidate expiry, digest and access on retrieval. This draft specifies the wire shape; manifest creation, signing, paging and resolution are not implemented. Inline reference checks reject manifest mode rather than assume it is verified.

A member page contains canonical IDs, type, label and available supported navigation, plus a total of known eligible members. It never asserts the count of all source constructs. Require a continuation or explicit incomplete result when page size is less than the known eligible total. Production cannot deserialize entire million-record snapshots for these operations; use the approved indexed repository port and bounded manifests. The transport hard ceilings (256 primary, 512 total, 1024 edges; 2048 ports) are provisional safety limits above the UX defaults; use narrower configured limits in deployment. Reject oversize literals or provide an explicit bounded representation/fallback without changing their meaning.

Coverage is supplied as actual canonical `Coverage` entries (subject ID, analysis kind, status, gap IDs). Missing coverage must be presented as unassessed, never complete. A budget omission, view filter, unsupported recipe, excluded context, unresolved target and actual analysis gap are different disclosures. No new SIR analysis gap is created by a display decision. The reference returns actual relevant coverage entries, and treats absent entries as no completeness assertion.

## 7. Inspector handoff

The next phase will define the inspector and evidence DTO. A node is inspected using the authorized snapshot/scope plus primary/alias canonical subject ID; an edge uses its scene/edge ID and exact witness. Resolve `SemanticRoleClaim`, membership/target/transition records and applicable assertion provenance from the pinned SIR. Associations use their exact IDs and corresponding assertion supports; fact provenance uses the canonical subject/predicate/object key. The current DTO includes summaries of applicable support bases, not complete fact-support payloads. Production must preserve exact selected premise keys and applicable supports in the deterministic projection/witness lookup; the inspector must resolve those keys, not guess them from labels. Source revision/origin, file digest, span and excerpt belong in the authorized lazy evidence response. Do not fetch full source excerpts into every graph node.

## 8. Reference scenes and verification

The seven generated JSON scenes in `fixtures/` are deterministic outputs against the pinned bank-account reference SIR, not production-admitted graphs. The fixture selector's overview uses an opaque focus, detailed uses direct members and implementation exposes exact local membership. It is intentionally not the final navigation/UX policy. The complete-body specimen uses an elevated test budget; it is not an appropriate default visual scene. The capabilities specimen displays its focus as a contextual primary anchor and the exposed operation plus the established implementation alias.

| Scene | Output | Nodes | Edges | Flow accounting |
|---|---|---:|---:|---|
| `service-capabilities` | Graph | 3 | 2 | ExposesOperation and ImplementedBy; no CFG claim |
| `skip-expanded` | Graph | 4 | 3 | All three incident transitions visible |
| `skip-collapsed` | Graph | 3 | 2 | Two visible, one opaque internal |
| `cleanup-collapsed` | Graph | 10 | 11 | Eleven visible, two opaque internal; four tokens |
| `save-await` | Graph | 5 | 5 | All five visible; unresolved persistence target |
| `body-exact` | Graph | 86 | 89 | All 89 visible; 178 exact ports |
| `budget-fallback` | Member list | — | — | Two labelled members; all three incident transitions disclosed as omitted |

Tests run locally: 33 reference checks, strict TypeScript compilation, both schema metaschema checks and 31 independent Draft 2020-12 shape cases (14 positive, 17 negative). See `test-results.txt`, `schema-test-results.txt` and `validation-results.json`. The fixture cross-record verifier checks cut partition, scope/identity, witness, qualifier, port, coverage and uncertainty properties; it deliberately rejects contextual inputs, manifests, arbitrary routes and unimplemented inline expansion. It is not an authorization boundary or a full projection validator. The included Ajv adapter targets a standard validator with no coercion/removal/default mutation; it was not run locally because Ajv is not installed. Run the package's schema tests with that dependency in your repository.

From the monorepo root, regenerate or verify the contract.

```sh
pnpm --filter @narys/projection generate
pnpm --filter @narys/projection typecheck
pnpm --filter @narys/projection verify:contract
```

The fixtures are already committed in generated form. To intentionally regenerate them after an approved version change:

```sh
node packages/projection/contract/tests/verify.ts --write-fixtures
```

Do not implement persistence, extraction, new ontology terms or rendering from these reference tests alone. Production still requires context-aware premise selection, verified routing and manifest/paging services, bounded repository reads, admission and authorization, full specialist recipes and aggregation checks, inspector support selection, layout and interaction tests. The next step is the typed inspector/evidence contract, then golden canvas projections and Storybook integration.
