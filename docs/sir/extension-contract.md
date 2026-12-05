# Narys — SIR specialist ontology extension contract

Status: proposed logical contract, for review. Not a serialization schema, database migration, extraction prompt or implementation.

## 1. Purpose and authority

Extend the approved foundational SIR without introducing a second graph, competing software identities or arbitrary graph types. The formal ontology federation defines class and property meaning; the SIR specification defines their representation and stricter admission policies. Canvas projection remains separate.

Use these four files together:

- `sir-record-catalogue.md`: foundational logical contracts.
- `ontology-mapping.json`: exact foundational term mapping.
- `extension-contract.md`: this extension policy.
- `extension-registry.json`: exact specialist vocabulary and proposed logical mapping.

The registry is based on the integrated ontology federation and the subsequent generic module-constraint update. It pins the manifest, core mapping, and authored ontology and shape digests for every specialist module. The local authored schemas, not the historical documentation or generated composed schemas, determine term ownership. Local shapes and integrity queries determine the applicable validation obligations. No ontology file or application source file is modified by this package.

## 2. Representation and identity

There is one normalized SIR snapshot, one record ID namespace within the repository revision, and one canonical identity per referent and applicable context. Specialist classifications do not determine canonical identity. A qualified relationship has its own identity when its context, evidence or meaning makes it a distinct knowledge record.

The registered class representation modes are:

| Mode | Rule | Example |
|---|---|---|
| `facet-only` | Attach the specialist classification and fields to the existing record with the most specific concrete foundational base type. | `backend.HttpOperation` on `Operation` |
| `specialist-record` | Establish a primary record for a distinct domain concept or qualified finding. Retain the inherited classification without creating another record. | `sql_database.Table`, `auth.AuthorizationGate`, `backend_sql_bridge.WriteClaim` |
| `record-or-facet` | Select a primary specialist record if the participant is distinct; attach an explicitly compatible facet to an established canonical record only when identity is supported. | `sql_database.Repository`, `background_work_and_events.WorkDefinition` |

A facet has no independent software instance ID. It contributes registered types, typed fields and provenance to the existing record. A qualified finding is not a facet merely because it refers to an existing element. E.g. an authorization gate in an applicable request/permission context is distinct from the source decision or invocation that implements it. `has gate behavior` connects them.

Choose a primary concrete kind for each record before publication. Prefer the appropriate concrete foundational kind where a registered facet permits it; otherwise select the most specific supported specialist kind. Within a specialist inheritance chain, do not instantiate the superclass separately. A `Table` is a `NamedRelation`, `RelationalSchemaObject` and `StructuralElement` through inheritance. A `HumanPrincipal` is a `Principal`. Generic specialist classes may themselves be primary kinds when a more specific classification is not established. The foundational abstract type families remain non-instantiable.

For registered compatible incomparable classifications (e.g. one SQL participant that serves as client and driver), use a deterministic primary-kind tie break by registered class IRI, retaining the other classification as a facet. This is a serialization policy, not ontology subsumption. Do not equate entities because they share a name, span or role. Do not create two IDs for a known identical participant merely because the currently registered class combination is unsupported. Hold back the unsupported classification and record the coverage gap; expand the registry through a reviewed change if needed. No arbitrary class list supplied by the agent is permitted.

Within a revision, identity reconciliation must preserve record IDs when additional compatible classification becomes known. Across revisions use the separate continuity model. Identity bases in the registry are logical identity requirements, not final hash algorithms. The later schema and identity allocator will encode the exact canonical keys and source/configuration discriminators. Descriptions, classifications, labels, display choices and the resolution of an initially unresolved reference must not independently generate a competing identity.

## 3. Typed facets and contextual records

### Explicit foundational specializations

| Specialist kind | Canonical primary kind |
|---|---|
| `backend.HttpBackendApplication` | `Application` |
| `backend.HttpOperation` | `Operation` |
| `backend.HttpRequestInput` | `OperationInput` |
| `backend.DeclaredHttpResponse` | `DeclaredOutcome` |
| `backend.HttpHandlerReference` | `WrittenCallableReference` |
| `frontend.WebFrontend` | `Application` |
| `sql_database.SqlDatabase` | `DataResource` |
| `nextjs_app_router.RouteHandlerFile` | `SourceModule` |

The same application may carry frontend and backend facets only if the boundaries actually coincide. A single repository does not establish that fact. A Next.js Route Handler file keeps the same source-module identity; framework registration evidence is a separate finding in a checked application context. The source module is not re-created for every route or application context.

### Conditional identity reuse

The SQL integration contract explicitly permits reuse of a structural participant's identity where it denotes the same source-defined participant. Apply this to Data access layer, Repository, ORM, Database client, Database driver and Migration runner. A source class that implements a distinct conceptual repository boundary may instead be linked using the existing `has data access implementation` property. A method, class, module or configured resource is not a repository merely because its name contains `Repository`. The same SQL client/driver participant may carry multiple compatible roles when source proves it.

The background-work integration contract likewise permits Work definition and Operation to share identity when they denote the same capability. Otherwise link them with `has work operation`. Work handler, admission and retry policy keep contextual identities and reference the canonical callable, call site or behavior respectively.

The registry proposes one additional conditional co-classification: a SQL Guard condition may share the core GuardCondition record only when the SQL role is explicitly `execution`, the source predicate and its applicable scope are identical, and both contracts are satisfied. This is not a new OWL equivalence. A SQL row filter is not a generic control-flow predicate. Distinct scopes require distinct contextual guard records. The two Guard condition class IRIs and their properties remain different; identical labels are never a mapping rule.

## 4. Property mapping and normalization

Every authored specialist object or datatype property has one registered representation. No free-text edge type, arbitrary `metadata` map or dynamically derived type is allowed. The registry records a stable module-qualified logical field or association discriminator. These names are inputs to the upcoming schema generator; they are not yet a wire format.

| Representation | Storage contract | Example |
|---|---|---|
| `literal-field` | Typed value on its subject, or on its registered specialist facet/property fragment. | `backend.httpMethod`, `sql_database.declaredNullability` |
| `reference-field` | Intrinsic typed reference(s) on a subject or facet/property fragment. | `frontend.requestCallSite`, `backend_sql_bridge.sqlWriteEffect` |
| `typed-association` | Independent binary relationship record with registered kind, source, target, context and evidence as applicable. | `backend.HasHttpRequestInput`, `sql_database.HasColumn` |

A property extension does not require an additional specialist class on its subject when the ontology already allows a foundational class as its domain. For example, `nextjs_app_router.checkedApplication` may qualify a core `ModuleReferenceResolution`; it does not create another resolution record or a fictitious Next.js resolution class. Similarly, a backend unresolved-detail property can qualify an admissible core reference/binding. Generate explicit typed fragments for such properties, constrained by the admitted subject types. Fields only apply where their registered property domain and local shapes permit them.

`allowedSubjectClassIris` and `allowedTargetClassIris` represent admissible endpoints, including registered subclass membership. Exact OWL domain/range expressions are retained separately. Where OWL intentionally omits a domain, the registry uses the scoped SHACL/domain contract. For SQL `declared name`, the source shape is unscoped apart from the IRI/string requirements; this SIR deliberately restricts that property to records classified as SQL participants. This is an application admission restriction, not a change to the ontology. The registry includes datatype information, direct property-shape metadata and targeting context. Conditional min/max counts, alternatives and constraints must be compiled or checked in their original context, not flattened into a global required field. The pinned SHACL graph and integrity queries remain authoritative; the extracted metadata is not a complete SHACL implementation.

Each association/reference/literal represents exactly one ontology fact. Deduplicate repeated assertions and merge supporting provenance without losing distinct contexts. If a specialist predicate is a subproperty of a core predicate, store the more specific assertion and derive the inherited generic view. Example: `backend.HasHttpRequestInput` implies the core operation-input relationship. Do not store duplicate generic relationships merely to satisfy the view. If a separately established generic assertion has additional provenance, retain that provenance on the normalized assertion/view; a genuinely different generic relationship remains independent. Preserve the specialized predicate for RDF serialization. Likewise, preserve qualified path/scope/target/transition evidence and derive generic source evidence when the formal subproperty relation establishes it. Do not replace role-specific evidence with an unqualified span list. Do not assume equivalence or subproperty relationships that the ontology does not declare. For example, `has column` can participate in a structural projection without inventing a formal `has structural part` assertion.

The registry distinguishes 72 literal properties, 95 intrinsic reference properties and 73 independent association properties. The choice of field vs association is a logical representation policy, not an OWL axiom. An intrinsic reference can be indexed for reverse adjacency without maintaining a second authoritative graph edge. Qualified bridge findings remain records; their participant/evidence properties are reference fields.

## 5. Module-specific contracts

The following contracts explain the modelling decisions. The JSON registry enumerates every named specialist class and property, with its exact UUID, definition, classification, field/association name, eligible endpoint types, source/version metadata, and direct SHACL constraint references.

### 5.1 Backend

Retain source-defined route declarations, registrations, mount contexts and data-access handoffs as independent contextual records. A method-specific mounted HTTP operation is a core Operation with a facet. Its identity includes application, registration context, method and effective mounted path, not merely its handler function. One callable may implement multiple operations. A selected BehaviorPath is a core record referring to a finite, source-supported selected trace; it does not replace the canonical CFG. A data-access handoff is tied to the selected path segment and binding, not a duplicate CallSite. A handler reference is not a resolved target. Unresolved target knowledge remains explicit.

### 5.2 Frontend

Reuse core Application, Callable, CallSite and BehaviorPath. A User interface element is a source occurrence in context, not automatically a component declaration. User action, Event handler binding and Outbound HTTP request preserve their separate identities. The same written invocation can produce different request findings in different effective method/target/input contexts. Written destinations and resolved destinations are distinct facts. An unresolved target does not erase the invocation. Explicitly model supported path initiation and skipping; absence of an initiation edge is not a skip claim. No source declaration proves that a request was delivered.

### 5.3 SQL database

A logical SQL database specializes DataResource; it does not prove a running deployment. Preserve schema namespace, table, column, index, key terms, constraints and triggers using their specialist identities. The schema-object hierarchy is inherited, not duplicated. Table identity includes database allocation and namespace. Column identity includes its relation. An ORM model is not a table; a SQL statement definition is not a source call site, a statement execution or a result. A statement effect records a possible action with its written target and context; a resolved target needs source evidence. SQL guard, transaction scope and foreign-key pair/ordinal semantics are preserved. Do not invent row instances, affected-row counts, committed transactions, live connection state or applied migration history from static source. SQL execution/row/result and migration-application concepts are representable for explicitly authored scenarios or future independently observed data; the repository extractor must not present them as observed. Do not introduce a telemetry ingestion subsystem for the MVP.

### 5.4 Authentication and authorization

Preserve contextual Principal, Access role, Protected operation/resource, Authorization condition/gate, request identity binding, sign-in path, credential issuance/use, external account binding and role assignment records. Link the authorization gate to existing behavior, protected capability to an existing Operation, and authorization condition to a source GuardCondition when supported. A permission check is not a second invocation. Authenticated identity is not authorization. A requested permission is not an allowed outcome. Static code must not imply a real user, live session, credential material or actual sign-in. Store only safe, source-derived designations and descriptions, never secret values. Preserve resolved/unresolved identity and credential bindings, selected conditions and outcomes, and the appropriate context.

### 5.5 Background work and events

Distinguish reusable Work definition, contextual Work admission, Work handler, Worker binding, Retry policy and Trigger from possible Work item, Work attempt, Delivery, Receipt, Execution lease, Work output and Published effect. Use the existing source-backed cross-links to core operations, call sites, callables and behavior. A retry policy does not prove a loop, and a handler binding does not prove runtime dispatch. Source-described scenarios can illustrate eligibility, retries and publication; they do not prove observed attempts, leases, deliveries, output or successful publication. Preserve path, scope, target and transition evidence roles. A publication effect and a work output are different referents.

### 5.6 Next.js App Router

Module, written module reference and module-reference resolution remain core records. The specialist ontology owns contextual entry, component-use, supplied-prop, client/server module-use and route-registration evidence records. Route Handler file is a SourceModule facet. A module can be used in several entry/client/server contexts without duplicating its identity. A checked application is a qualifier on eligible records, including core module-reference resolutions, where the extension requires it. A resolved type-only reference is not a runtime dependency. Preserve selected resolution chains; do not infer client execution from JSX or a successful import alone. Generic module reference constraints apply from `software` independently of Next.js. The Next.js shapes enforce specialist application context, route and client/server semantics. Do not use the historical compatibility-only profile as the canonical admission contract.

### 5.7 Bridge ontologies

All three bridges are independent qualified finding records. They reference existing records across modules; they never create replacement callables, operations, tables, guards or paths.

| Qualified kind | Meaning and identity | Key restriction |
|---|---|---|
| `backend_sql_bridge.WriteClaim` | Selected backend handoff + particular SQL statement effect. | Requires applicable path/effect evidence. Table resolution may remain open; generic persistence does not establish a write. |
| `frontend_backend_bridge.ReceiverAssessment` | Particular outbound request + assessed browser/application context. | A possible receiver, unresolved target and resolved receiver are distinct knowledge states. Do not infer a resolved operation from a matching URL string. |
| `auth_backend_bridge.AuthHandoffAssessment` | HTTP operation + selected path + auth call site + assessed auth use. | Keep identity lookup and permission check distinctions. A target link alone does not establish the contextual auth handoff. |

Reference qualified evidence individually. A resolved bridge requires the applicable participant bindings and supporting evidence. When the contract permits unresolved findings, preserve the known participants and explicitly withhold unsupported links. If a required fact cannot be supported, do not publish a nonconforming finding; retain the independently established facts and an analysis gap.

## 6. Extension selection, loading and admission

1. Pin the snapshot's repository/revision, SIR schema and exact ontology federation digest. Load the reviewed foundation mapping and specialist registry with matching digests.
2. Select the applicable specialist modules based on source evidence; include their transitive dependency closure. The core is always present. Bridge modules participate only when their domain participants and the corresponding analysis need are present. Module selection is not evidence that every class in that module exists.
3. Compile a closed, versioned set of record/facet/association/field contracts from the reviewed logical mappings. Use registered shapes and explicit domain invariants. An ontology file is not executable plugin code; do not dynamically generate permissive schemas from agent-supplied ontology labels or arbitrary ontology documents. Keep core contracts unchanged when loading extensions.
4. Admit deterministic source identities and source-supported structural facts. Accept specialist extraction contributions in bounded batches; resolve temporary handles to canonical IDs. Reconcile compatible facets and shared facts before publication. The semantic extractor cannot override deterministic source facts or fabricate participant IDs.
5. Validate record shapes, registered class compatibility, subject/target types, cardinalities, qualified evidence, identity and context invariants, applicable SHACL and integrity queries, and source support. A model can be partial but still must conform to every applicable mandatory restriction on a record it actually publishes. Do not reinterpret a required field as optional simply because extraction is incomplete.
6. Publish an immutable canonical snapshot only after its admission gates pass. Coverage describes the analyzed scopes, selected modules, withheld facts and known gaps. Inapplicable and unassessed concepts must not appear as negative findings. New versions or enrichment runs produce new snapshots, not silent mutation of published snapshots.
7. Project the canonical graph into architecture, behavior, source and comparison views. Presentation capabilities are not part of this registry. A registered ontology class need not become a canvas node.

When a module is added, changed or removed, update the registry and its pinned hashes; review any changed class/field mappings and identity policies; regenerate typed contracts; run compatibility, ontology-equivalence and golden-fixture tests; publish a new schema/registry version. An unsupported module or property is an explicit admission/coverage problem, not an arbitrary fallback graph kind. Keep old snapshots reproducible with their own schema/ontology pins; do not silently reinterpret them with a new registry.

## 7. Worked examples (logical, not final JSON)

### One application operation with an HTTP facet

- Canonical ID `operation-01`: kind `Operation`.
- Facet `backend.HttpOperation`: `backend.httpMethod = POST`, `backend.mountedPathTemplate = /accounts`.
- Separate `Callable` for implementation; connect with the core `ImplementedBy` association.
- A backend request-input association connects the HTTP operation to one core `OperationInput` carrying `backend.HttpRequestInput`. The generic operation-input view is derived, not a second asserted relationship.

### Source invocation and contextual persistence

- Canonical ID `save-call`: core `CallSite`, written target reference and verified span.
- Core SemanticRoleClaim: persistence (inferred from source context, unless stronger evidence supports it).
- If a repository class is established to be the same SQL Repository participant, attach a `sql_database.Repository` facet to its existing structural ID. Otherwise keep a distinct SQL abstraction with `sql_database.HasDataAccessImplementation` connecting it to the implementation.
- If SQL is actually established, add a distinct `sql_database.SqlStatementDefinition` and `sql_database.StatementEffect`, plus the supported `sql_database.HasStatementInvocation` association to `save-call`. Preserve target reference and resolution.
- Add `backend_sql_bridge.WriteClaim` only for an evidenced selected handoff reaching that effect. An absent SQL implementation remains an analysis gap; no claim is invented.

### One module, multiple execution contexts

- Canonical `SourceModule` for the file at the pinned revision.
- `nextjs_app_router.RouteHandlerFile` facet only if the file convention is established.
- Separate `nextjs_app_router.ModuleUseInContext` records for distinct selected client/server uses, linked to the same module.
- Generic `ModuleReferenceResolution` records can carry `nextjs_app_router.checkedApplication` where applicable. No duplicate module or resolution identity is created.

## 8. Inventory and verification

| Module | Classes | Properties |
|---|---:|---:|
| backend | 9 | 19 |
| frontend | 8 | 21 |
| sql_database | 44 | 71 |
| auth | 17 | 40 |
| background_work_and_events | 14 | 38 |
| nextjs_app_router | 7 | 24 |
| backend_sql_bridge | 1 | 5 |
| frontend_backend_bridge | 1 | 9 |
| auth_backend_bridge | 1 | 13 |
| Total extensions | 102 | 240 |
| Foundation | 52 | 80 |
| Total federation | 154 | 320 |

The extension catalogue maps eight facet-only classes, eight record-or-facet classes, and 86 specialist-record classes. All three bridge classes are qualified findings among the specialist records. The six existing core semantic role individuals remain unchanged. No specialist module currently declares additional named role individuals. The extension contract does not turn SQL Repository or Authorization gate into new core semantic roles.

Checks actually performed using the supplied authored ontology files and updated shapes:

- Exact registry coverage of all 102 named specialist classes and 240 specialist properties, plus exact foundational mapping coverage (52 classes, 80 properties).
- Verified ontology ownership, named superclass and property endpoint references, dependency closure, subproperty references and available manifest digest pins. All local authored shape digests are recorded.
- Confirmed unique registered class names and per-module field keys; every specialist property has local property-shape metadata.
- Parsed/scanned 97 Turtle fixture files, including negative cases and the latest module-constraint overlay: 4,810 named ontology class assertions and 21,148 ontology predicate assertions; no unknown term occurrence.
- Separate endpoint/literal scan over 76 fixture files excluding filenames/paths marked invalid, malformed or negative: 2,880 specialist property assertions, 4,727 locally typed endpoints (including inherited named classes), 978 literal assertions, zero observed endpoint or datatype mismatches. Another 55 endpoint occurrences lacked a local asserted class, often because the file is a partial overlay; those endpoint occurrences were not validated by this scan.

These are static inventory and mapping checks. They do not prove fixture conformance, source accuracy, codec equivalence, all conditional SHACL constraints or OWL consistency. The full pinned ontology toolchain, generated schemas/codec, SIR invariant tests, cross-revision identity tests and extraction evaluation remain outstanding. Historical Next.js compatibility/ContextEntry issues are not addressed by this SIR-only package. The registry includes proposed identity/representation policies for approval; neither the ontology nor production application has been changed.

## 9. Next deliverable

After approving this contract, specify and implement the complete TypeScript domain model and JSON Schema: immutable snapshot envelope, branded IDs and context values, closed discriminated record/facet/association unions, strict validation, bounded extraction batch contract and the ontology codec. Start from the approved foundational types and the registry; do not design a competing permissive property graph. Then serialize the bank-account golden fixture, verify equivalence, and add specialist coverage with existing ontology fixtures. Only after that proceed to persistence, deterministic projection and extraction redesign.
