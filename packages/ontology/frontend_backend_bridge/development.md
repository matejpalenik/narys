# Ontology development record for the frontend–backend bridge

- Record format: 1
- Ontology slug: `frontend_backend_bridge`
- Owner: Narys product owner for scope and approval. Module maintainer open.
- Working directory: `packages/ontology/frontend_backend_bridge/`
- Current stage: 7
- Next action: Run the integrated release validation and review the software migration.
- Release: `0.1.0-draft.3` — software integration draft; previous approvals below are historical. Revalidation pending.

## Current checkpoints (previous approved snapshot)

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | approved | [Reviewed record](validation-reports/run-nBjYDp/approved-record.txt), SHA-256 `54d8603fc2979d892a8f1610a38e0d05dc6e2a2f8b611289db117ba0547b1b84`. [Reviewed manifest](validation-reports/run-nBjYDp/approved-manifest.txt), SHA-256 `3416182b2c2a7af196554cb740fb27eaa22311197b6cef9ccd5d144f568d9252`. | DEC-003 | CHECK-001 |
| 2 — Reuse | approved | [Reviewed record](validation-reports/run-fucrqj/approved-record.txt), SHA-256 `127ba98662e4481204549bc001d3b579031bab5f33c67ad58f01f86faabe7ec6`. [Reviewed manifest](validation-reports/run-fucrqj/approved-manifest.txt), SHA-256 `3416182b2c2a7af196554cb740fb27eaa22311197b6cef9ccd5d144f568d9252`. | DEC-005 | CHECK-002 |
| 3 — Terms | approved | [Reviewed record](validation-reports/run-prqs8l/approved-record.txt), SHA-256 `2fbc6ab3fe4e5e8c57b905b7cb8cf55e6ecec23e6dd1670156c28c7114edcc06`. [Reviewed glossary](validation-reports/run-prqs8l/approved-glossary.txt), SHA-256 `41e89c7bcd8c5787b33067dcfaf77a0e30bef98525b33c517e7fd45e36fc8abf`. [Reviewed manifest](validation-reports/run-prqs8l/approved-manifest.txt), SHA-256 `3416182b2c2a7af196554cb740fb27eaa22311197b6cef9ccd5d144f568d9252`. | DEC-007 | CHECK-003 |
| 4 — Classes | approved | [Reviewed record](validation-reports/run-ou3hep/approved-record.txt), SHA-256 `a2cee952584c0f7002aecb8265f75373ed84eaf7dbe40c869729198bd487b99e`. Reviewed class artifacts in DEC-009. | DEC-009 | CHECK-004 |
| 5 — Properties | approved | [Reviewed record](validation-reports/run-1OMRcA/approved-record.txt), SHA-256 `d1e594a0e1433be345da8b0adf7a5d3a13d349594d2f7f7979a4c36888235ff7`. Reviewed relationship artifacts in DEC-011. | DEC-011 | CHECK-005 |
| 6 — Facets | approved | Exact approved artifacts in DEC-013. | DEC-013 | CHECK-006 |
| 7 — Instances | approved | Exact approved artifacts in DEC-015. | DEC-015 | CHECK-007 |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Proposed scope |
|---|---|
| Domain | Source-defined handoffs from a browser's outbound HTTP request to an HTTP operation registered by a backend application. |
| Purpose and users | Let engineers exploring Narys' graph identify the receiving operation, open the pinned source on both sides, and see when the available evidence leaves the receiver open. |
| Level of abstraction | One supported request path from a selected user action, one identified backend application context, and one receiving HTTP operation for a resolved handoff. Show its entry handler when the backend source identifies it. The standalone modules own the browser and server behavior. |
| Resolution boundary | A resolved handoff requires compatible method, destination and registered route pattern in the applicable application context, supported by source on both sides. A root-relative URL pattern can resolve within a supported application context while its deployed host remains unknown. Repository and revision identify evidence. Application context determines which registered operations are eligible. |
| In scope | Resolve the pinned Narys setup handoff, preserve a known request with an unresolved destination, and rule out an otherwise matching operation in a separate application. Show evidence for each resolved match. |
| Deferred | Initial page delivery, request-to-handler input mapping, downstream domain and SQL behavior, deployed routing, runtime outcomes, proxy and rewrite resolution, and automatic extraction. The first release stops at the receiving operation and its supported entry handler. |
| Evidence limits | The Narys positive case describes source routing under the checked application configuration. A request may reach the handler and still be rejected. The separate-application comparison is an authored fixture design. Stage 7 will establish the fixture and query results. |

### Competency questions

| ID | Question and consumer | Scope and information needed | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-020 | Which registered operation can receive this request, and where does its handler start? Engineer following the graph across the browser–server boundary. | The pinned Narys setup action, its admitted branch, qualified outbound target, matching registration and handler, and evidence for the shared application context. | From **Generate starting map**, return exactly one handoff for `POST /api/workspaces/{workspaceId}/setup` in `@narys/app`, to the exported `POST` handler. Return the request and operation identities, their pinned source spans, and the applicable app context evidence. | Check the method, encoded path segment, page and app configuration, route convention and exported handler. Query the positive fixture for the exact operation, handler, and source references. S01–S06, S08–S09. | Yes |
| CQ-021 | What can I still inspect if the destination cannot be resolved? Engineer distinguishing available request evidence from an unknown receiver. | The approved native DOM request with `config.mjs` withheld from the analysis. It retains its request source and method. | Return the same native request identity, action, `POST`, `config.setupUrl` expression, call site and pinned source. Its destination is unresolved and the answer contains zero resolved receiver edges. | Compare the complete and withheld native request records. Require identity and support for the retained fields, and query for zero resolved handoffs in the withheld case. S01, S07. | Yes |
| CQ-022 | Can an operation in another application be mistaken for the receiver when both method and path match? Engineer reviewing a repository with more than one app. | Authored comparison with two application contexts in one source snapshot. Both register `POST /api/workspaces/{workspaceId}/setup`. The client request has evidence that it targets the first context. | With both registrations available, return exactly the first application's operation. With only the second registration available, return the same known request and zero resolved receivers. The second application remains separately visible in both variants. | Query the exact eligible receiver set for both variants. Keep method, path and source revision equal across the two candidate operations so application context decides the result. S03, S09. | Yes |

### Interview and decisions

**DEC-001 — Bridge development opened.** On 2026-12-01, the user asked to start Step 1 with the pinned Narys setup request as the positive case and to include an unresolved destination and a same-path route in a different application.

**DEC-002 — Proposed scope checkpoint.** Cover CQ-020 through CQ-022 with an independently developed bridge. Preserve the approved frontend and backend question sets as the baseline for later composition checks. For the collision case, use the same source revision, method and path in both applications. Test that withholding the eligible route leaves a known request with an unresolved receiver. Defer request-field mapping and downstream effects until a competency question needs them.

#### Q-001 — Where the first handoff ends

- Question — Should Step 1 stop at the registered HTTP operation and its supported entry handler, with the three cases above?
- Alternatives and example — The bounded scope explains which source can handle the setup POST and links the two sides. A wider scope would also follow the JSON `path` field into the backend command and its effects. That would add separate evidence obligations for data mapping and downstream behavior.
- Answer — The user approved Step 1 and asked to evaluate reuse while keeping the frontend and backend modules independent.
- Evidence — S01–S07.
- Decision — DEC-003 approves the bounded scope in DEC-002.

**DEC-003 — Step 1 approved.** On 2026-12-01, the user replied “OK yes, I approve Step 1.” The approval covers the scope through the receiving operation and its supported entry handler, and the three acceptance cases in DEC-002. The checkpoint links the exact reviewed record and manifest.

## Step 2 — Consider reuse

### Candidate comparison

| Candidate | Inspected meaning and coverage | Proposed use |
|---|---|---|
| Approved frontend ontology | `User action` and `Behavior path` lead to an `Outbound HTTP request`. The request owns its method, call site, written target, destination state and supported address pattern. CQ-020–CQ-022. S01, S07. | Use the existing request and path identities. Keep `config.setupUrl` and the call site in the partial answer. The frontend's relative address and resolution context contribute evidence for the match. |
| Approved backend ontology | An `HTTP backend application` owns its `Route registration`, which exposes the method-specific `HTTP operation`. The operation has an effective path pattern and can have a supported handler binding. CQ-020 and CQ-022. S02. | Use the application, registration, operation and binding identities. Match the effective mounted pattern. Report the handler through its backend binding. |
| Shared behavior and source vocabulary | Six classes and 14 property signatures use the same identifiers in both approved models. These cover behavior paths, guards, callables, call sites, revisions, spans and their applicable properties. S01–S02. | Use the same IRIs for those meanings. Reuse source coordinates while keeping the request evidence, receiving route evidence, and evidence for the application context inspectable. |
| HTTP semantics and WHATWG Fetch | HTTP methods and request targets have protocol semantics. Fetch parses string input against the applicable API base URL. A root-relative expression supplies a path within that base context. CQ-020–CQ-022. S09–S10. | Use protocol and URL resolution semantics as references. Require evidence for both method and route match in the applicable application context. The same method and path in a second application supplies a separate candidate. |
| OpenAPI 3.1.1 | A Server Object supplies a base URL and a Paths Object describes relative paths and operations. Its path-joining rules govern the API description. CQ-020 and CQ-022. S11. | Treat an applicable, source-pinned description as potential evidence for an interface and server context. Establish the registered operation and callable from their own evidence. The Narys positive case uses App Router source. |
| W3C HTTP Vocabulary in RDF, found through Linked Open Vocabularies | `http:Request` specializes `http:Message` and has fields for method and request URI, with request and response examples. It has no matching handoff from a browser code path to a registered operation. S12. | Use as a comparison for exchanges. Keep the two existing source-defined participants and their properties. |
| W3C qualified relation pattern and PROV-O | An individual can carry the participants and context of a relation. PROV-O supplies a separate vocabulary for derivation and qualified provenance. CQ-020–CQ-022. S13–S14. | Use the qualified relation pattern for the bridge's source-backed match and use PROV-O as guidance for evidence roles. Keep the existing source revision and span IRIs. |
| RDF 1.1, OWL 2 and SHACL | RDF graph membership, OWL entailment and SHACL validation each have a separate contract. An OWL import contributes axioms to its import closure. SHACL applies shapes to targets in the selected graph. S15–S16. | Compose released schemas locally and apply each module's shape set within its scope. The bridge owns validation of its own assertions and joined evidence. |

### Approved releases proposed as dependencies

| Dependency | Approved version IRI | Local artifacts and SHA-256 |
|---|---|---|
| Frontend DEC-016 | `urn:uuid:00f35e94-60ed-4e6b-bfcc-a5a8debde21b` | [OWL](../frontend/ontology.ttl) `2c37e2b349c354ecddec8a270d8912b55ef1c6a65f67ddc9370602525f3b5922`. [SHACL](../frontend/shapes.ttl) `d1fd3437566b80d50f94b0d10069ab580b85f4dae5438371c3a37153cbfe6ab9`. |
| Backend DEC-016 | `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5` | [OWL](../backend/ontology.ttl) `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56`. [SHACL](../backend/shapes.ttl) `8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b`. |

### Proposed reuse and verification plan

1. **Keep the dependency one-way.** Reference exact IRIs from their owning releases. When the bridge gains a formal model, compose it with both byte-pinned standalone schemas into a generated import-free working ontology. Give the bridge its own ontology and version IRIs using Narys-managed UUID URNs. Keep term IRIs stable across compatible releases. Use separate version and digest checks when a dependency changes. S01–S03, S15.
2. **Give the bridge ownership of the match.** Propose a qualified relation connecting the existing request and operation, with evidence of compatible method, destination and registered application context. Keep the frontend's outbound method property separate from the backend's matched method property. Each has a different OWL subject type. Compare their values when the evidence supports a match. Keep the request visible when the destination or receiving registration is unresolved. The resolved relation requires both supported participants. S01–S02, S09–S14.
3. **Validate each graph in its applicable scope.** Validate frontend data with the frontend's shape set and backend data with the backend's shape set. Apply bridge checks to its assertions and the required participant facts from both scopes. The local probe applied an unscoped union of both shape sets as a negative control. The backend call-site rule rejected the frontend fixture's `fetch` call because the backend requires a written call target reference. The same frontend fixture passed its own shapes. Keep module facts and provenance available to composed queries without imposing the other module's authoring requirements. S15–S17, CHECK-002.
4. **Reuse the existing toolchain.** Use Turtle, OWL 2 DL, HermiT, SHACL and SPARQL with the commissioned offline Node, ROBOT, Apache Jena and Java versions. Later checks compare standalone answers by scope and test the bridge's resolved, withheld and wrong-application cases. The temporary combined-schema probe passed the OWL 2 DL and HermiT checks before bridge axioms. S03, S17, CHECK-002.
5. **Keep external material at reference level.** The project license is Apache-2.0. Use the approved internal artifacts as local dependencies and cite the external standards for semantics and modeling guidance. The proposal adds no external vocabulary files or network-resolved imports. S10–S18.

Peer imports or shared authoring would couple the standalone releases. A path-and-method query alone would accept the wrong application in CQ-022. A query can project a supported match after the bridge records the evidence. Identity assertions such as `owl:sameAs` are inappropriate for the request and receiving operation because they are distinct participants. S03, S13, S15.

### Step 2 approval checkpoint

**DEC-004 — Proposed reuse plan.** Reuse the two approved modules through one-way dependencies. The bridge owns the qualified match and the evidence that supports it in an application context. Use an offline OWL 2 DL working composition and scope each standalone shape set to its own data. The [manifest](validation.json) retains the three approved questions and has SHA-256 `3416182b2c2a7af196554cb740fb27eaa22311197b6cef9ccd5d144f568d9252`. Approval of this plan permits Step 3 to develop the bridge vocabulary.

**DEC-005 — Step 2 approved.** On 2026-12-01, the user replied “Yes approved, continue” to the DEC-004 reuse checkpoint. The approval covers the one-way dependencies on the pinned frontend and backend releases, the qualified relation pattern, and the offline composition with separately scoped shape validation. The checkpoint links the exact reviewed record and manifest.

## Step 3 — Enumerate important terms

**DEC-006 — Proposed bridge glossary.** The [glossary](glossary.md), SHA-256 `41e89c7bcd8c5787b33067dcfaf77a0e30bef98525b33c517e7fd45e36fc8abf`, defines seven terms and uses the existing module vocabulary under DEC-005. The [manifest](validation.json) retains CQ-020–CQ-022, SHA-256 `3416182b2c2a7af196554cb740fb27eaa22311197b6cef9ccd5d144f568d9252`.

| Question | Terminology decision for review |
|---|---|
| CQ-020 | A supported HTTP handoff connects the outbound request and eligible operation in the checked application context. The backend binding supplies the entry handler when its callable is known. Request, route and application evidence keep distinct roles. |
| CQ-021 | Destination resolution belongs to the frontend. Receiver resolution describes whether the bridge can identify an applicable operation. A known request stays visible when either kind of resolution is incomplete. |
| CQ-022 | Receiving application context decides which registration is eligible. A same-path operation in another application remains visible under its own identity. The receiver can also remain open when the request destination is known and the applicable registration is withheld. |

These are terminology decisions. The next steps decide which concepts need classes, relations, attributes, or graph validation. S01–S07, S09–S16.

**DEC-007 — Step 3 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to the DEC-006 glossary checkpoint. The approval covers the seven proposed terms and reuse of the existing participant and evidence vocabulary. The checkpoint links the exact reviewed record, glossary, and manifest.

## Step 4 — Define classes and hierarchy

**DEC-008 — Proposed bridge class model.** Add one class, `Receiver assessment` (`urn:uuid:996b4660-60d7-49b6-b35f-ce30bcadc1a6`). This class represents a source-scoped finding about whether the receiving HTTP operation for a known request can be identified. The ontology IRI is `urn:uuid:62ccf6f2-5969-4c4f-b73c-5e7966d8a883`. The version IRI for `0.1.0-draft.1` is `urn:uuid:9f2ce4da-97e4-4b1a-9412-e0d2a261ae5b`. S01–S07, S13, S15.

| Class decision | Reason |
|---|---|
| Represent both outcomes with one class. | A known request can retain an assessment when its target configuration or receiving registration is missing. A resolved assessment describes the supported HTTP handoff. This gives both outcomes a common scope and evidence without a separate class for each state. CQ-020–CQ-022. |
| Keep the assessment separate from the participants. | The frontend owns the outgoing request. The backend owns both applications' registered operations and any entry handler binding. Two assessments of the same request can use different available evidence while the request keeps its identity. CQ-020–CQ-022. |
| Use the implicit superclass `owl:Thing`. | Receiver resolution is an outcome of an assessment. Applicability, eligibility and entry handler describe roles and context. The first release supplies no necessary subclass relationship to another class. |

| Artifact | Exact candidate |
|---|---|
| [Authored ontology](ontology.ttl) | SHA-256 `a99b56cfd0b25793ca338ee42cc61eede988e9ccc2f1a3be9328495c57408974` |
| [Taxonomy](taxonomy.md) | SHA-256 `9c9eb155a9c0124303d6e888414ca3886b2135f0a6389502ca381fdb1d747e9f` |
| [Schema dependency lock](schema-dependencies.sha256) | SHA-256 `a9d11047fd9aee37483b70b2abaf35f1fb6c20f25b32d1b161dce98ba41df404` |
| [Composed ontology](validation-reports/composed-stage-4.ttl) | SHA-256 `e65812c70cf74bb3f4e080ceeecd8396c1328f597c66cccad917006db31e9d42` |
| [Validation manifest](validation.json) | SHA-256 `14e654bbf7e59865347f0294ae8350ebe2aea4c8a8cb1e88d2dae537f4e3c81a` |

### Reproduce the offline schema composition

Run from the bridge directory with the [pinned tools](../sql_database/development.md#local-verification-tools) on the command path. The manifest uses the generated composition as its OWL input. The reviewed authored ontology is the first input and supplies the composition's version identifier. S01–S03, S17.

```bash
shasum -a 256 -c schema-dependencies.sha256 &&
  robot merge --input ontology.ttl --input ../frontend/ontology.ttl --input ../backend/ontology.ttl \
    --output validation-reports/composed-stage-4.ttl
```

Step 5 defines participant and evidence properties for the qualified assessment. Step 6 defines validation for supported and unresolved outcomes.

**DEC-009 — Step 4 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to the DEC-008 class checkpoint. The approval covers the single `Receiver assessment` class and its offline composition. The reviewed files are in the [record](validation-reports/run-ou3hep/approved-record.txt), [ontology](validation-reports/run-ou3hep/approved-ontology.txt), [taxonomy](validation-reports/run-ou3hep/approved-taxonomy.txt), [schema lock](validation-reports/run-ou3hep/approved-schema-dependencies.txt), and [manifest](validation-reports/run-ou3hep/approved-manifest.txt) snapshots. The [reviewed composition](validation-reports/composed-stage-4.ttl) retains the digest in DEC-008.

## Step 5 — Define properties (slots)

**DEC-010 — Proposed bridge relationships.** Link an assessment to its known request and selected browser path. Link the receiving application and operation only when the matching context and registration support them. Record the assessment outcome and, when unresolved, the applicable evidence gap. Reuse the standalone definitions for the request, registration, receiving operation, callable, and source spans. The [relationship contract](relationships.md) defines the obligations for the three evidence roles and the resulting canvas projection. S01–S09, S13–S17.

The ontology adds seven object properties and two literal-valued properties. Each has `Receiver assessment` as its subject type. Request, application context, and receiving operation evidence use the shared `Source span` class. Separate evidence roles let the native DOM request retain its call source and let the two-application comparison retain a supported app context when its registration is missing. CQ-020–CQ-022.

The ontology retains IRI `urn:uuid:62ccf6f2-5969-4c4f-b73c-5e7966d8a883`. The version IRI for `0.1.0-draft.2` is `urn:uuid:4f6d4c9e-b806-43b1-acd0-2de042df058e`. Use the same offline composition command as DEC-008 with output `validation-reports/composed-stage-5.ttl`. The manifest points to this generated ontology. Shape constraints and exact fixture verification follow in Steps 6 and 7.

| Artifact | Exact candidate |
|---|---|
| [Authored ontology](ontology.ttl) | SHA-256 `6329424f8650d0b39985d593ed7b26c5c4cd04eab1c00e61fd0c6a4090a2f654` |
| [Relationship contract](relationships.md) | SHA-256 `a5da4ab6679e6878dfdf7c1eb1846f42492c9ad7bc7ac76df71a948d0e147cf3` |
| [Composed ontology](validation-reports/composed-stage-5.ttl) | SHA-256 `582a095b382c5579eb31a97e0d761004e2539a8428a73611a216a2536fcfeed9` |
| [Validation manifest](validation.json) | SHA-256 `8e0690546bed342046bce3507c0fbf39119de1b33d0bd1cc43bc237117eaaf8d` |

**DEC-011 — Step 5 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to the DEC-010 checkpoint. The approval covers the participant links, three evidence roles and unresolved outcome. The exact reviewed files are in the [record](validation-reports/run-1OMRcA/approved-record.txt), [ontology](validation-reports/run-1OMRcA/approved-ontology.txt), [relationship contract](validation-reports/run-1OMRcA/approved-relationships.txt) and [manifest](validation-reports/run-1OMRcA/approved-manifest.txt) snapshots. The [approved composition](validation-reports/composed-stage-5.ttl) retains its DEC-010 digest.

## Step 6 — Define facets (constraints)

**DEC-012 — Proposed bridge validation.** Use SHACL Core for counts, asserted types, receiver states and evidence coordinates. Use SHACL-SPARQL to check that the browser path can initiate the request, the selected application owns the receiving registration, request and operation methods agree, and evidence matches the participant pins. A resolved assessment requires the receiving application and operation plus request, context, and operation evidence. An unresolved assessment keeps the known request, selected browser path, request evidence and any independently supported app context. It may keep an explanation of the gap. S01–S07, S09–S10, S15–S17.

Validate the standalone source facts with their owning shapes. Validate the scoped assessment and its participant facts with the bridge shapes. The approved OWL model and composition supply the declared type semantics. Source checks establish the actual route-pattern and application-context match. The synthetic probes include an identical route in a second application and a wrong-app assertion with matching method and path. CQ-020–CQ-022.

| Artifact | Exact candidate |
|---|---|
| Approved OWL model and composition | Exact authored and composed digests in DEC-010 and DEC-011. |
| [Constraint contract](constraints.md) | SHA-256 `c28b8fed9d9ab27db17993378774225f0a1791388f0a4924af98003dd932f7ec` |
| [SHACL shapes](shapes.ttl) | SHA-256 `ac9ab99217fb0eafb0c32b60c7683e3cf8900fd5fdc42749be14d70cce950d63` |
| [Validation manifest](validation.json) | SHA-256 `cd6a35da7c1c845efd34f754cc498767e875669b1304ccdbf2c6e1b167c28d4f`. Probe and query digests are recorded in the validation report. |

**DEC-013 — Step 6 approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to DEC-012. The approval covers the bridge constraints, their scoped application and legitimate unresolved outcomes. The reviewed snapshots are the [record](validation-reports/run-tlYWlU/approved-record.txt), [ontology](validation-reports/run-tlYWlU/approved-ontology.txt), [constraints](validation-reports/run-tlYWlU/approved-constraints.txt), [shapes](validation-reports/run-tlYWlU/approved-shapes.txt), [manifest](validation-reports/run-tlYWlU/approved-manifest.txt). The reviewed record SHA-256 is `407fcfa89d4a7e3a7ad1f5de10ed308eb242174d2ca2737e710460d319bf9193`. CHECK-006 records the accompanying verification.

## Step 7 — Create instances and verify

**DEC-014 — Proposed frontend–backend bridge release candidate.** The five joint fixture views reuse the approved source vocabularies and the DEC-013 bridge constraints. Each assessment links the request and browser path to the receiving application and operation only as far as the available evidence supports. None of the source modules depends on the bridge. The [fixture recipes and source pins](fixtures/representative/source-evidence.json) separate the frontend facts, backend facts, and bridge assessment. The [expected answers](fixtures/representative/expected-answers.json) enumerate the request, context, registration, handler and evidence rows for each view.

| Question | Fixture | Expected result |
|---|---|---|
| CQ-020 | [Narys setup](fixtures/representative/narys.ttl) at Git commit `f262cd016389982f9e8426c2d16a8650f1e5fce7` | **Generate starting map** has one receiver, the exported `POST` handler for `POST /api/workspaces/{workspaceId}/setup` in `@narys/app`. The request, receiving operation, handler, page, and routing configuration each have pinned coordinates. |
| CQ-021 | Native DOM [complete](fixtures/representative/native-dom.ttl) and [destination withheld](fixtures/representative/native-dom-unresolved.ttl), reusing the approved frontend fixtures | Withholding `config.mjs` changes the known address `/api/setup` to an unresolved destination. The action, path, request IRI, method, written expression `config.setupUrl`, call site and request evidence survive. The receiver is unresolved in both views because the fixture contains only browser code. |
| CQ-022 | Two authored Fastify applications, with [both registrations](fixtures/representative/two-app.ttl) and [App A registration withheld](fixtures/representative/two-app-unresolved.ttl) | Both registrations use the same method, effective path template, and source snapshot. App A serves the page and receives its relative request. Withholding `app-a/setup.mjs` keeps the request, the App A context, and App B’s registration. The receiver is unresolved. The wrong-app mutation deliberately attaches App B’s operation and its evidence to the App A assessment. |

The Narys fixture stops at the exported handler. Its path-pattern match uses the source expression, Next.js route convention, application page, and routing configuration. The Fastify case is authored for this test and its snapshot SHA-256 covers both applications. The native comparison uses the approved DOM snapshot and the same request identity in both views. The checks cover hand-authored extraction from pinned source and the resulting graph. Production extraction, deployed routing, HTTP execution, authorization outcomes, and downstream effects are outside the verified scope.

| Design criterion | Checkpoint assessment |
|---|---|
| Clarity | Separate the written request target, resolved address, and receiving operation. Preserve each evidence role for inspection. |
| Coherence | The exact answer sets and contradiction controls cover the known and unknown receiver states. |
| Extendibility | The joint fixtures use the same bridge across the Narys App Router and the authored Fastify applications. A new transport can add its own entry-point model. |
| Minimal encoding bias | The reused browser and HTTP concepts carry the relationship. Framework syntax appears in source spans and written expressions. |
| Minimal commitment | The receiver link means that the operation can receive the request in the checked application context. The fixture leaves unknown dispatch and runtime outcomes open. |

### Final release checkpoint

**DEC-015 — Frontend–backend bridge release candidate approved.** On 2026-12-01, the user replied “Yes, approved, please continue” to DEC-014. The approval covers the bridge and pinned joint fixtures for CQ-020 through CQ-022. The [reviewed record](validation-reports/run-k3p2f0/approved-record.txt) preserves the exact checkpoint, SHA-256 `1d382671fe9259c2acc46320705da7aa095ee365d4e9bf88f61042bb4331d1ed`. The [approved candidate checksums](validation-reports/run-k3p2f0/release-candidate.sha256) verified all 52 files. CHECK-007 remains the verification record.

| Item | Value |
|---|---|
| Ontology IRI | `urn:uuid:62ccf6f2-5969-4c4f-b73c-5e7966d8a883` |
| Ontology version | `0.1.0-draft.2`, version IRI `urn:uuid:4f6d4c9e-b806-43b1-acd0-2de042df058e` |
| Formal artifacts | [OWL model](ontology.ttl) and [SHACL shapes](shapes.ttl) at the DEC-013 digests. The [pinned module schemas](schema-dependencies.sha256) and [offline composition](validation-reports/composed-stage-5.ttl) retain their approved identifiers and content. |
| Representative artifacts | [Validation manifest](validation.json), [fixture recipes and source pins](fixtures/representative/source-evidence.json), [answer sets](fixtures/representative/expected-answers.json), and [verification script](fixtures/representative/verify-instances.mjs). |
| Exact candidate inputs | [Candidate checksum manifest](validation-reports/run-k3p2f0/release-candidate.sha256), SHA-256 `48d48dcf8769836677c71be53bc20d86f5db8b75ad5949314c657acd2eda55ae`. Includes both schemas, fixture inputs, queries, reports and the record used by the formal check. |
| Required verification | [Stage 7 validation](validation-reports/run-k3p2f0/report.json) and [Exact instance checks](validation-reports/run-k3p2f0/instance-check.json). CHECK-007 records both digests. |
| Approval | DEC-015 |

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| CHECK-001 | 1 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 1`. Python `3.14.3` and `git show` checked source, release digests, question IDs and links. | Pre-check input digest `7e665bb59138e400b86c5a2d37adf7396d1503368319a31320a973b9ccb7ece6`. The report records both input file digests. | Record and input stability passed. Checked all 34 approved frontend release files, both backend schema digests, eleven pinned Narys source locations, the approved native partial case, and the three unique CQ contracts. The new comparison and bridge answer sets are proposed. Formal model verification applies at later stages. | [Scope checkpoint report](validation-reports/run-nBjYDp/report.json), SHA-256 `d45ae1313e4eacc9a8e003254503fa3b1b625d0701ec4dcb68e9a171b12a779a`. |
| CHECK-002 | 2 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 2`. Python `3.14.3`, ROBOT `1.9.11` with HermiT, Jena `6.3.0` and Temurin `25.0.2+10-LTS` checked the pinned inputs, combined OWL and the separate and combined SHACL scopes. | Pre-check input digest `5902415c9aea68d20ac89488c0d53f7736e0931d6be5e1641728a7a0ec6785fa`. The composition report records the released schema, shape, fixture and query digests. | The approved scope and manifest match the snapshots. Six common class and 14 common property signatures agree. The two schemas passed the combined OWL 2 DL and HermiT checks. The Narys, native partial and Fastify examples passed the applicable standalone shapes, and the two sampled standalone queries passed. The unscoped shape union failed on the native call site as expected. The bridge has yet to supply its own axioms and evidence rules. | [Reuse checkpoint report](validation-reports/run-fucrqj/report.json), SHA-256 `595d8ce01d4af0198e79e8c6707a571ada67e15f999f0073cb271c32f838a54c`. [Composition and shape-scope probe](validation-reports/run-fucrqj/reuse-composition-check.json), SHA-256 `cb57707be82959f8691dfe767ddd359a4b2b01069d357a5466e395900bdcd6e1`. |
| CHECK-003 | 3 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 3`. Python `3.14.3` and `git show` checked glossary coverage, reused labels, approval bytes and pinned source. | Pre-check input digest `57a8994c53cdb2b6067eaf9a193c7dffee86ab269bba2d94270108c4065a79a7`. Glossary SHA-256 in DEC-006. | Record and input stability passed. Checked seven unique terms, all three approved questions, 18 reused labels, four pinned Narys source spans, the approved native partial answer, and local links. Scope, reuse and manifest match the approved snapshots. Formal OWL and SHACL checks apply at later steps. | [Glossary checkpoint report](validation-reports/run-prqs8l/report.json), SHA-256 `5277dde9fc924484c99e764f4ffdff27238b16b87495321acd65a11ebd7dcb2b`. |
| CHECK-004 | 4 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 4`. Python `3.14.3`, Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS` checked authored and composed OWL. | Pre-check input digest `cd3a9fc95cc1a2159cb861b880150244e409ad3d602e5f82b7b693aa92c7cdf4`. The probe lists the exact authored, dependency and comparison inputs. | Turtle parsing, OWL 2 DL and HermiT coherence passed separately and together. Beyond the ontology header, the composed OWL adds one declaration and two annotations. It removes no standalone axioms. The synthetic witnesses showed that an assessment can have an identity apart from a request, operation or application. The contradictory type control failed as expected. Participant, evidence and receiver outcome rules follow in later steps. | [Class checkpoint report](validation-reports/run-ou3hep/report.json), SHA-256 `f1de8cc3a2c3d012dcc72a00301de96f9bcffa99a678f9ef949a2d2e5267654d`. [Class composition probe](validation-reports/run-ou3hep/class-composition-check.json), SHA-256 `d135c10598b591601abbec97889dbdfc8644f52e1675633dbfc71d34edd02962`. |
| CHECK-005 | 5 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 5`. Python `3.14.3`, Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS` checked authored syntax, composed OWL, and query probes. | Pre-check input digest `7ecf62d8bb8ce6ebd31f848b77c20ce987797e023b59fcd4d484f2a163641a04`. The probe lists the ontology, dependency and data digests. | Authored Turtle, composed OWL 2 DL and HermiT checks passed. The approved class and both standalone axiom sets are preserved. Eleven exact-row probes passed, including retention of the native request and of a known destination when the applicable route is withheld. A wrong-app operation or missing context evidence produced zero projected handoffs. The two-app data is synthetic. SHACL and pinned joint fixtures follow at later stages. | [Relationship checkpoint report](validation-reports/run-1OMRcA/report.json), SHA-256 `eeffe219c303c33664c76156f96500c941a7958ca1a7f1a45c45834c87028bcf`. [Relationship probes](validation-reports/run-1OMRcA/relationship-check.json), SHA-256 `64d590a3f357ac2c1f83ae7ed9837254223307e3f8a46eb5224870fd2834b3bc`. |
| CHECK-006 | 6 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 6`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, Temurin `25.0.2+10-LTS`, and Python `3.14.3`. | Pre-check input digest `d3d2aa3174f159e8bf7c8a4aff28a1c5a875d3b7c0b19e9f01a8cd9b92147f00`. Reports contain the formal and scoped input digests. | OWL 2 DL, HermiT, and SHACL checks passed on the approved model and conforming probes. The invalid probe returned exactly 19 expected results across 18 assessments, including the same-path wrong-app join, method mismatch, stale evidence and contradictory resolution. The frontend and backend example graphs passed their owning shape sets. A scoped bridge check retained the original native request, call, method, and written target with its receiver unresolved. Bridge assessment probes were synthetic. Exact pinned joint fixture answers follow in Step 7. | [Constraint checkpoint report](validation-reports/run-tlYWlU/report.json), SHA-256 `97efa3be1ee59e78d2e05cdce70f49677d9e15f6e38cf20dd1a76d5efb9f9162`. [Validation scope probe](validation-reports/run-tlYWlU/validation-scope-check.json), SHA-256 `9871c373d25663a87306a10abb9fdc1d8698207b391fd9d1b1f2584406358809`. |
| CHECK-007 | 7 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 7` and `node packages/ontology/frontend_backend_bridge/fixtures/representative/verify-instances.mjs`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS`. | Input digest `a63bb4fb4e5ae39bca52756c6702aa07480f3117af6c8559ddda1eb73848b62d`. [Pre-check record](validation-reports/run-k3p2f0/precheck-record.txt) SHA-256 `f2f826a90f8d17e56877f2a0e73dad7b83024331c80174897c1eaa7df645a317`. The candidate checksum manifest records each input. | RDF, OWL 2 DL, HermiT, bridge SHACL and all six ASK checks passed. The five exact answer sets matched. Eight standalone SHACL checks passed in their owning scopes. The legacy invalid probe had 19 findings across 18 assessments. The wrong-app mutation triggered only the application-ownership check. Five HermiT witnesses tested held-out relations and their complete controls. Source hashes and graph span coordinates matched. Runtime and automated extraction were outside the check. | [Stage 7 validation](validation-reports/run-k3p2f0/report.json), SHA-256 `d51392b93407cddda86fd603bc70ea14e0e8552cb1f902ab20c0f5d5f4d29de9`. [Exact instance checks](validation-reports/run-k3p2f0/instance-check.json), SHA-256 `b96d7367ebfb17e41a8813d54fb66725c5590a8334073617537ca725a59cb07e`. |

## Source register

The Narys positive case uses commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`. Source paths below refer to that revision.

| ID | Author / owner, title | URL or path | Version / revision and section | Evidence and limitations |
|---|---|---|---|---|
| S01 | Narys, approved standalone web frontend | [Frontend approval](../frontend/development.md#final-release-checkpoint) · [Approved release checksums](../frontend/validation-reports/run-2Ze9AI/approved-release.sha256) | DEC-016, `0.1.0-draft.2`, version IRI `urn:uuid:00f35e94-60ed-4e6b-bfcc-a5a8debde21b` | Owns outbound requests, their evidence and destination states. CQ-017 through CQ-019. |
| S02 | Narys, approved standalone HTTP route-based backend | [Backend approval](../backend/development.md#final-release-checkpoint) · [Relationship contract](../backend/relationships.md) | DEC-016, `0.1.0-draft.2`, version IRI `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5` | Owns applications, registered operations, registration context and handler bindings. CQ-013 through CQ-016. |
| S03 | Narys, approved backend–SQL bridge | [Bridge approval](../backend_sql_bridge/development.md#release-candidate) | DEC-015, release and CQ-003 | Precedent for independent modules, a bridge, and a valid partial result. |
| S04 | Narys, starting map browser request | [Form and guard](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace-surface.tsx) · [Workspace wiring](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace.tsx) · [Request helper](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace-view-client.ts) | Pinned commit, form L364–L376 and guard L70–L74. Workspace L170–L171 and L299–L306. Request L88–L94. | Establishes the admitted user path and root-relative JSON POST with an encoded workspace identifier. |
| S05 | Narys, workspace setup route | [App Router handler](../../../apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts) | Pinned commit, route declaration path and L11–L20 | The file and named export supply the method, parameter and handler evidence for the proposed positive case. |
| S06 | Narys, application and routing context | [App page](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/page.tsx) · [Root layout](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/layout.tsx) · [Next.js configuration](../../../apps/narys/next.config.ts) · [Package manifest](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/package.json) | Pinned commit, page L60–L67, layout L9–L18, config L6–L18, package L2 and L39 | The Narys application page renders the workspace in this App Router tree. The checked Next configuration returns an empty routing configuration. The package pins Next.js `16.4.6`. The app context supports the source-level positive case. Deployed routing is separate. |
| S07 | Narys, approved native DOM comparison | [Complete graph](../frontend/fixtures/representative/native-dom.ttl) · [Destination withheld](../frontend/fixtures/representative/native-dom-unresolved.ttl) · [Source index](../frontend/fixtures/representative/source-evidence.json) | Snapshot SHA-256 `bdce509528b38fe0a941a9982918352b9a87944823e2191304b59a1ac70d3f62`, `setup.mjs` L11–L15 and `config.mjs` L1 | The existing unresolved view retains the request identity and written target while withholding the configuration. Tests for the new join belong to this bridge. |
| S08 | Next.js, App Router route conventions | [Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers#convention) · [Dynamic Route Segments](https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes#convention) | Viewed 2026-12-01, file convention, methods and dynamic segments | Supports interpreting the pinned route file, exported `POST` and `[workspaceId]` segment. |
| S09 | IETF, HTTP Semantics | [RFC 9110 §4.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-4.2) · [§7.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-7.1) · [§9.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.1) | June 2022 | Request method and target semantics. Evidence of app ownership and dispatch comes from the specific checked application. |
| S10 | WHATWG, Fetch Standard | [Request constructor](https://fetch.spec.whatwg.org/#dom-request) | Living standard, viewed 2026-12-01, string input and API base URL | A relative target is interpreted with a base. The code and configuration must supply the relevant application context. |
| S11 | OpenAPI Initiative, OpenAPI Specification | [Server Object](https://spec.openapis.org/oas/v3.1.1.html#server-object) · [Paths Object](https://spec.openapis.org/oas/v3.1.1.html#paths-object) | 3.1.1, §§4.8.5 and 4.8.8 | Contract evidence for a published server URL and path or operation. Its rules do not supply the source binding to the runtime handler. |
| S12 | W3C, HTTP Vocabulary in RDF 1.0 | [Working Group Note](https://www.w3.org/TR/2017/NOTE-HTTP-in-RDF10-20170202/) · [Linked Open Vocabularies entry](https://lov.linkeddata.es/dataset/vocabs/http) | 2 February 2017, §§2.2.1 and 3.18. Registry viewed 2026-12-01. | The registry indexed the candidate. The W3C Note defines the request message and URI property used in the comparison. |
| S13 | W3C, Defining N-ary Relations on the Semantic Web | [Working Group Note](https://www.w3.org/TR/2006/NOTE-swbp-n-aryRelations-20060412/#pattern1) | 12 April 2006, Pattern 1 | A relation instance can retain participants and additional context. The bridge supplies its domain-specific meaning. |
| S14 | W3C, PROV-O | [Recommendation](https://www.w3.org/TR/2013/REC-prov-o-20130430/#qualifiedDerivation) | 30 April 2013, derivation and qualification | Provenance vocabulary. Source evidence sufficiency is a separate domain question. |
| S15 | W3C, RDF 1.1 and OWL 2 | [RDF Concepts §4](https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/#section-dataset) · [OWL Structure §§3.1 and 3.4](https://www.w3.org/TR/2012/REC-owl2-syntax-20121211/#Ontology_IRI_and_Version_IRI) | Recommendations, 25 February 2014 and 11 December 2012 | Datasets allow separate graph scopes. OWL ontology and version identifiers and import closure have their own semantics. |
| S16 | W3C, Shapes Constraint Language | [Recommendation §3.4](https://www.w3.org/TR/2017/REC-shacl-20170720/#validation) | 20 July 2017 | Validation evaluates the targeted nodes in the selected data graph. |
| S17 | Narys, commissioned local ontology tools | [Toolchain record](../sql_database/development.md#local-verification-tools) | Node `v26.10.0`, Apache Jena `6.3.0`, ROBOT `1.9.11`, HermiT and Temurin `25.0.2+10-LTS` | Used for the offline module checks. Exact dependencies and local composition are checked independently of remote imports. |
| S18 | Narys, repository license | [LICENSE](../../../LICENSE) | Apache License 2.0, SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` | License context for internal module reuse. External publications remain references. |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| 2026-12-01 — Open frontend–backend bridge | Frontend DEC-016 | User requested Step 1 with three representative cases. | DEC-001 records the request. DEC-002 proposes the scope and CQ-020 through CQ-022. | Step 1 awaits approval. |
| 2026-12-01 — Approve bridge scope | DEC-002 and CHECK-001 | User approved Step 1 and requested the reuse evaluation. | DEC-003 records the reviewed scope and exact snapshots. | Step 1 approved. |
| 2026-12-01 — Prepare bridge reuse checkpoint | DEC-003 | Compare released module semantics and standards while preserving independence. | DEC-004 proposes pinned reuse, scoped validation and the qualified relation pattern. | Step 2 awaits approval. |
| 2026-12-01 — Approve bridge reuse | DEC-004 and CHECK-002 | User approved reuse and requested continuation. | DEC-005 records the reviewed reuse plan and exact snapshots. | Step 2 approved. |
| 2026-12-01 — Prepare bridge glossary checkpoint | DEC-005 | Define terms for the match, its evidence, and the two resolution questions. | DEC-006 proposes the vocabulary and preserves the reused participant identities. | Step 3 awaits approval. |
| 2026-12-01 — Approve bridge glossary | DEC-006 and CHECK-003 | User approved the glossary and requested continuation. | DEC-007 records the reviewed glossary and exact snapshots. | Step 3 approved. |
| 2026-12-01 — Prepare bridge class checkpoint | DEC-007 | Give the two receiver outcomes a common representation with a source scope and existing participant types. | DEC-008 proposes one bridge class and its offline composition. | Step 4 awaits approval. |
| 2026-12-01 — Approve bridge class model | DEC-008 and CHECK-004 | User approved the class model and requested continuation. | DEC-009 records the reviewed class artifacts and exact snapshots. | Step 4 approved. |
| 2026-12-01 — Prepare bridge relationship checkpoint | DEC-009 | Relate the assessment to the supported request, applicable receiver and pinned evidence. | DEC-010 proposes participant links, source evidence roles and unresolved outcome wording. | Step 5 awaits approval. |
| 2026-12-01 — Approve bridge relationships | DEC-010 and CHECK-005 | User approved the relationship contract and requested continuation. | DEC-011 records exact approved artifacts. | Step 5 approved. |
| 2026-12-01 — Prepare bridge validation checkpoint | DEC-011 | Validate the supported handoff and preserve legitimate uncertainty. | DEC-012 proposes scoped SHACL and synthetic conformance probes. | Step 6 awaits approval. |
| 2026-12-01 — Approve bridge validation | DEC-012 and CHECK-006 | User approved the validation checkpoint and requested continuation. | DEC-013 records the reviewed constraint artifacts. | Step 6 approved. |
| 2026-12-01 — Prepare bridge release candidate | DEC-013 | Verify the three questions in pinned joint fixtures. | DEC-014 identifies the exact candidate and CHECK-007 records the results. | Final approval pending. |
| 2026-12-01 — Approve bridge release candidate | DEC-014 and CHECK-007 | User approved the verified candidate and requested continuation. | DEC-015 records the reviewed record digest and approved candidate checksum manifest. | Bridge release approved. |


## Software federation integration — 2026-12-04

The requested foundation migration is applied in the working ontology. See [integration notes](software-integration.md) and [federation integration record](../software/development.md#federation-integration). Historical approval references and report files remain unchanged. The new ontology version and composed schema require fresh release validation.
