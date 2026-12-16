# Ontology development record: Web frontend

- Record format: 1
- Ontology slug: `frontend`
- Owner: Narys product owner for scope and approval
- Working directory: `packages/ontology/frontend/`
- Current stage: 7
- Next action: Run the integrated release validation and review the software migration.
- Release: `0.1.0-draft.3` — software integration draft; previous approvals below are historical. Revalidation pending.

## Current checkpoints (previous approved snapshot)

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | approved | [Reviewed record](validation-reports/run-fvvlqn/approved-record.txt), SHA-256 `e6e18be843e201dc8aab5295d7d6c47043aa28e63155931cb6405517055740be`. [Reviewed manifest](validation-reports/run-fvvlqn/approved-manifest.txt), SHA-256 `53c1b6f4766e670b2b52a765764e5fdf6e898269716b68fd48d14224c1175b0a`. | DEC-004 | CHECK-002 |
| 2 — Reuse | approved | [Reviewed record](validation-reports/run-4dCrcl/approved-record.txt), SHA-256 `1b3721c522ed56dab1eb37bc6706e08fb75d60f8c5b8e009a8e51cb1231e7321`. [Reviewed manifest](validation-reports/run-4dCrcl/approved-manifest.txt), SHA-256 `53c1b6f4766e670b2b52a765764e5fdf6e898269716b68fd48d14224c1175b0a`. | DEC-006 | CHECK-003 |
| 3 — Terms | approved | [Reviewed record](validation-reports/run-hCyqpp/approved-record.txt), SHA-256 `c895ea640ae410cd2f62324fd184fe6bc970004ce5d6a1b34624b8daf99550dc`. [Reviewed glossary](validation-reports/run-hCyqpp/approved-glossary.txt), SHA-256 `ee7daeee0dd6cf6198e65c22380fe4f77e4bad3dea820cc56665d79675daeb29`. [Reviewed manifest](validation-reports/run-hCyqpp/approved-manifest.txt), SHA-256 `53c1b6f4766e670b2b52a765764e5fdf6e898269716b68fd48d14224c1175b0a`. | DEC-008 | CHECK-004 |
| 4 — Classes | approved | [Reviewed record](validation-reports/run-QHKpjt/approved-record.txt), SHA-256 `b2ccab29f5ce9949895cac0561bf61dce4f9097b71c11c1afe4ac9516e1eb7a3`. Reviewed class model, taxonomy and manifest snapshots in DEC-010. | DEC-010 | CHECK-005 |
| 5 — Properties | approved | [Reviewed record](validation-reports/run-W5gwbx/approved-record.txt), SHA-256 `d5484d16c6c75f2047e78e144905a478ab43d18663457ce207f6db3551e3b78e`. Reviewed ontology, contract and manifest in DEC-012. | DEC-012 | CHECK-006 |
| 6 — Facets | approved | [Reviewed record](validation-reports/run-lE3seS/approved-record.txt), SHA-256 `3014510cc834fdd8c6d267fa1907633e1dc18f467cda2ae84b110a6194461157`. Reviewed ontology, constraints, shapes and manifest in DEC-014. | DEC-014 | CHECK-007 |
| 7 — Instances | approved | [Reviewed record](validation-reports/run-2Ze9AI/approved-record.txt), SHA-256 `8d384e1dab228b54eceb3dd5e1f366f10e254a05ac3ebe43af35e9aa57c98ef8`. Reviewed release files in DEC-016. | DEC-016 | CHECK-008 |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Approved scope |
|---|---|
| Domain | Source-defined behavior of web frontends. The first release covers browser interactions and follows the selected behavior to its outbound HTTP request when applicable. |
| Purpose and intended use | Let an engineer trace what a user action starts, which conditions affect it, and what request can cross the browser boundary. Give a later bridge enough information to match a request to an operation in the approved backend module. |
| Users and maintainers | Engineers exploring a codebase or reviewing a change. Narys extraction and the canvas consume the model. The product owner approves scope. Module maintenance ownership is open. |
| Level of abstraction | One source-defined behavior path from a user-facing interaction through the relevant browser code. Include the trigger, decisive condition, and request method, destination and relevant input when source supports them. |
| Module boundary | The frontend can describe a request even when its destination or backend operation is unresolved. The backend owns registered HTTP operations and handlers. A later bridge would connect the frontend request to the backend operation using binding evidence from both sides. S01–S04. |
| In scope | Identify the initiating view or control, its action handler, the condition that admits or stops the selected path, and the outbound request if that path sends one. Include source-visible local behavior, with a branch that sends no request as a boundary case. Cover a known request with an unresolved destination. |
| Deferred | Initial page delivery, styling and layout, exhaustive component trees, detailed UI state management, deployed runtime observations, and framework internals. Backend handler behavior and SQL belong to their existing modules. Next.js-specific terms and extraction are later deliverables. |
| Evidence and limitations | The scope covers source-defined behavior at a pinned revision. A source-described request can be conditional. The representative cases will test whether a model can express these paths. Automatic entry-point discovery, extraction accuracy, and canvas behavior need separate acceptance evidence. |

### Competency questions

These three questions are required in the approved scope. A pinned workspace setup path and a native browser comparison must yield exact answers. The comparison must preserve the supported request when its destination is withheld.

| ID | Question and consumer | Scope and information needed | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-017 | What user action starts the selected browser behavior? Engineer exploring a screen. | One view or control at a pinned revision, with evidence of the action, the handler binding, and any condition that stops the selected path. | Submitting **Generate starting map** invokes the setup form handler. A non-blank path reaches the setup callback. Return the initiating control, action, callback, condition, and source spans. | Check the form binding, blank-input branch, callback wiring and mutation in the pinned source. Use a second implementation with a native DOM listener as an independent comparison. S02. | Required |
| CQ-018 | What HTTP request can the browser send on that path? Engineer tracing a cross-boundary effect. | One selected action path with a resolved request call. Retain the guards, HTTP method, destination expression, and input relevant to the action. | The supported setup submission sends `POST /api/workspaces/{workspaceId}/setup` with the selected path in the JSON body. A blank form value stops before the request. Return the request and its source without requiring a backend graph. | Check the identified form-to-client call chain, dynamic workspace identifier, method literal, and body construction. Confirm that the blank-input path does not reach that call. S02–S03. | Required |
| CQ-019 | What remains visible when the destination cannot be resolved from source? Engineer judging the coverage of the trace. | The initiating path and request call are known. Withhold decisive evidence for a configurable destination in a comparison fixture. | Return the action, call site, known method and written destination expression, and mark the destination unresolved. A later composed view has no resolved link to a backend operation. | Compare the full and withheld-destination fixtures. Require the same supported request identity and no resolved destination in the withheld case. S01, S03–S04. | Required |

### Interview and decisions

**DEC-001 — Framework-agnostic frontend module opened.** On 2026-12-01, the user asked to start a standalone frontend web application ontology, comparable to the existing backend module, for later federation with the backend. The user also asked whether Next.js should have a specialist ontology and an extractor. This records the user's direction to start Step 1.

**DEC-002 — Next.js specialization proposed.** A Next.js extractor would turn version-specific conventions into evidence-backed facts, such as a browser handler and the matching App Router HTTP operation. A small Next.js extension can add concepts for questions that need framework-specific answers, such as which import introduces a client module boundary. The first extractor can emit the shared concepts. A Next.js extension and extractor are separate deliverables and remain proposals for later work. S01–S06.

**DEC-003 — Browser interaction scope proposed for approval.** The user asked to kickstart the framework-agnostic frontend ontology. Submit option A for review because it covers the selected workspace setup path, its stopped branch, and its incomplete destination case. The three proposed required questions are CQ-017 through CQ-019. Scope approval also resolves Q-001.

#### Q-001 — Initial-render scope

- Question — Should the first frontend module cover browser interactions only, or also explain how the server supplies the initial view before the user interacts?
- Option A — Cover browser interactions and the outbound request they can initiate. This is the suggested first scope for the workspace setup demo and supports sites that render entirely in the browser.
- Option B — Also cover the source-defined delivery of the initial page or data to the browser. Add a competency question for the initial handoff and a second case for a site that loads its initial state in the browser.
- Example — Submitting **Generate starting map** triggers a browser request. Opening the Narys home page takes an earlier path that reads the initial map and passes it to the interactive workspace. These are separate handoffs. S02–S03, S05.
- Answer — “Yes approved, continue” in response to the Step 1 scope review, which explicitly proposed deferring initial page delivery.
- Decision — DEC-004 accepts option A.
- Impact — Initial scope, the required question set, and representative case coverage.
- Record origin — Proposed modeling boundary based on the user's direction and pinned source.

**DEC-004 — Step 1 approved.** The user approved this scope and requested continuation on 2026-12-01. The checkpoint links the exact record and manifest reviewed for that decision. CQ-017 through CQ-019 and the comparison cases are approved. Initial page delivery is deferred.

## Step 2 — Consider reuse

### Candidate comparison

| Candidate | Inspected meaning and coverage | Proposed use and limit |
|---|---|---|
| Approved Narys backend ontology and constraints | `Behavior path`, `Guard condition`, `Callable`, `Call site`, `Source revision`, and `Source span` already describe source facts independently of the HTTP entry point. `has source evidence` links to a source span. The backend HTTP method and mounted-path properties have `HTTP operation` as their OWL domain. All three CQs. S07. | Reuse the neutral identifiers and meanings where the definitions match. Give the frontend request its own method and destination fields. An outbound request using a backend method property would be inferred to be a registered operation when the backend axioms are loaded. |
| WHATWG DOM and HTML | DOM listener registration links an event type on a target to a callback. HTML distinguishes the form submit event, the submitting control, and the continuation of default form submission after the event. CQ-017 and the stopped path in CQ-018. S08. | Use the standards to interpret native event bindings and cancellation. Keep the model at the level of a user action, applicable handler binding and condition. React callbacks and native listeners can supply different evidence for the same concepts. |
| WHATWG Fetch and URL, IETF HTTP Semantics | Fetch defines request method, URL, headers and body. URL processing resolves a relative reference in a base context. RFC 9110 defines HTTP method meanings and request-target semantics. CQ-018 and CQ-019. S09–S10. | Reuse those meanings. Preserve the source expression and method when evidence is insufficient to resolve the destination. A path parameter such as `{workspaceId}` can remain variable while the path pattern is known. A known relative pattern leaves the absolute destination open when the base is unavailable. |
| W3C HTTP Vocabulary in RDF 1.0 | `http:Request` is a kind of `http:Message` in a vocabulary for recording HTTP messages. It provides vocabulary for method and request URI, with partial overlap with CQ-018. S11. | Retain as a comparison for representing HTTP messages. Define the Narys concept for a request the source path can initiate, including a known written target with insufficient evidence to resolve it. A message representation would leave the browser path, guard and source evidence to define. |
| W3C PROV-O | `wasDerivedFrom` relates entities. A qualified derivation can hold additional derivation context. Relevant to the evidence in all three CQs. S12. | Use as a provenance reference. The Narys revision and span concepts establish the code location. Separate checks establish whether that code supports the event binding, guard or destination. Defer a formal PROV mapping until it serves an interoperability case. |

### Proposed reuse and representation plan

1. **Reuse neutral identifiers from the pinned backend release.** Reference the existing IRIs for the six neutral classes above when the frontend glossary needs them. Use only the declarations needed to keep the frontend an offline OWL 2 DL module. The backend artifact remains the definition source for those IRIs. Evaluate shared properties individually against domain, range and shape behavior at the relationship and validation steps. Validate frontend and backend against their own shapes and check the agreed composition when the bridge is developed. S01, S07, S13.
2. **Define browser-specific facts in the frontend module.** The source can establish one initiating control and action, the relevant callback and its conditions, and the request the selected path can initiate. Treat a Narys framework callback and a native form listener as alternative ways to establish that binding. In the Narys case the callback cancels the form's default submission. Only the non-blank path calls the setup callback, which can reach the JSON POST. A known HTTP method and written target remain useful when the destination is unresolved. S02–S03, S08–S10.
3. **Leave the request-to-operation binding to the future bridge.** The frontend records the outgoing request and its qualified destination. The backend records the receiving operation and its application context. The bridge should require evidence for the transport, method and destination correspondence on both sides. A matching path string alone is insufficient. Verify standalone answers and later check that composing the modules preserves those answers and keeps an unresolved request visible. S01, S03–S04, S07, S09–S10.
4. **Use the project's representation and identifier conventions.** Assign Narys-managed UUID URNs to the new frontend ontology and local terms when formal artifacts are created. Retain stable term IDs across compatible releases and assign a distinct version IRI per release. Identify source occurrences separately by repository, revision and location. Use RDF 1.1 Turtle, OWL 2 DL, SHACL Core and SPARQL 1.1 with the existing Develop Ontology runner, ROBOT `1.9.11` with HermiT, and Apache Jena `6.3.0`. Keep asserted inputs and inference results identifiable. Use local files for formal validation. S07, S13.
5. **Use external standards as cited references.** The plan paraphrases the web specifications and the W3C vocabularies. It adds no external ontology imports or redistributed vocabulary files. Reuse internal definitions in the repository's Apache-2.0 context. If a later release distributes an external artifact or adds a dependency, review its license and notices and pin its bytes with the offline dependency set. S08–S14.

### Step 2 approval checkpoint

**DEC-005 — Proposed reuse plan.** Reuse the existing neutral Narys identifiers, reference DOM, HTML, Fetch, URL and HTTP semantics, and define the source-described browser action and request locally. Keep receiving operations and their validation in the backend module. A later bridge can join the two using evidence for the applicable request destination and backend registration. Use the existing offline ontology toolchain. Approval of this plan opens the glossary in Step 3.

**DEC-006 — Step 2 approved.** On 2026-12-01, the user replied, “Yes approved, continue”, to the Step 2 reuse checkpoint. The checkpoint table identifies the exact reviewed record and manifest. This approval establishes the reuse plan for the Step 3 glossary.

## Step 3 — Enumerate important terms

**DEC-007 — Proposed frontend glossary.** The [working glossary](glossary.md), SHA-256 `ee7daeee0dd6cf6198e65c22380fe4f77e4bad3dea820cc56665d79675daeb29`, has sixteen numbered entries. Six retain the definitions and identifiers of the pinned backend release. The other ten describe browser interaction, the outbound request, its input, and how much the source establishes about its destination. The glossary links every entry to CQ-017, CQ-018 or CQ-019. S02–S03, S07–S10.

The Narys example distinguishes the visible submit control, the form's event binding, the inline callback, and the setup call. A native DOM listener provides the comparison case. A stopped path has no request call. A path with a known request and unavailable destination retains the call site and the written destination expression. The later frontend–backend bridge owns the receiving-operation association. S02–S04, S07–S10.

The glossary identifies local candidates, an HTTP-derived attribute, a resolution qualifier, and shared terms. Step 4 will review which candidate meanings warrant a class and their identities and hierarchy. Relationship and validation decisions follow at their own checkpoints.

**DEC-008 — Step 3 approved.** On 2026-12-01, the user replied, “Yes approved, continue”, to the frontend glossary checkpoint. The checkpoint table identifies the exact reviewed glossary, record and manifest. The sixteen terms supply the starting vocabulary for Step 4.

## Step 4 — Define classes and hierarchy

**DEC-009 — Proposed frontend class model.** Define eight local classes and declare the six shared class identifiers from the pinned backend release. The [OWL file](ontology.ttl) owns the local definitions. The [taxonomy](taxonomy.md) maps the class IRIs to approved terms and describes how to distinguish occurrences in the examples. The asserted hierarchy uses only the implicit superclass `owl:Thing`. The current questions require associations among the classes, such as a form's event binding or a request's destination. S02–S03, S07–S10.

| Artifact | Exact candidate |
|---|---|
| [OWL class model](ontology.ttl) | SHA-256 `003268c747619d52a08eb3f278f4c80039740d83d99b744c778a62e164090639` |
| [Taxonomy](taxonomy.md) | SHA-256 `470d9e96059febb53fbb1b3375692a6c86f0cf75d0458fc5655ce11e01250397` |
| [Validation manifest](validation.json) | SHA-256 `b99c7e5d064cc977d6d24331711240ef0573b53f05c626d3d06c5a53cb380d7a` |

### Class decisions

| Distinction | Rationale and example |
|---|---|
| Interface element, user action, and event handler binding | The submit button, submitting the form, and the `onSubmit` association refer to different parts of the flow. The binding selects a callable. Its body can then invoke a separate helper. CQ-017. |
| Outbound HTTP request and receiving HTTP operation | The first refers to what the browser path can initiate. The second refers to method-specific handling in an application and registration context. Even if both mention `POST /api/workspaces/{workspaceId}/setup`, each has its own identity and evidence. CQ-018. |
| Written and resolved request destinations | The source expression remains inspectable with the request. Resolution can add a context-qualified address or pattern when the evidence supports it. A known relative pattern can keep its workspace parameter and leave the absolute host open. CQ-018 and CQ-019. |
| Classes, attributes and qualifiers | **Request method** (TERM-006) describes a value of an outbound request. **Destination resolution** (TERM-010) qualifies evidence about the target. Step 5 decides how to express them. |
| Shared classes and module ownership | The frontend ontology declares the six shared IRIs for offline validation. Their definitions stay in the pinned backend ontology. The shared IRIs support later composition. Receiving-operation binding remains a separate bridge decision. |

The ontology IRI is `urn:uuid:bf0a7a31-16f9-445d-bcf6-b2090557c9ce`. The version IRI for `0.1.0-draft.1` is `urn:uuid:aeecf458-a3ff-4594-a44e-84fcf8bfb449`. Use the [existing offline toolchain](../sql_database/development.md#local-verification-tools). The class candidate has declarations and annotations. Formal relationship, constraint and competency-question results follow at later checkpoints.

**DEC-010 — Step 4 approved.** On 2026-12-01, the user replied “Yes approved, continue” to the DEC-009 checkpoint. The approval covers the class model, its taxonomy and the validation manifest recorded in DEC-009. The exact reviewed files are in the [record](validation-reports/run-QHKpjt/approved-record.txt), [ontology](validation-reports/run-QHKpjt/approved-ontology.txt), [taxonomy](validation-reports/run-QHKpjt/approved-taxonomy.txt) and [manifest](validation-reports/run-QHKpjt/approved-manifest.txt) snapshots.

## Step 5 — Define properties (slots)

**DEC-011 — Proposed frontend relationships.** Link the initiating control to the action and applicable event binding. The binding identifies its target element and callable. A source-supported path retains its guard and can initiate or bypass a specific request. An outbound request keeps its call site, method, written destination and supported input when the target is unresolved. A resolved address or pattern adds its evidence context. A relative pattern can be known while the absolute host remains open. See the [property and evidence contract](relationships.md). S02–S03, S07–S10.

The standalone module reuses 14 neutral property signatures from the pinned backend release. The frontend defines its own outbound method because the backend method belongs to a receiving HTTP operation. A future bridge establishes the correspondence when both sides support it. The proposal leaves SHACL, cardinality and allowed qualifier values for Step 6. S01, S04, S07.

| Artifact | Exact candidate |
|---|---|
| [OWL ontology](ontology.ttl), `0.1.0-draft.2`, version IRI `urn:uuid:00f35e94-60ed-4e6b-bfcc-a5a8debde21b` | SHA-256 `2c37e2b349c354ecddec8a270d8912b55ef1c6a65f67ddc9370602525f3b5922` |
| [Relationship and evidence contract](relationships.md) | SHA-256 `6a277e9895a8bdafca513508ffc19fa0a324d38617e5a3fbfd70129e1fc7a59a` |
| [Validation manifest](validation.json) | SHA-256 `b99c7e5d064cc977d6d24331711240ef0573b53f05c626d3d06c5a53cb380d7a` |

**DEC-012 — Step 5 approved.** On 2026-12-01, the user replied “Yes approved, continue” to the DEC-011 checkpoint. The approval covers the relationship model and evidence contract. The exact reviewed artifacts are in the [record](validation-reports/run-W5gwbx/approved-record.txt), [ontology](validation-reports/run-W5gwbx/approved-ontology.txt), [relationship contract](validation-reports/run-W5gwbx/approved-relationships.txt) and [manifest](validation-reports/run-W5gwbx/approved-manifest.txt) snapshots.

## Step 6 — Define facets (constraints)

**DEC-013 — Proposed frontend validation rules.** Check asserted evidence, types, datatypes, counts and path consistency with a separate SHACL graph. A known outbound request needs a pinned call site. Its method and written expression can be retained when supported. A request can have an unassessed destination, an explicitly unresolved one, a resolved relative target, or a resolved absolute target. Only a resolved state supplies a resolved destination edge. Missing handler and method details can remain absent. A supported skip or false guard is an explicit path claim. CQ-017 through CQ-019. S02–S03, S07, S09–S10, S15.

The proposed SHACL-SPARQL rules verify that related occurrences use the same pinned repository and revision, and that selected path segments do not form continuation cycles. The approved OWL model supplies the domain and range semantics from DEC-011. The validation report records the exact probe inputs. Representative fixtures and competency checks follow in Step 7.

| Artifact | Exact candidate |
|---|---|
| [Approved OWL ontology](ontology.ttl), `0.1.0-draft.2` | SHA-256 `2c37e2b349c354ecddec8a270d8912b55ef1c6a65f67ddc9370602525f3b5922` |
| [Constraint contract](constraints.md) | SHA-256 `2b7e35b6106e608c723fafa1bd1eab0d06e16c0c7aa8f8219432e3ad8c00aeab` |
| [SHACL shapes](shapes.ttl) | SHA-256 `d1fd3437566b80d50f94b0d10069ab580b85f4dae5438371c3a37153cbfe6ab9` |
| [Validation manifest](validation.json) | SHA-256 `2fd760a81fbfacab178fe34cac16c68291b0fba52b2ac51ed58e8ddda2bdc368` |

**DEC-014 — Step 6 approved.** On 2026-12-01, the user said “Yes, I approve Step 6.” The user requested the pinned Narys and native DOM fixtures, the unresolved destination case and verification of all three competency questions. The approval covers the rules in DEC-013. The exact reviewed files are in the [record](validation-reports/run-lE3seS/approved-record.txt), [ontology](validation-reports/run-lE3seS/approved-ontology.txt), [constraint contract](validation-reports/run-lE3seS/approved-constraints.txt), [shapes](validation-reports/run-lE3seS/approved-shapes.txt) and [manifest](validation-reports/run-lE3seS/approved-manifest.txt) snapshots.

## Step 7 — Create instances and verify

**DEC-015 — Proposed standalone frontend release candidate.** Populate representative graphs from the pinned Narys workspace path and an independently authored native DOM form. Keep distinct form controls, event bindings, guards, call sites and destinations. Withhold the native configuration module from the comparison, remove the resolved target and its supporting spans, and preserve the request identity and supported fields. Use the same approved ontology and SHACL model. [Instance cases and verification](instances.md) · S02–S03, S16.

| Artifact | Exact candidate |
|---|---|
| [OWL ontology](ontology.ttl) and [SHACL shapes](shapes.ttl) | Approved bytes recorded in DEC-014. |
| [Glossary](glossary.md) and [relationship contract](relationships.md) | Approved bytes recorded in DEC-008 and DEC-012. |
| [Taxonomy](taxonomy.md) | Approved class content in DEC-010. Working projection SHA-256 `3f1e88e54c25d15c5b3937a586b63aeb9a3b36fae763d140bd1fc8fae64f8e9b`. |
| [Instance document](instances.md) | SHA-256 `fad516137626cfa6fbd86e78487de61b75787e54a70bd021af37ed8df2b85eef` |
| [Validation manifest](validation.json) | SHA-256 `d639921b6e8f5821887a0fcfb31aa70daa982c35e4cf2954c521dc18fdf1a824` |
| [Source evidence index](fixtures/representative/source-evidence.json) | SHA-256 `cac6496eb85f7a5167d51fc405e30cb428f1189a3c58ff0f9712abb1a610aab1` |
| [Exact expected answers](fixtures/representative/expected-answers.json) | SHA-256 `f7474b4001aadaa263debf8c45bce75051f3c671a495f84073744c4f93f48f1e` |

### Final release checkpoint

**DEC-016 — Standalone frontend release candidate approved.** On 2026-12-01, the user replied “ok i approve it” to the DEC-015 checkpoint and then asked to record the approval of DEC-015. This approves the standalone model and pinned fixtures for CQ-017 through CQ-019. The [reviewed record](validation-reports/run-2Ze9AI/approved-record.txt), [instance document](validation-reports/run-2Ze9AI/approved-instances.txt), and [manifest](validation-reports/run-2Ze9AI/approved-manifest.txt) preserve the reviewed bytes. The [release checksum manifest](validation-reports/run-2Ze9AI/approved-release.sha256) lists the exact checked files and reports. Its SHA-256 is `e1adf182fe3abf58347f7b2adc8dd523e26d4ef34f16cf862fd06031dbe4c43a`.

| Item | Value |
|---|---|
| Ontology and version IRI | `urn:uuid:bf0a7a31-16f9-445d-bcf6-b2090557c9ce` · `urn:uuid:00f35e94-60ed-4e6b-bfcc-a5a8debde21b` |
| Release version | `0.1.0-draft.2`, approved |
| Formal artifact digests or revision | DEC-015, the validation reports, and the release checksum manifest in DEC-016. |
| Required verification report | [Stage 7 validation](validation-reports/run-2Ze9AI/report.json) and [exact instance checks](validation-reports/run-2Ze9AI/instance-check.json). CHECK-008 records both digests. |
| Approval | DEC-016 |
| Follow-on | [Frontend–backend bridge scope](../frontend_backend_bridge/development.md) |

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| CHECK-001 | 1 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 1`. Python `3.14.3` and `git show` checked the draft against the pinned source. | Pre-check input digest `6ccf2f330a742a34b49f27f1eef025472b69291e74d93ca9e479415c324a3207`. | Record structure and input stability passed. Checked three provisional CQ answer contracts, seven local links, eleven pinned source locations, manifest defaults, and checkpoint state. The formal checks are inapplicable at this stage. Q-001 and human review remain open. | [Draft validation report](validation-reports/run-pSnODk/report.json), SHA-256 `7f9e5dc5f8e5eb3fc65e54a1a8a31649d4178d741b3d7fe5f71fdb393b732a07`. |
| CHECK-002 | 1 | Same runner command, Node and Python versions as CHECK-001. Checked the CQ contracts against the manifest and inspected pinned source with `git show`. | Pre-check input digest `2ff63179866dc809cf8ed802e91c58b5199f2adfcdcf860724288c3cb75668bd`. | Record structure and input stability passed. The three unique CQ contracts match the manifest. Local links and eleven pinned source locations passed. Formal validation is inapplicable at this stage. | [Scope checkpoint report](validation-reports/run-fvvlqn/report.json), SHA-256 `e8e8c472e429e307440d190a0e6471b5900ec94d2e2f1f2566f4ff04170f4bde`. |
| CHECK-003 | 2 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 2`. Python `3.14.3` checked reviewed bytes, source digests, references, question coverage and backend declarations. `git show` checked form cancellation and its input guard. | Pre-check input digest `3002fdec2ef3ff9887bcae3e37693ad4722362ef8aff674821c0f133cef144ed`. | Record structure and input stability passed. The approved questions and manifest match the scope snapshot. Local links, neutral term declarations, backend property domains, form evidence and pinned digests passed. Formal schema and instance checks become applicable at later steps. | [Reuse checkpoint report](validation-reports/run-4dCrcl/report.json), SHA-256 `46794730bd5c987bc2600a9ddb67b029b408d1f7c22b58ec08c47df8ac7784e7`. |
| CHECK-004 | 3 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 3`. Python `3.14.3` compared approval snapshots, glossary references and backend definitions. `git show` checked the Narys examples. | Pre-check input digest `88eb3902f7f6e50dd164bd7ac1714cb2f74f5f24bc8bd4bdf92502f43ecbabd0`. Glossary SHA-256 in DEC-007. | Record structure and input stability passed. Checked sixteen unique terms, coverage of three CQs, six exact backend definitions and IRIs, ten pinned source spans, local links, and approved scope and reuse text. Formal schema and instance checks are inapplicable at this stage. | [Glossary checkpoint report](validation-reports/run-hCyqpp/report.json), SHA-256 `86bbe5f9eaa554940a6229f6aa2b65b51b359ad8733ab8b8b311a510516581da`. |
| CHECK-005 | 4 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 4`. Temurin `25.0.2+10-LTS`, Apache Jena `6.3.0`, and ROBOT `1.9.11` with HermiT. Python `3.14.3` checked the glossary, taxonomy, artifact digests and approval snapshots. | Pre-check input digest `d1d99172c9189ca59906521b3d4c378061db63c569889074c8417ac1d47b04d4`. The composition probe records both ontology digests. | Turtle parsing, OWL 2 DL and HermiT coherence passed for the standalone class model. Eight local definitions and six shared class identifiers match the glossary and taxonomy. The joined class model passed OWL 2 DL and HermiT. Witnesses kept the request separate from the receiving operation and the written expression separate from the resolved destination. A contradictory type assertion was rejected in the probe. Relationships, SHACL and CQ answers follow at later checkpoints. | [Class checkpoint report](validation-reports/run-QHKpjt/report.json), SHA-256 `353af6f3aea74e07efbcfde85e8088ce5841b8a032fa4cc97584a3edb2f79ed2`. [Class composition probe](validation-reports/run-QHKpjt/class-composition-check.json), SHA-256 `f75b282f49c3bc87c30baa495438f486a3c19c3b56b449f09023c4f19099c38f`. |
| CHECK-006 | 5 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 5`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Python `3.14.3`. | Pre-check input digest `48f4e124742b09f9d973fffc26fc6052dea2a4ca54bcbd0155880d5836232119`. Supplemental probe records the contract and both ontology digests. | Standalone Turtle, OWL 2 DL and HermiT checks passed. The approved class model and 14 shared signatures match. Pinned-source-based and synthetic query probes distinguished the admitted branch, evidenced skip, and known request with destination withheld. Joined reasoning preserved the outgoing request and receiving operation distinction. The contradictory backend method control failed as expected. SHACL and release fixture verification follow in Steps 6 and 7. | [Relationship checkpoint report](validation-reports/run-W5gwbx/report.json), SHA-256 `58b7f96340c9dfb4c4ca25465b8fabc089abe7131ec29f8d12520caf92a1b8ec`. [Property probes](validation-reports/run-W5gwbx/property-check.json), SHA-256 `ffc53cd16a697b5eedddfac6d7610475f3565f51f3a333f8364baf0072a87606`. |
| CHECK-007 | 6 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 6`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Python `3.14.3`. | Pre-check input digest `51f5fdb5673a9bf064958486ce5362efb546c959cdaba66d52b8d9473dfa78cb`. | Turtle, OWL 2 DL, HermiT, and SHACL checks passed. The resolved and partial probes conformed. The invalid probe returned all 17 expected findings on 15 focus nodes. Checked exact input bytes, local links, and the approved Step 5 ontology and contract. The probes are synthetic. Representative graphs and exact competency answers follow in Step 7. | [Constraint checkpoint report](validation-reports/run-lE3seS/report.json), SHA-256 `270059704525e4846c05234d7491de3305d507e0a78b74a9ad72169032a8f5fa`. |
| CHECK-008 | 7 | Node `v26.10.0`, `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/frontend/validation.json --stage 7` and `node packages/ontology/frontend/fixtures/representative/verify-instances.mjs`. Apache Jena `6.3.0`, ROBOT `1.9.11` with HermiT, and Temurin `25.0.2+10-LTS`. | Pre-check input digest `19187e044a3fed2dca5c1e4653a988aded6889bd749b1401ba45e8cfaf6f5974`. Exact supplemental inputs in the instance report. | OWL 2 DL, HermiT, SHACL, and all 11 ASK checks passed. All nine exact answer sets matched. Checked both source pins, graph spans, the Narys continuation order, and the precise native withholding delta. Negating the resolved edge was consistent with the withheld graph and contradicted the complete graph as expected. Source analysis was manual. Runtime and automated extraction were outside this check. | [Stage 7 validation](validation-reports/run-2Ze9AI/report.json), SHA-256 `6100298c110af95caa05123e4c1e6826153d1bdb2ab0873ba1e0353386a099fa`. [Exact instance checks](validation-reports/run-2Ze9AI/instance-check.json), SHA-256 `dd3fcaca29e135aba57fa6cf395222c37226754abb040ec7076485172aee03f2`. |

## Source register

The Narys source examples use commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`. The clause locations below identify source evidence at that revision.

| ID | Author / owner, title | URL or path | Version / revision and section | Evidence and limitations |
|---|---|---|---|---|
| S01 | Narys, approved standalone backend module | [Backend development record](../backend/development.md) | DEC-016, CQ-013–CQ-016 | The backend owns registered operations, mounted paths, handlers, and valid partial results. The frontend-to-backend binding remains future work. |
| S02 | Narys, workspace setup view and browser wiring | [Workspace surface](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace-surface.tsx) · [Architecture workspace](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace.tsx) | Pinned commit, `workspace-surface.tsx` L70–L73 and L364–L377, `workspace.tsx` L1, L170–L176 and L299–L306 | Form, blank guard, callback, and call into the request helper. Source supports the selected behavior path. |
| S03 | Narys, workspace request and server entry | [Workspace view client](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/ui/workspace-view-client.ts) · [Setup handler](../../../apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts) | Pinned commit, client L87–L96, handler L11–L17 and L39–L49 | Request method, destination and body. Server handler and input are useful for later composition. |
| S04 | Narys, approved backend–SQL bridge | [Bridge development record](../backend_sql_bridge/development.md) | DEC-015, module boundary and CQ-003 | Precedent for independent modules, a separate binding, and a valid partial result. |
| S05 | Narys, first workspace view | [Home page](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/page.tsx) | Pinned commit, L8–L15 and L47–L67 | The server reads the initial view and supplies it to the interactive workspace. Source example for the open rendering question. |
| S06 | Next.js, App Router documentation | [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers) | Viewed 2026-12-01, client boundary and route convention sections | Examples of framework-specific recognition rules. The generic frontend module describes their output in framework-independent terms. |
| S07 | Narys, approved standalone backend model | [OWL](../backend/ontology.ttl) · [SHACL](../backend/shapes.ttl) · [Approved release](../backend/development.md#final-release-checkpoint) | Version `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5`, `0.1.0-draft.2`. OWL SHA-256 `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56`. SHACL SHA-256 `8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b`. | Actual definitions, OWL domains and validation targets determine what can be reused. |
| S08 | WHATWG, DOM and HTML Living Standards | [DOM EventTarget](https://dom.spec.whatwg.org/#interface-eventtarget) · [HTML form submission](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#form-submission-algorithm) | Viewed 2026-12-01. DOM commit `ddfb52fde44069e2f77b839bdf114eeefc87e3f7`. HTML living edition displayed 2026-12-01. | Event binding and submit behavior. Source is still needed to establish which handler and condition apply. |
| S09 | WHATWG, Fetch and URL Living Standards | [Fetch requests](https://fetch.spec.whatwg.org/#requests) · [URL parsing](https://url.spec.whatwg.org/#url-parsing) | Viewed 2026-12-01. Fetch commit `d6b1dec85d149401525a3b0f16fe1022a8733218`. URL commit `4f461b81a748443b235840599cea6290df40329a`. | Outbound request fields and base-context requirements. |
| S10 | IETF, HTTP Semantics | [RFC 9110 §7.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-7.1) · [RFC 9110 §9](https://www.rfc-editor.org/rfc/rfc9110.html#section-9) | June 2022 | Request target and method semantics, also used by the backend module. |
| S11 | W3C, HTTP Vocabulary in RDF 1.0 | [Working Group Note](https://www.w3.org/TR/2017/NOTE-HTTP-in-RDF10-20170202/) | 2 February 2017, §§2.2.1, 3.10, 3.18 | Describes HTTP messages from exchanges. The vocabulary supplies no browser path or unresolved source binding. |
| S12 | W3C, PROV-O | [Recommendation](https://www.w3.org/TR/2013/REC-prov-o-20130430/#wasDerivedFrom) | 30 April 2013, derivation and qualified derivation | Provenance vocabulary. Source sufficiency remains a Narys check. |
| S13 | Narys, established ontology verification tools | [SQL local verification tools](../sql_database/development.md#local-verification-tools) | Tool versions and release digests in the approved SQL record | Reuse the offline commands and pinned toolchain for the relevant formal stages. |
| S14 | Narys, repository license | [LICENSE](../../../LICENSE) | Apache License 2.0. SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Repository license context. This step makes no distribution decision. |
| S15 | W3C, Shapes Constraint Language | [Recommendation](https://www.w3.org/TR/2017/REC-shacl-20170720/) | 20 July 2017, §§4–5 | SHACL Core constraints and SPARQL constraints over the submitted graph. |
| S16 | Narys, authored native DOM comparison | [Pinned native source](fixtures/representative/source/native-dom/) · [Evidence index](fixtures/representative/source-evidence.json) | Fixture revision `bdce509528b38fe0a941a9982918352b9a87944823e2191304b59a1ac70d3f62` | Native form listener, guard, request construction, and removable target configuration. The comparison describes source-defined behavior. |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| 2026-12-01 — Open frontend Step 1 | — | User requested a framework-agnostic frontend web app ontology for federation. | Scope, questions and Next.js follow-on recorded. | Q-001 open. |
| Prepare Step 1 approval checkpoint | DEC-001, DEC-002 | User requested to start the framework-agnostic frontend process. | DEC-003 puts option A and CQ-017 through CQ-019 up for review. | Step 1 awaits approval. |
| 2026-12-01 — Approve Step 1 | DEC-003 and checkpoint scope | User approved and requested continuation. | DEC-004 records approval of the reviewed scope and manifest. | Step 1 approved. |
| 2026-12-01 — Prepare Step 2 reuse checkpoint | DEC-004 | Compare the browser standards and existing ontology terms with the approved questions. | DEC-005 proposes shared neutral identifiers, browser-specific request facts and offline validation. | Step 2 awaits approval. |
| 2026-12-01 — Approve Step 2 | DEC-005 and reuse checkpoint | User approved and requested continuation. | DEC-006 records approval of the reviewed reuse plan and manifest. | Step 2 approved. |
| 2026-12-01 — Prepare Step 3 glossary checkpoint | DEC-006 | Derive the term register from the approved frontend questions and evidence cases. | DEC-007 proposes the vocabulary and preserves the six shared identities. | Step 3 awaits approval. |
| 2026-12-01 — Approve Step 3 | DEC-007 and glossary checkpoint | User approved and requested continuation. | DEC-008 records approval of the reviewed glossary, record and manifest. | Step 3 approved. |
| 2026-12-01 — Prepare Step 4 class checkpoint | DEC-008 | Give domain concepts class identities and retain the established shared identifiers. | DEC-009 proposes the class model and taxonomy. | Step 4 awaits approval. |
| 2026-12-01 — Approve Step 4 | DEC-009 and class checkpoint | User approved and requested continuation. | DEC-010 records approval and exact snapshots. | Step 4 approved. |
| 2026-12-01 — Prepare Step 5 relationship checkpoint | DEC-010 | Trace the approved action through the request and its evidence. | DEC-011 proposes the property declarations and operational contract. | Step 5 awaits approval. |
| 2026-12-01 — Approve Step 5 | DEC-011 and relationship checkpoint | User approved and requested continuation. | DEC-012 records approval and exact snapshots. | Step 5 approved. |
| 2026-12-01 — Prepare Step 6 constraint checkpoint | DEC-012 | Validate admitted claims and preserve legal gaps. | DEC-013 proposes SHACL shapes, facets and synthetic probes. | Step 6 awaits approval. |
| 2026-12-01 — Approve Step 6 | DEC-013 and constraint checkpoint | User approved and requested representative fixtures and three competency checks. | DEC-014 records approval and exact snapshots. | Step 6 approved. |
| 2026-12-01 — Prepare Step 7 release checkpoint | DEC-014 | Exercise the selected source model with pinned Narys and native DOM examples. | DEC-015 proposes representative graphs, exact query answers and a legal unresolved case. | Step 7 awaits approval. |
| 2026-12-01 — Approve standalone frontend release | DEC-015 and CHECK-008 | User approved the candidate and asked to record the approval. | DEC-016 records the checked release and reviewed files. | Step 7 approved. |


## Software federation integration — 2026-12-04

The requested foundation migration is applied in the working ontology. See [integration notes](software-integration.md) and [federation integration record](../software/development.md#federation-integration). Historical approval references and report files remain unchanged. The new ontology version and composed schema require fresh release validation.
