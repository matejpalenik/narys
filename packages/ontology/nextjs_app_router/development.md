# Ontology development record for the Next.js App Router extension

- Record format: 1
- Ontology slug: `nextjs_app_router`
- Owner: Narys product owner for scope and approval. Module maintainer open.
- Working directory: `packages/ontology/nextjs_app_router/`
- Current stage: 7
- Next action: Run the integrated release validation and review the software migration.
- Release: `0.1.0-draft.3` — software integration draft; previous approvals below are historical. Revalidation pending.

## Current checkpoints (previous approved snapshot)

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | approved | [Reviewed record](validation-reports/run-Y8lonM/approved-record.txt), SHA-256 `b5d8563e7e95d2a80b07d8ae0acb049cffdb1fa52f4cde52d78d5ce18c306eca`. [Reviewed manifest](validation-reports/run-Y8lonM/approved-manifest.txt), SHA-256 `225366da058d4b01615e240856a214e123ac94836f2c27f033bc41f21fa81a86`. | DEC-003 | CHECK-001 |
| 2 — Reuse | approved | [Reviewed record](validation-reports/run-GuhjgM/approved-record.txt), SHA-256 `f97595cd69b7c0a9bbaa02fb80613e5839f2ae8c7bddfda8e8a7237025a99ea8`. Reviewed manifest and schema pin in DEC-005. | DEC-005 | CHECK-002 |
| 3 — Terms | approved | [Reviewed glossary](validation-reports/run-5TM7Oo/approved-glossary.txt), SHA-256 `c471b665ea15c310fe264f1f85588dcdb5ac9a774d88a55a723f071d4c09aef3`. Reviewed record and pins in DEC-007. | DEC-007 | CHECK-003 |
| 4 — Classes | approved | [Reviewed record](validation-reports/run-85iTwi/approved-record.txt), SHA-256 `1ef7b8a56566e213e32c6da745cbb389db432f337e63fe445e10f99d802e654f`. Class artifacts in DEC-009. | DEC-009 | CHECK-004 |
| 5 — Properties | approved | [Reviewed record](validation-reports/run-qUifCZ/approved-record.txt), SHA-256 `23d9893a2e878f4e48d743baeacbfc583aa7f63b9e40f7cb9aaad36a60e0be25`. Exact relationship artifacts in DEC-011. | DEC-011 | CHECK-005 |
| 6 — Facets | approved | [Reviewed record](validation-reports/run-e27n3E/approved-record.txt), SHA-256 `c4a7c0de1a1dae1a411d1623b467bb9a331e7fd945097d3f224c4a758b29a8df`. Exact approved artifacts in DEC-013. | DEC-013 | CHECK-006 |
| 7 — Instances | approved | [Reviewed record](validation-reports/run-Hant7I/approved-record.txt), SHA-256 `bcf64823da5469eec9580945769f0700d140bac2f6bbd5886635ff0ceb519445`. Exact candidate artifacts in DEC-014. | DEC-015 | CHECK-007 |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Proposed scope |
|---|---|
| Domain | Source-defined boundaries and HTTP route entry points in a Next.js App Router application. Use Narys at Git commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`. Its package manifest pins Next.js `16.4.6`. |
| Purpose and users | Let engineers and coding agents trace why a selected part of the application belongs in a client or server context and where a framework-defined endpoint originates. Narys can use these facts to explain its own application map. |
| Level of abstraction | One application and a selected route or module use at a pinned revision. Follow the relevant entry, imports and re-exports, directive, value export or handler declaration. An execution context belongs to a supported use. One source module can have multiple contexts. |
| In scope | App Router page-to-client component references, client reachability through value imports, mixed client and server uses of a module, and a file-based HTTP registration with one dynamic segment. Keep known source facts when an import or registration cannot be resolved from the checked source. |
| Module boundaries | The existing frontend, backend, and bridge still own browser actions and requests, HTTP operations, and request-to-receiver assessments. The new extension explains the framework-specific facts that support those concepts. The reusable modules stay independent. Step 2 will evaluate exact reuse and dependencies. |
| Deferred | Pages Router, Server Actions, middleware and proxy, caching, full routing precedence and dynamic configuration, bundler output, bundle-size attribution, deployed observations, complete application discovery, and the extractor itself. |
| Evidence and limits | A client entry can contribute to server-generated HTML and later hydrate in the browser. JSX containment and value-import reachability require different evidence. Scope a context claim to a particular use and preserve uncertainty on an unresolved path. The source does not establish that a specific request, render or deployment occurred. |

### Competency questions

| ID | Question and consumer | Scope and information needed | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-023 | Where does the workspace page cross into a client entry? Engineer tracing a server-rendered page into its interactive workspace. | Narys route page, source-visible JSX use, path alias, re-export, and directive. | Return `HomePage` → `ui/index.ts` → `ArchitectureWorkspace` and the directive in `workspace.tsx`. Identify `initialView` as a prop supplied at that use. If the re-export source is withheld, retain the page's written reference and the independently visible directive. Leave their linkage unresolved. | Verify each hop and prop against S02–S05. In the withheld view require the same known occurrences and an empty resolved page-to-entry result. S09–S11. | Yes |
| CQ-024 | Can this file be reached from both client and server paths? Engineer checking where a change to a shared module matters. | Resolve static value imports from the workspace client entry and an App Router Route Handler. Distinguish the page's type-only import. | Return one `view-contract.ts` source identity with two supported uses. The client workspace reads `RevisionSide`. The server `GET` view handler parses with `WorkspaceQuerySchema`. The page's type-only import adds no runtime reachability evidence. | Check both import and value-use spans and the shared file identity. Compare with a small authored control where a value import becomes type-only. Use the root layout passing `children` to `Providers` as a counterexample to deriving a client import path from JSX nesting alone. S03, S05–S07, S09–S11. | Yes |
| CQ-025 | What makes the setup handler a server-side HTTP entry point? Engineer following the existing browser-to-backend setup handoff. | App Router source convention, route file, `[workspaceId]`, the exported method, explicit Node.js runtime, and checked configuration. | Explain the existing `POST /api/workspaces/{workspaceId}/setup` operation with its `route.ts` path and export. Preserve the existing operation identity when answering from the bridge. The page route remains a separate entry. | Verify the declared application, file path, method, parameter and runtime. In a control, retain an ordinary module with a `POST` export outside the route convention and require no registration from that export alone. Verify the operation against the approved bridge fixture. S01, S03, S08, S10, S12. | Yes |

### Interview and decisions

**DEC-001 — Open the Next.js App Router extension.** On 2026-12-01, the user approved the frontend–backend bridge candidate and asked to continue. The frontend record already identifies a small Next.js extension and a separate extractor as follow-on work. Start here with a Step 1 scope proposal using the same pinned Narys example. S01–S02.

**DEC-002 — Proposed scope checkpoint.** Start with three source-backed questions about the App Router boundaries visible in Narys. Cover a direct page-to-client use resolved through a re-export, a shared module with supported uses on both sides, and the framework registration behind the setup request. Cases include incomplete and misleading evidence. Keep the existing module contracts and route identity when composing the views. Scope approval covers the questions and boundaries in this record.

#### Q-001 — Initial App Router scope

- Question — Should the first extension answer CQ-023 through CQ-025 at the level of a selected source-backed use?
- Options — The proposed slice gives engineers a trace from the server page to the client entry and back to the HTTP handler. A wider slice could also explain Server Actions, caching and framework build output, each of which needs different evidence and fixtures.
- Answer — The user replied “Yes, approved, please continue.” DEC-003 records the approval.
- Evidence — S01–S12.

**DEC-003 — Step 1 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to DEC-002. Approval covers the proposed scope, CQ-023 through CQ-025, and the positive, negative, and incomplete evidence cases. The checkpoint table identifies the exact reviewed record and manifest.

## Step 2 — Consider reuse

### Candidate comparison

| Candidate | Meaning and coverage | Proposed reuse |
|---|---|---|
| Approved backend ontology | A route declaration describes the local match and handler designation. A registration binds that declaration to an HTTP application. A method-specific operation has a mounted path and a supported handler binding. The same schema defines source revisions and source spans. CQ-023–CQ-025. S12, S13. | Use the backend IRIs for source evidence and the existing application, route, operation, and callable. Annotate the existing setup registration with its App Router basis. The backend still owns which method and effective path the operation exposes. |
| Approved frontend ontology and frontend–backend bridge | The frontend describes an action and possible outbound request. The bridge assessment names the receiving operation in a supported application context. The same canonical operation already exists in the pinned setup fixture. CQ-025. S01–S02. | Use the two releases in the integrated acceptance case. Follow the bridge's receiver link to the same operation. The extension's own answers can use the backend schema directly. The `Web frontend`, `User interface element` and `Event handler binding` definitions describe browser interaction and have no corresponding role in App Router import resolution. |
| React, Next.js and TypeScript | React places the client boundary on the module dependency graph. A server component can pass server-composed children into a client component. Next.js supplies page, path alias, route handler, and runtime rules. TypeScript erases explicit type-only imports. CQ-023–CQ-025. S09–S11, S14. | Use these as interpretation rules for the pinned framework version. Preserve the written import, its resolved hops when available, the directive, and the particular use they support. Keep the route file and method export as separate evidence for the existing route registration. |
| OMG Knowledge Discovery Metamodel 1.4 | `Imports` describes visibility of names between code items. `SourceRef` associates a model element with its source. KDM delegates identification of imports and targets to the source language. CQ-023–CQ-024. S15. | Use its distinction between an import relation and source traceability as design guidance. The generic `Imports` relation alone cannot establish that the specific use reaches the App Router client graph. Leave KDM interchange and axioms outside the first extension. |
| SCIP v0.10.0 | The protocol records symbols at source ranges with roles such as definition or import. Its import role reports the occurrence. The role itself carries neither the Next.js context nor proof that TypeScript retains the import at runtime. CQ-023–CQ-024. S16. | Treat SCIP as a possible source of candidate symbol locations for a later extractor. Confirm the value or type-only status and the supported boundary using the pinned source. Keep SCIP IDs and tooling outside the ontology's dependency and identity contracts. |
| OpenAPI 3.1.1 | A Paths Object declares URL templates, and its Operation Object describes an API operation. The template describes the interface. The Next.js file and named export supply separate source evidence of registration. CQ-025. S17. | Keep the existing backend path template and operation. An applicable OpenAPI description can corroborate an interface in a later case. App Router recognition still uses the checked file, export and application configuration. |
| PROV-O | `prov:hadPrimarySource` is a provenance relation between entities. Qualified provenance can carry context about a derivation. It gives no repository, revision and line-range contract for this analysis. CQ-023–CQ-025. S18. | Keep the approved `Source revision`, `Source span` and `has source evidence` IRIs. Reference the provenance pattern. Defer any formal PROV-O alignment until a consumer needs it. |

### Pinned Narys inputs

| Role | Approved release and version IRI | Local artifacts and SHA-256 |
|---|---|---|
| Direct schema dependency | Backend DEC-016, `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5` | [OWL](../backend/ontology.ttl) `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56`. [SHACL](../backend/shapes.ttl) `8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b`. |
| Integrated acceptance input | Frontend DEC-016, `urn:uuid:00f35e94-60ed-4e6b-bfcc-a5a8debde21b` | [OWL](../frontend/ontology.ttl) `2c37e2b349c354ecddec8a270d8912b55ef1c6a65f67ddc9370602525f3b5922`. [SHACL](../frontend/shapes.ttl) `d1fd3437566b80d50f94b0d10069ab580b85f4dae5438371c3a37153cbfe6ab9`. |
| Integrated acceptance input | Frontend–backend bridge DEC-015, `urn:uuid:4f6d4c9e-b806-43b1-acd0-2de042df058e` | [OWL](../frontend_backend_bridge/ontology.ttl) `6329424f8650d0b39985d593ed7b26c5c4cd04eab1c00e61fd0c6a4090a2f654`. [SHACL](../frontend_backend_bridge/shapes.ttl) `ac9ab99217fb0eafb0c32b60c7683e3cf8900fd5fdc42749be14d70cce950d63`. |

### Proposed reuse and verification plan

1. **Keep one direct dependency.** Reference backend-owned definitions by their exact IRIs. The extension answers framework questions from those definitions and its own facts. The composed acceptance case adds the frontend and bridge to verify the existing receiver link. Keep dependency direction one-way. Cite external standards as references. The project's Apache 2.0 license covers the internal modules. The proposal copies no external schema or axioms. S01–S02, S12–S13, S19–S20.
2. **Add the missing framework semantics.** Define the smallest vocabulary needed to cite a module use, a resolved or unresolved import and re-export, the client entry and prop at a page use, and the App Router file and export supporting an HTTP registration. Carry independent evidence for each use of a shared module. Preserve observed references when resolution is incomplete. Term definitions, hierarchy, and relationship signatures follow in later steps. S03–S11, S14.
3. **Give the extension a separate identity.** Propose ontology IRI `urn:uuid:b4a493e1-d927-47ff-bd4d-590582baf35c` and first version IRI `urn:uuid:14b92829-0251-4332-9b66-98775837b895` for `0.1.0-draft.1`. Mint stable Narys UUID URNs for extension-owned terms. Record repository, source revision, file and applicable occurrence coordinates for instance matching. Reuse an existing IRI for the same operation when the checked application, registration and method agree. A name or normalized path alone is insufficient. Verify pins again when a dependency or release version changes. S01, S12–S13, S19.
4. **Compose and validate offline.** Use Turtle, OWL 2 DL, SHACL and SPARQL with the existing Node, ROBOT/HermiT and Apache Jena toolchain. Byte-check [the schema dependency](schema-dependencies.sha256) before generating a local backend-plus-extension working ontology. Use the same backend release in the fuller acceptance composition and include its schema once. Apply the source modules' shape sets in their owning scopes. Apply extension shapes to framework evidence and verify the query results on the relevant composition. Keep omitted-link, type-only and out-of-convention controls. Review source support separately from logical and shape validation. S13, S19, S21.

An ordinary module can export a function named `POST`. A supported registration also needs the applicable App Router file convention and application context. In the Narys positive case, the existing receiver assessment already identifies the operation. The extension will add an explanation of the registration while preserving that operation's identity. S01, S08, S10, S12.

**DEC-004 — Proposed reuse checkpoint.** Reuse the backend schema directly. Use the approved frontend and bridge in the integrated fixture. Define only the App Router and source-use semantics required by CQ-023 through CQ-025. Approve the listed dependency versions, namespace plan and offline validation approach at this checkpoint.

#### Q-002 — Dependency boundary

- Question — Should the extension depend directly on the backend's evidence and route definitions while using the frontend and bridge only in the integrated fixture?
- Options — The proposed dependency supports the three approved questions. A direct dependency on all three releases would tie the framework analysis to browser actions and receiver assessments even when examining an isolated page or Route Handler. A generic module-use ontology can be considered when another framework needs the same concepts.
- Answer — The user replied “Yes, approved, please continue.” DEC-005 records the approval.
- Evidence — S01–S21.

**DEC-005 — Step 2 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to DEC-004. The approval covers the direct backend dependency, the frontend and bridge inputs for integration, the extension namespace, and the offline validation plan. The exact [reviewed record](validation-reports/run-GuhjgM/approved-record.txt), [manifest](validation-reports/run-GuhjgM/approved-manifest.txt) and [dependency pin](validation-reports/run-GuhjgM/approved-schema-dependencies.txt) are archived. Their SHA-256 digests are `f97595cd69b7c0a9bbaa02fb80613e5839f2ae8c7bddfda8e8a7237025a99ea8`, `225366da058d4b01615e240856a214e123ac94836f2c27f033bc41f21fa81a86` and `e35061d413b167d7cd4fde50bcf24a157166e65ca4fcd649a0c1ab37cbe48b2b`, respectively. CHECK-002 records the verification and pinned release inputs.

## Step 3 — Enumerate important terms

**DEC-006 — Proposed glossary checkpoint.** The [draft glossary](glossary.md) records 17 local candidate terms with examples, boundaries and links to CQ-023 through CQ-025. Keep the written reference, each supported resolution hop and the use context distinct. A shared module can support both client and server paths. A declared Route Handler supplies evidence for the existing backend registration and operation. The glossary links to the approved source and HTTP vocabulary. The class hierarchy, relationships and facets remain to be decided.

| Artifact | Exact candidate |
|---|---|
| [Glossary](glossary.md) | SHA-256 `c471b665ea15c310fe264f1f85588dcdb5ac9a774d88a55a723f071d4c09aef3` |
| [Validation manifest](validation.json) | Same bytes as the reviewed manifest in DEC-005. |
| [Schema dependency pin](schema-dependencies.sha256) | Same bytes as the reviewed dependency pin in DEC-005. |

#### Q-003 — Context and source vocabulary

- Question — Does the glossary distinguish written references, resolved bindings, and uses in context clearly enough for the three approved questions?
- Options — Use one context label per file, or retain an independently evidenced use for each selected path. Keep the second option so the shared view contract can appear in both contexts under one source identity.
- Answer — The user replied “Yes, approved, please continue.” DEC-007 records the approval.
- Evidence — S03–S11, S14.

**DEC-007 — Step 3 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to DEC-006. The approval covers the glossary and its distinctions between source references, resolution, use context and framework registration evidence. The exact [reviewed record](validation-reports/run-5TM7Oo/approved-record.txt), [glossary](validation-reports/run-5TM7Oo/approved-glossary.txt), [manifest](validation-reports/run-5TM7Oo/approved-manifest.txt) and [dependency pin](validation-reports/run-5TM7Oo/approved-schema-dependencies.txt) are archived. The reviewed record SHA-256 is `c3902c06f2b49457251fca395899b51f34854d501035cb4d1cf8a202faf16649`. CHECK-003 records the verified glossary digest and the source checks.

## Step 4 — Define classes and hierarchy

**DEC-008 — Proposed App Router class model.** The [authored ontology](ontology.ttl) defines ten local classes under the extension identity approved in DEC-005. The [taxonomy](taxonomy.md) maps each class to the approved glossary and the competency questions. `App Router Route Handler file` specializes `Source module`. The remaining classes have the implicit superclass `owl:Thing`. The candidate adds no disjointness or equivalence axioms. Roles, states and evidence remain distinct from class membership.

| Case | Class decision |
|---|---|
| Page-to-client reference · CQ-023 | Preserve the page entry, written import, re-export, component use and supplied prop as source occurrences or roles. A separate resolution finding records what the checked scope establishes. The client entry has its own support from the export and directive. It can remain visible with the page link unresolved. |
| One source module, two uses · CQ-024 | A module has one revision-scoped source identity. The independently evidenced client and server uses are separate instances of `Module use in context`. A type-only import stays a written binding. It contributes no runtime value dependency from that binding. |
| Existing setup operation · CQ-025 | A recognized `route.ts` file is a kind of source module. `Framework registration evidence` explains how the file and method export support the existing backend registration. The operation and handler retain their backend identities. An ordinary module can still have a named `POST` export. |

Use the [pinned backend schema](schema-dependencies.sha256) for compatible evidence and route classes. Build the [offline working ontology](validation-reports/composed-stage-4.ttl) from within the module directory.

```bash
shasum -a 256 -c schema-dependencies.sha256 &&
  robot merge --input ontology.ttl --input ../backend/ontology.ttl \
    --output validation-reports/composed-stage-4.ttl
```

| Artifact | Exact candidate |
|---|---|
| [Authored ontology](ontology.ttl) | SHA-256 `2c1ed07650b5743665fa516f1587821243fac301c2d308c60a8edcef7c341181` |
| [Taxonomy](taxonomy.md) | SHA-256 `73ce67fc7c9905b9ee03f4021e49a9ebae22a0708db4613fdddfb64879b6b69c` |
| [Offline backend composition](validation-reports/composed-stage-4.ttl) | SHA-256 `ba918a75e7d15a58af09c07813f5faa7ab48cd9c362da7dfefcf4fa14c76a58d` |
| [Validation manifest](validation.json) | SHA-256 `0b7d7678596ddc457de3c427939de79076da2d6ef6ec53feade8204b0a89d941` |

Step 5 will define participant and evidence properties for the written references, contextual uses and framework registration evidence. Step 6 will define completeness checks and resolution states.

#### Q-004 — Class boundaries

- Question — Does this class model keep source identities, contextual uses and registration evidence at the right level for the three approved questions?
- Options — The proposed model retains distinct roles and findings around reusable source individuals. A deeper hierarchy could classify client and server modules or resolved and unresolved references as classes. The approved examples need context for each use and evidence scope for each finding.
- Answer — The user replied “Yes, approved, please continue.” DEC-009 records the approval.
- Evidence — S01, S03–S13, S19, S21.

**DEC-009 — Step 4 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to DEC-008. The approval covers the ten classes, the Route Handler file subclass, and the offline backend composition. The reviewed [record](validation-reports/run-85iTwi/approved-record.txt), [ontology](validation-reports/run-85iTwi/approved-ontology.txt), [taxonomy](validation-reports/run-85iTwi/approved-taxonomy.txt), [manifest](validation-reports/run-85iTwi/approved-manifest.txt) and [dependency pin](validation-reports/run-85iTwi/approved-schema-dependencies.txt) are archived. The [approved composition](validation-reports/composed-stage-4.ttl) retains its DEC-008 digest. CHECK-004 records verification.

## Step 5 — Define properties

**DEC-010 — Proposed App Router relationships.** The [relationship contract](relationships.md) defines 20 object properties and 14 literal-valued properties for CQ-023 through CQ-025. It maps the domains and ranges to the approved classes and names the source checks that support each relationship. The class definitions and their hierarchy retain the DEC-009 bytes.

| Case | Relationship decision |
|---|---|
| Page-to-client reference · CQ-023 | Preserve the JSX occurrence and supplied prop, the written reference, and the findings for each binding hop. Publish a resolved client entry when the selected value re-export chain and the directive support it. An unresolved binding can carry a located module and keep the independently supported client entry visible. |
| Shared source module · CQ-024 | Link separate contextual uses to the same module. Each use retains its selected entry and supported value path. Retain the type-only import as a written reference. Rendered children under a provider supply a composition fact with their own evidence. |
| Framework registration · CQ-025 | Link framework evidence to the recognized Route Handler file and the existing backend registration and method-specific operation. Cite configuration and the method export separately. Keep the written dynamic segment and runtime declaration on the file. The receiving operation keeps its bridge identity. |

The ontology retains IRI `urn:uuid:b4a493e1-d927-47ff-bd4d-590582baf35c`. Version `0.1.0-draft.2` uses version IRI `urn:uuid:6c47e864-0721-4e73-9712-2898fc77edb4`. Reproduce the offline composition with the command in DEC-008 and output path `validation-reports/composed-stage-5.ttl`. The [schema pin](schema-dependencies.sha256) and approved taxonomy retain their DEC-009 contents.

The model uses subject and target types, with OWL unions for valid alternatives. The relationship contract supplies admission conditions and evidence requirements. Counts, value sets and closed-world graph checks follow in Step 6. Step 7 verifies exact answers on the pinned cases.

| Artifact | Exact candidate |
|---|---|
| [Authored ontology](ontology.ttl) | SHA-256 `cb2a02088d1edcda175c99975f78dbc22daf22d8181390dc701dbb723bd7e15b` |
| [Relationship contract](relationships.md) | SHA-256 `f0d675da4f2f5dff0274b6ecc8174567ded137330a2646f6586967e3f7cc4614` |
| [Offline backend composition](validation-reports/composed-stage-5.ttl) | SHA-256 `21ae74fbd266ad8b020d95c2f42a6b49e500ef6458783adeccede77406b6a5ea` |
| [Validation manifest](validation.json) | SHA-256 `ae56c5fbeef0cd486ccc352c6256c687e8346a94d76c44505be555c54420601d` |

#### Q-005 — Evidence for navigation links

- Question — Does the relationship contract preserve enough source evidence to follow a supported use and explain an unresolved link?
- Options — The proposed design keeps the written reference and each checked hop, then projects a resolved target when the selected path supports it. A single target edge could be easier to query but would hide the missing hop and the independent context of each use.
- Answer — The user explicitly approved DEC-010 and asked Step 6 to keep unresolved imports valid and exclude type-only bindings from runtime dependencies.
- Evidence — S01, S03–S14, S19, S21.

**DEC-011 — Step 5 approved.** On 2026-12-01, the user replied “Yes, I approve DEC-010. Please continue to Step 6 and define the validation rules, keeping unresolved imports valid and making sure type-only imports don't count as runtime dependencies.” The reviewed [record](validation-reports/run-qUifCZ/approved-record.txt), [ontology](validation-reports/run-qUifCZ/approved-ontology.txt), [relationship contract](validation-reports/run-qUifCZ/approved-relationships.txt), [manifest](validation-reports/run-qUifCZ/approved-manifest.txt), and [dependency pin](validation-reports/run-qUifCZ/approved-schema-dependencies.txt) are archived. The [approved composition](validation-reports/composed-stage-5.ttl) retains its DEC-010 digest. CHECK-005 records verification.

## Step 6 — Define facets

**DEC-012 — Proposed App Router validation rules.** The [constraint contract](constraints.md) and [SHACL shapes](shapes.ttl) define the types, counts, states and cross-record checks for the approved relationships. Apply the shapes to the asserted extension data with its pinned schema and participant facts. The approved OWL model and composition retain their DEC-010 bytes.

| Case | Validation decision |
|---|---|
| Unresolved imports and re-exports · CQ-023 | Preserve the written reference, props and supported source. An explicitly unresolved finding may omit the located module and checked application. A partially resolved path can end at an unresolved hop. Publishing a resolved client entry requires the complete value re-export path and matching directive evidence. |
| Type-only reference and contextual uses · CQ-024 | A type-only binding can be recorded and can resolve at compile time. Every binding selected for a contextual runtime dependency must be resolved and value-bearing. Check the starting entry, selected application and final module. Use one source module identity per repository, revision and file. |
| Route registration · CQ-025 | Require the recognized Route Handler file and method export evidence. Verify that the checked application owns the registration that exposes the existing operation and that its method and source correspond to the checked file. A known file can keep its runtime and dynamic segment with registration unresolved. |

OWL retains the approved type implications. SHACL checks the submitted graph for required facts and contextual consistency. Source review checks the actual directives, alias and export chains, value use and routing configuration. The constraint probes check graph conformance. Step 7 verifies all three exact pinned answers.

| Artifact | Exact candidate |
|---|---|
| Approved OWL model and composition | Exact authored and composed digests in DEC-010 and DEC-011. |
| [Constraint contract](constraints.md) | SHA-256 `6a9bda9d8d3b7778973bd446bbcdbe4f4ad6b11782c795d67dffd211158c2167` |
| [SHACL shapes](shapes.ttl) | SHA-256 `a5d8fa3e14416d3da6fd8d448b9af04c1a3dc9909c24340e5e1b92c1d8383a83` |
| [Validation manifest](validation.json) | SHA-256 `af7ddcb4df4655198702ab37294f1f5a1dd0807bccf70ed60da4e57e0712b9e5`. The stage report pins the probe graphs and query. |

#### Q-006 — Keeping partial evidence valid

- Question — Should these validation rules admit unresolved and type-only records while requiring a fully supported value path for a runtime dependency?
- Answer — The user explicitly approved DEC-012 and requested the pinned fixtures for all three competency questions.
- Evidence — S03–S14, S19, S21.

**DEC-013 — Step 6 approved.** On 2026-12-01, the user replied “Yes, I approve DEC-012. Please continue to Step 7 and build the pinned Narys fixtures. Include the unresolved re-export, type-only import, and ordinary POST export cases, and verify CQ-023 through CQ-025.” The reviewed [record](validation-reports/run-e27n3E/approved-record.txt), [ontology](validation-reports/run-e27n3E/approved-ontology.txt), [shapes](validation-reports/run-e27n3E/approved-shapes.txt), [constraint contract](validation-reports/run-e27n3E/approved-constraints.txt) and [manifest](validation-reports/run-e27n3E/approved-manifest.txt) preserve the reviewed bytes. CHECK-006 records the verified evidence.

## Step 7 — Create instances and verify

**DEC-014 — Proposed App Router release candidate.** Four [representative views](fixtures/representative/source-evidence.json) cover the three approved questions. They use the approved ontology and SHACL shapes. Narys source uses the Git commit in S03–S08. The comparison uses two authored snapshots of one small App Router example. Only the panel source changes between those snapshots.

| Question | Fixture | Expected result |
|---|---|---|
| CQ-023 · Workspace client entry | [Pinned Narys](fixtures/representative/narys.ttl) and [UI re-export withheld](fixtures/representative/narys-re-export-withheld.ttl) | The page's value import resolves through `ui/index.ts` to `ArchitectureWorkspace` and its client directive. Withhold the barrel source and preserve the written import, JSX use, `initialView` expression, and separately evidenced client entry. The checked link becomes unresolved and the graph contains no resolved client edge for the workspace use. |
| CQ-024 · Shared module and type-only binding | The two Narys views and the [value](fixtures/representative/control-value.ttl) and [type-only](fixtures/representative/control-type-only.ttl) controls | Narys uses one `view-contract.ts` identity for the client workspace's `RevisionSide` access and the GET handler's `WorkspaceQuerySchema` parse. The page's `import type` resolves as a type dependency. The layout passes children to `Providers` through composition. In the control, changing the panel's import and use keeps the type resolution and removes the runtime dependency. |
| CQ-025 · Route registration | Pinned Narys composed with the approved frontend–backend bridge, and the [ordinary POST control](fixtures/representative/control-type-only.ttl) | The route file, `[workspaceId]`, the exported `POST`, and the declared `nodejs` runtime explain the operation the bridge already identifies. Both the backend registration and the existing receiver assessment return that same operation IRI. The callable named `POST` in the control's `src/helpers/setup.ts` retains its ordinary module identity and has no route registration. |

The Narys fixture reuses the backend-owned app, setup registration, operation and handler IRIs. It adds the pinned GET view registration to the same application because the shared-module question needs the server entry. The [fixture recipes and source pins](fixtures/representative/source-evidence.json) distinguish the reused setup graph, new GET facts, extension facts and withheld files. The [exact expected answers](fixtures/representative/expected-answers.json) preserve source identities, contexts and evidence. The [verifier](fixtures/representative/verify-instances.mjs) checks the source bytes and scopes, answer sets, reasoner controls and deliberate invalid links.

| Design criterion | Checkpoint assessment |
|---|---|
| Clarity | Keep the written binding, its checked resolution, and the module use separate so a source gap has a precise location. |
| Coherence | The resolved and withheld views use the same known page and component occurrence. A type-only binding remains a valid compile-time dependency in either the pinned or authored case. |
| Extendibility | The extension supplies framework evidence for existing backend terms, which retain their identities when the frontend and bridge participate. |
| Minimal encoding bias | The source graph carries module identity, evidence and context separately from framework spellings and the projected canvas label. |
| Minimal commitment | Each use and registration explanation is limited to checked source. Runtime execution, bundle coverage and automated repository extraction require their own verification. |

**DEC-015 — App Router release candidate approved.** On 2026-12-01, the product owner replied “Yes, I approve DEC-014.” This approves the reviewed ontology version, shapes, offline composition, and representative inputs and checks for CQ-023 through CQ-025. The checkpoint preserves the manifest and the exact pre-approval record.

### Final release checkpoint

| Item | Value |
|---|---|
| Ontology IRI | `urn:uuid:b4a493e1-d927-47ff-bd4d-590582baf35c` |
| Ontology version | `0.1.0-draft.2`, version IRI `urn:uuid:6c47e864-0721-4e73-9712-2898fc77edb4` |
| Formal artifacts | [OWL model](ontology.ttl), [SHACL shapes](shapes.ttl) and [offline composition](validation-reports/composed-stage-5.ttl) at the DEC-013 digests. |
| Representative artifacts | [Fixture source pins](fixtures/representative/source-evidence.json), [expected answers](fixtures/representative/expected-answers.json), [validation manifest](validation.json) and [instance verifier](fixtures/representative/verify-instances.mjs). |
| Exact candidate inputs | [Candidate checksum manifest](validation-reports/run-Hant7I/release-candidate.sha256), SHA-256 `1198e39a21d608bc2ba911f21463ea606e23b6ece5b83bb9839fd9c766bc5539`. Includes fixture source files, participating schemas, queries, reports and the record used by the formal check. |
| Required verification | [Stage 7 validation](validation-reports/run-Hant7I/report.json) and [Exact instance checks](validation-reports/run-Hant7I/instance-check.json). CHECK-007 records the report digests and compiler check. |
| Approval | Approved in DEC-015. See the [reviewed record](validation-reports/run-Hant7I/approved-record.txt). |

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| CHECK-001 | 1 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 1`. Python and `git show` checked pinned source and local references. | Pre-check input digest `932ab42dc5d193802c05c5ec035236204bd55e9e10434506601db79e91caab3b`. | Record structure and input stability passed. Checked three question contracts, 15 local links, 19 source ranges, and the existing setup operation in the approved fixture. Formal ontology and instance checks follow in later steps. | [Stage 1 validation](validation-reports/run-Y8lonM/report.json), SHA-256 `a7b9c63739e8b6c183739f691835f4592c6be8b64be61cd7db8672573978f7ff`. [Source and scope checks](validation-reports/run-Y8lonM/scope-check.json), SHA-256 `edbdb416476d0571b20c9782665af285b5797d85866eb6499be5802317531ec3`. |
| CHECK-002 | 2 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 2`. Python checked released artifacts. Apache Jena `6.3.0` ran two SPARQL probes. | Pre-check input digest `66a62c61bb1aedbf536d4ab068b8c50a5894b67f2b957d4ae709989481ffb807`. The [schema dependency pin](schema-dependencies.sha256) has SHA-256 `e35061d413b167d7cd4fde50bcf24a157166e65ca4fcd649a0c1ab37cbe48b2b`. | Scope and question contracts match the approved snapshot. Verified three release version IRIs, six schema and shape digests, 29 local links, and the backend evidence and route signatures. The existing pinned bridge receiver is the same operation exposed by the backend registration. Formal checks on extension axioms and instances follow with those artifacts. | [Stage 2 validation](validation-reports/run-GuhjgM/report.json), SHA-256 `3285f4923ebc8b440023e05fabc16f5ad13af1b043da4b20aa53fb9bf2eca905`. [Reuse check](validation-reports/run-GuhjgM/reuse-check.json), SHA-256 `27b0e721d3d9d544691c6374008f17eb7e11fa81d06b8d0a7b1e03851fe5ed5d`. |
| CHECK-003 | 3 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 3`. Python and `git show` verified the glossary, approved pins and links. | Pre-check input digest `cd31bfbbf225777003b3b8d75a20095d73a66b74cabd17fa51d9a8f97b0c1c6c`. The glossary digest is in DEC-006. | Record structure and input stability passed. Checked 17 unique terms, coverage of all three questions, 7 worked cases, the reused definitions, 19 pinned source ranges and 39 local links. Formal class and instance checks follow in later steps. | [Stage 3 validation](validation-reports/run-5TM7Oo/report.json), SHA-256 `668ca12aacb53fdc397cd3986c8fce285edf82e5e7560998e0a05dadc9dec6e2`. [Glossary check](validation-reports/run-5TM7Oo/glossary-check.json), SHA-256 `04eee9398bf732be1a46bf4139c17c16e6b6e301ae9a5ca1a6392bad35b657e4`. |
| CHECK-004 | 4 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 4`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS`. Python verified artifacts and inspected the taxonomy. | Pre-check input digest `4af3a95b53a9f132f1ba8e224f91d61d5ab87f7e283f8ef5922ffb5fe22ba628`. Exact candidate digests in DEC-008. Supplemental inputs are in the class report. | RDF parsing, OWL 2 DL and HermiT coherence passed for the authored model, backend composition, and integrated setup fixture. Checked 10 classes, one subclass, all 17 glossary terms and 46 local links. The class witnesses allowed independent uses and distinguished files, evidence and operations. Denying source-module membership for a recognized Route Handler file was inconsistent as expected. The existing setup operation remains queryable through the bridge. New participant links and App Router extraction are outside these checks. | [Stage 4 validation](validation-reports/run-85iTwi/report.json), SHA-256 `a44ffbd81c28efc2586d082594a49abc9f9b1c421a0d12a9963a915b833020f1`. [Class checks](validation-reports/run-85iTwi/class-check.json), SHA-256 `6a303dc8c9f52e4e2252d9bbee2df2da9b2a208848e17f237acf5ccaea0936ca`. [Positive witnesses](validation-reports/run-85iTwi/class-witnesses.ttl) · [Subclass control](validation-reports/run-85iTwi/subclass-negative-probe.ttl). |
| CHECK-005 | 5 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 5`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS`. Python verified exact artifacts and checked SPARQL results. | Pre-check input digest `6e4e8719167aa1b6979219de1e72b0786d16d7e19284890529da67bd7202a994`. Exact candidate digests in DEC-010. The relationship report pins its graphs and queries. | RDF parsing, OWL 2 DL and HermiT coherence passed. Checked 34 signatures and 58 local links. Synthetic probes preserved the written use and prop with the downstream link unresolved, returned both contexts for the shared module, retained a type-only reference, and kept an ordinary POST export separate. HermiT accepted denial of the withheld client link and rejected denial of the asserted link. The integrated setup probe returned the same registered operation as the bridge and verified the runtime declaration at its pinned source line. SHACL and end-to-end App Router extraction are outside this check. | [Stage 5 validation](validation-reports/run-qUifCZ/report.json), SHA-256 `bdfac4c992419456794b4bfcce9bfde17a70a16aa877a8e161018c0767b14bc4`. [Relationship checks](validation-reports/run-qUifCZ/relationship-check.json), SHA-256 `935249443dabace13b51ca914bfb19138d5f2cfd609970efc4e8b5ac7741416b`. |
| CHECK-006 | 6 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 6`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS`. Python checked exact files and supplemental SPARQL results. | Pre-check input digest `2b6688ad2b2508227a24c0f1a4ad73cd2c0e2bc3495f50a01bd41e770deff051`. Candidate digests in DEC-012. The supplemental report pins the scoped inputs and the exact rejection report. | RDF, OWL 2 DL, HermiT and SHACL checks passed. Both conforming probes passed. The invalid probe returned exactly 18 intended findings across 17 focus nodes, including type-only bindings at the first and later runtime hops. Five preservation checks passed, including a resolved type-only binding and an unlocated import. The pinned Narys setup passed the four owning shape scopes. Source extraction and the full pinned answers follow in Step 7. | [Stage 6 validation](validation-reports/run-e27n3E/report.json), SHA-256 `086fcb85aa3a7fb329658ce522513fb5d9506b301e7ecf96fbea28abcf2da9e2`. [Exact findings and scoped validation](validation-reports/run-e27n3E/constraint-scope-check.json), SHA-256 `02fe0db838c065b94ba2cfc98d9427452ab9502cae683a925e912e3bf458b404`. |
| CHECK-007 | 7 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/nextjs_app_router/validation.json --stage 7` and `node packages/ontology/nextjs_app_router/fixtures/representative/verify-instances.mjs`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS`. TypeScript `5.9.3` compiled the two authored controls with the options in the compiler report. | Input digest `c9f154352e83dc3ec6e60467d4c66392f40b07d50a6800ff9f1c8de71efad93c`. [Pre-check record](validation-reports/run-Hant7I/precheck-record.txt) SHA-256 `3e7fbc1ba9a7195da9037b1be20bb32947932391944e3a06e69a8a90e5f43c8d`. The candidate manifest pins all inputs. | RDF, OWL 2 DL, HermiT, SHACL and all ten ASK checks passed. The exact answers matched in four fixture views and in the integrated setup graph. All pinned span sets and source bytes matched. Four owning shape scopes conformed. SHACL rejected an invented client link and a type-only runtime link. Four HermiT witnesses tested missing and asserted relationships. The invalid probe returned 18 findings. Both authored controls compiled. Only the value control emitted the Status import. The fixtures were authored from source. Automated extraction and a running Next.js deployment were outside the check. | [Stage 7 validation](validation-reports/run-Hant7I/report.json), SHA-256 `d68482d09993a810d833502a5f11b026f8e4986200d538f069ec166accb1728d`. [Exact instance checks](validation-reports/run-Hant7I/instance-check.json), SHA-256 `1ccb2d0af0d10dd957f9d847755d7816a6f0a5f36256305e66dd2e1724c83b19`. [TypeScript emit check](validation-reports/run-Hant7I/control-typecheck.json), SHA-256 `00ce70f5b567958ab7b23fd296176a73b4b7de7900a630a5f8ca68b7f4695688`. |

## Source register

All Narys source ranges below refer to commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`.

| ID | Author / owner, title | URL or path | Version / revision and section | Evidence and limitations |
|---|---|---|---|---|
| S01 | Narys, frontend–backend bridge release | [Approved bridge](../frontend_backend_bridge/development.md#final-release-checkpoint) · [Narys joint fixture](../frontend_backend_bridge/fixtures/representative/narys.ttl) | DEC-015, CQ-020, pinned Narys case | The existing operation identity and qualification of the setup handoff. |
| S02 | Narys, framework-agnostic frontend and proposed specialization | [Frontend record](../frontend/development.md#interview-and-decisions) · [App package manifest](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/package.json) | DEC-002 and DEC-016, package L2 and L39–L42 | The follow-on Next.js extension and extractor are separate deliverables. The app pins Next.js 16.4.6. |
| S03 | Narys, App Router entry | [Workspace page](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/page.tsx) | L1–L15, L60–L68 | The page imports the UI module and passes `initialView` and other props at the JSX use. L5 is a type-only import from the view contract. |
| S04 | Narys, import resolution and re-export | [TypeScript configuration](../../../apps/narys/tsconfig.json) · [UI entry module](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/index.ts) | Configuration L14–L15 and L25–L27, re-export L1–L5 | The alias and re-export connect the written import to the named workspace export. |
| S05 | Narys, client entry and shared dependency | [Workspace component](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace.tsx) · [View contract](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/view-contract.ts) | Workspace L1–L15, L20–L34, and L44–L48, contract L8–L10 and L63–L76 | The module has an explicit directive. The workspace uses the `RevisionSide` value declared in the view contract. |
| S06 | Narys, server use of the shared contract | [View route](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/view/route.ts) | L1–L12 and L38–L39 | The Node.js `GET` handler imports and calls `WorkspaceQuerySchema` from the same source module. |
| S07 | Narys, client provider wrapping server-composed children | [Root layout](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/layout.tsx) · [Providers](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/providers.tsx) | Layout L3–L17, provider L1–L14 | The layout supplies `children` to the client provider. The provider does not import the route page. |
| S08 | Narys, framework route declaration | [Setup route](../../../apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts) · [Next.js configuration](../../../apps/narys/next.config.ts) | Route L5 and L11–L20, configuration L6–L18 | The file path, `POST` export, `workspaceId` and explicit runtime support the scoped route answer. The checked Next configuration has no path prefix. |
| S09 | React, `use client` reference | [How the directive marks client code](https://react.dev/reference/rsc/use-client#how-use-client-marks-client-code) | Viewed 2026-12-01 | The directive applies through module dependencies. A file can be used in both contexts. A JSX parent-child relationship alone does not determine the context. |
| S10 | Vercel, App Router component and route conventions | [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [Route Handler file convention](https://nextjs.org/docs/app/api-reference/file-conventions/route) · [Route Segment Config](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/runtime) | Next.js docs v16.4.6, viewed 2026-12-01 | App Router defaults, initial HTML and client hydration, named HTTP exports and dynamic segments, and explicit Node.js runtime. |
| S11 | Vercel, import binding and client directives | [Path aliases](https://nextjs.org/docs/app/getting-started/installation#set-up-absolute-imports-and-module-path-aliases) · [`use client`](https://nextjs.org/docs/app/api-reference/directives/use-client) | Next.js docs v16.4.6, viewed 2026-12-01 | The framework supports the configured path alias and the directive supplies the client boundary. Exact binding still needs application source. |
| S12 | Narys, approved HTTP backend module | [Backend approval](../backend/development.md#final-release-checkpoint) | DEC-016, CQ-013–CQ-016 | The backend owns route registrations, HTTP operations and handler bindings. |

| S13 | Narys, owning schema and scoped composition | [Backend definitions](../backend/ontology.ttl) · [Bridge composition record](../frontend_backend_bridge/development.md#step-2--consider-reuse) | Approved backend DEC-016 and bridge DEC-015 | Canonical route and source evidence declarations. The bridge already composes the pinned schema and validates each shape set in its owning scope. |
| S14 | Microsoft, TypeScript type-only imports and exports | [TypeScript 3.8 reference](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-8.html#type-only-imports-and-export) | Introduced in 3.8, reference inspected 2026-12-01 | Explicit type-only imports and exports are erased from emitted JavaScript. The approved Narys case uses an explicit type-only import. |
| S15 | OMG, Knowledge Discovery Metamodel | [KDM 1.4 specification](https://www.omg.org/spec/KDM/1.4/PDF) | December 2016, §§11.6.1 and 12.26.2 | `SourceRef` and `Imports` are useful structural comparisons. The source-language semantics supply import resolution. |
| S16 | SCIP maintainers, index schema | [SCIP schema](https://github.com/scip-code/scip/blob/1c2b6db7e560d5233c944f36e4ac1377cc6963fc/scip.proto) · [License](https://github.com/scip-code/scip/blob/1c2b6db7e560d5233c944f36e4ac1377cc6963fc/LICENSE) | v0.10.0 at commit `1c2b6db7e560d5233c944f36e4ac1377cc6963fc`, Apache 2.0 | `Occurrence` and `SymbolRole` give index evidence, independent of framework interpretation. |
| S17 | OpenAPI Initiative, OpenAPI Specification | [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html#paths-object) | 3.1.1, §§3.5, 4.8.8 and 4.8.10 | Path and operation contract for API descriptions. It does not resolve a framework dispatch registration or handler by itself. |
| S18 | W3C, PROV-O | [PROV-O Recommendation](https://www.w3.org/TR/2013/REC-prov-o-20130430/#hadPrimarySource) · [Linked Open Vocabularies entry](https://lov.linkeddata.es/dataset/vocabs/prov) | 30 April 2013, primary source and qualified primary source. Registry checked 2026-12-01. | Provenance and qualified derivation. Source span coordinates and answer evidence sufficiency are handled by the Narys models. |
| S19 | W3C, RDF 1.1, OWL 2 and SHACL | [RDF Concepts](https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/#section-dataset) · [OWL Structure](https://www.w3.org/TR/2012/REC-owl2-syntax-20121211/#Imports) · [SHACL validation](https://www.w3.org/TR/2017/REC-shacl-20170720/#validation) | Recommendations of 2014, 2012 and 2017, respectively | Graph scope, ontology versions and semantic imports, and data graph validation. The proposed local composition uses exact schema artifacts. |
| S20 | Narys, project license | [LICENSE](../../../LICENSE) | Apache License 2.0, SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` | License context for reuse within the repository. |
| S21 | Narys, commissioned local ontology tools | [Toolchain record](../sql_database/development.md#local-verification-tools) | Node `v26.10.0`, Apache Jena `6.3.0`, ROBOT `1.9.11`, HermiT and Temurin `25.0.2+10-LTS` | Reuse existing offline syntax, profile, logic, shape and query verification. |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| 2026-12-01 — Propose Next.js App Router scope | Frontend DEC-002 and frontend–backend bridge DEC-015 | Continue from the approved frontend and bridge work. | Record the three candidate questions and source evidence in DEC-002. | Step 1 awaits approval. |
| 2026-12-01 — Approve App Router scope | DEC-002 and CHECK-001 | User approved the scope and requested continuation. | DEC-003 preserves the approved scope and exact artifacts. | Step 1 approved. |
| 2026-12-01 — Propose App Router reuse | DEC-003 | Identify the route, source evidence and framework semantics needed by the approved questions. | DEC-004 pins existing modules and proposes the extension boundary and offline checks. | Step 2 awaits approval. |
| 2026-12-01 — Approve App Router reuse | DEC-004 and CHECK-002 | User approved reuse and requested continuation. | DEC-005 preserves the reviewed reuse plan and its pins. | Step 2 approved. |
| 2026-12-01 — Propose App Router glossary | DEC-005 | Define terms for the approved source-backed questions. | DEC-006 records the candidate glossary, reused vocabulary and meaning of unresolved references. | Step 3 awaits approval. |
| 2026-12-01 — Approve App Router glossary | DEC-006 and CHECK-003 | User approved the glossary and requested continuation. | DEC-007 preserves the approved terms and exact reviewed inputs. | Step 3 approved. |
| 2026-12-01 — Propose App Router class model | DEC-007 | Preserve source identities and distinguish uses, findings and route evidence. | DEC-008 introduces the class model and offline backend composition. | Step 4 awaits approval. |
| 2026-12-01 — Approve App Router class model | DEC-008 and CHECK-004 | User approved the class model and requested continuation. | DEC-009 preserves the reviewed class model and exact inputs. | Step 4 approved. |
| 2026-12-01 — Propose App Router relationships | DEC-009 | Define participant links for contextual uses, binding findings and framework registration. | DEC-010 records the relationship contract and composed ontology. | Step 5 awaits approval. |
| 2026-12-01 — Approve App Router relationships | DEC-010 and CHECK-005 | User approved the contract and requested validation of unresolved and type-only cases. | DEC-011 preserves the reviewed signatures, contract and exact inputs. | Step 5 approved. |
| 2026-12-01 — Propose App Router constraints | DEC-011 | Admit partial import evidence and require value-bearing runtime paths. | DEC-012 records the shapes, source obligations and acceptance probes. | Step 6 awaits approval. |
| 2026-12-01 — Approve App Router constraints | DEC-012 and CHECK-006 | User approved the constraints and requested pinned fixtures and CQ verification. | DEC-013 preserves the reviewed files. | Step 6 approved. |
| 2026-12-01 — Prepare App Router release candidate | DEC-013 | Verify the pinned Narys cases and authored controls. | DEC-014 identifies the exact candidate and CHECK-007 records the results. | Final approval pending. |
| 2026-12-01 — Approve App Router release candidate | DEC-014 and CHECK-007 | Product owner approved the candidate. | DEC-015 preserves the reviewed record and candidate artifacts. | Step 7 approved. |


## Software federation integration — 2026-12-04

The requested foundation migration is applied in the working ontology. See [integration notes](software-integration.md) and [federation integration record](../software/development.md#federation-integration). Historical approval references and report files remain unchanged. The new ontology version and composed schema require fresh release validation.


### Module constraint ownership amendment

Generic module rules are owned by `software`. See [module constraint validation](../module-constraint-validation.md) for the validation-profile split, synthetic fixture results and outstanding release gates. This is a validation-layer amendment; OWL definitions and ontology term identifiers are unchanged.
