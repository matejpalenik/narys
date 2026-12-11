# Ontology development record for the auth–backend bridge

- Record format: 1
- Ontology slug: `auth_backend_bridge`
- Owner: Narys product owner for scope and approval. Module maintainer open.
- Working directory: `packages/ontology/auth_backend_bridge/`
- Current stage: 7
- Next action: Run the integrated release validation and review the software migration.
- Release: `0.1.0-draft.3` — software integration draft; previous approvals below are historical. Revalidation pending.

## Current checkpoints (previous approved snapshot)

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | approved | DEC-002. [Reviewed record](validation-reports/run-G071d4/approved-record.txt), SHA-256 `92a4af3403e0069675a3d92e4a79c48434d377cdaf736781c9e0cd7a9edb7932`. [Reviewed manifest](validation-reports/run-G071d4/approved-manifest.txt), SHA-256 `b331f5a0aaa7042201430912c860ccac50260bf9e4b39e283c812d649a1f2637`. | DEC-003, 2026-12-01 | CHECK-001 passed |
| 2 — Reuse | approved | DEC-004. [Reviewed record](validation-reports/run-DIbEp7/approved-record.txt), SHA-256 `793f511ef35bdecc439ce8f7a3c6ddc6881093151d51c23de2555d42f073b19a`. [Reviewed manifest](validation-reports/run-DIbEp7/approved-manifest.txt), SHA-256 `b331f5a0aaa7042201430912c860ccac50260bf9e4b39e283c812d649a1f2637`. | DEC-005, 2026-12-01 | CHECK-002 passed |
| 3 — Terms | approved | DEC-006. [Reviewed record](validation-reports/run-1t23R4/approved-record.txt), SHA-256 `353094ec73d522ea392c868ef96e8d84679a6b4715f006483542a5a1ecbafb3d`. [Reviewed glossary](validation-reports/run-1t23R4/approved-glossary.txt), SHA-256 `b38a44b464a8a99d5ff338c6af49827b9acb8287d299d7f512313de514678a28`. [Reviewed manifest](validation-reports/run-1t23R4/approved-manifest.txt), SHA-256 `b331f5a0aaa7042201430912c860ccac50260bf9e4b39e283c812d649a1f2637`. | DEC-007, 2026-12-01 | CHECK-003 passed |
| 4 — Classes | approved | DEC-008. [Reviewed record](validation-reports/run-3eJKgH/approved-record.txt), SHA-256 `257aa1392feb9ca3394e2bd84aff8de8aff8fe613c3b11395d39dfe1fba60dc2`. Reviewed class snapshots below. | DEC-009, 2026-12-01 | CHECK-004 passed |
| 5 — Properties | approved | DEC-010. [Reviewed record](validation-reports/run-dMKPaw/approved-record.txt), SHA-256 `a49e080d2a26a178edb6e099a2aa7a75c471bc6f5633edd0ac6d2d1f793e96d5`. Reviewed relationship snapshots below. | DEC-011, 2026-12-02 | CHECK-005 passed |
| 6 — Facets | approved | DEC-012. [Reviewed record](validation-reports/run-MaH4LS/approved-record.txt), SHA-256 `36d4119319851bccd2ee4c227216aa836fbf0c8e490c3043c6ac2ab24fc3c7bb`. Approved artifacts in DEC-013. | DEC-013, 2026-12-02 | CHECK-006 passed |
| 7 — Instances | approved | DEC-014. [Reviewed record](validation-reports/run-VGmyPW/approved-record.txt), SHA-256 `f9a1d69c2e2892efe8c2ecc1399820a9d42a2173e76206120780533ac7bac33d`. Reviewed release artifacts in DEC-015. | DEC-015, 2026-12-02 | CHECK-007 passed |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Proposed scope |
|---|---|
| Domain | Source-defined connections from a registered backend HTTP operation to the request identity lookup and authorization check that its handler can use on a selected path. |
| Purpose and users | Let engineers and coding agents start from an endpoint in the Narys map, see which auth checks apply on the selected path, and inspect the pinned source for each cross-module connection. This supports code comprehension and review. |
| First case | In `@narys/app` at commit `f262cd016389982f9e8426c2d16a8650f1e5fce7`, use `POST /api/workspaces/{workspaceId}/setup`. Identify its exported `POST` handler in the checked App Router context. S04–S05. |
| Level of abstraction | One registered HTTP operation and a selected path at a pinned revision. Trace the handler inputs that carry request identity and resource scope into the applicable protected operation. Show the auth facts supplied by the standalone module and the source that connects them to this operation and path. |
| Module ownership | The backend owns HTTP operations, registration, handlers and request behavior. Auth owns request identity, session and authorization semantics. The bridge owns evidence that the selected backend path uses the relevant auth facts. Both approved modules remain independently usable and verifiable. The bridge can refer to their existing entities without adding requirements or dependencies in either direction between them. Decide the formal reuse mechanism in Step 2. S01–S04. |
| In scope | The handler passes request headers into the Better Auth session lookup. Its admitted command path carries the session ID or null, workspace ID and repository context into the `configure` check. Explain the difference between a request that returns before calling the command and a command that fails authorization. Keep partial results when a decisive binding is withheld. Include a same-method, same-path comparison in another application. S05–S09. |
| Exposure of conditions | For a linked setup gate, surface the existing auth module's active session, applicable maintainer role and repository verification conditions. Include the conditional bootstrap role when the source path supports it. A passed gate permits the command to continue. Confirming setup, publication or job creation requires further evidence. S07–S09. |
| Out of scope | Enumerating every API route, new policy languages, credentials and secrets, deployed routing or sessions, policy enforcement, worker identity, replaying login, automatic extraction, frontend-to-backend request matching, and post-authorization persistence or queue effects. |
| Evidence and limits | Require evidence for the selected application, method, mounted route, handler, applicable branch and each call or data-flow binding used in the claim. A matching path, permission name or policy definition elsewhere leaves the association unresolved. Missing evidence does not establish a denial or a public route. The initial evaluation is on pinned source and authored controls. |

### Competency questions

| ID | Question and consumer | Scope and information needed | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-030 | Which session lookup and authorization check can the setup endpoint reach, and how are they connected? Engineer following HTTP to auth in the graph. | The registered setup POST, its handler, per-request service construction, session lookup, command call, session and resource arguments, and the injected authorization implementation in `@narys/app`. | Return the pinned operation and handler, the request-header lookup through `auth.api.getSession`, and the `WorkspaceAccess.authorize` gate selected through `WorkspaceCommands.configure` on the command path. Show the session ID or null and the workspace and repository context carried into the check. Return one supported session handoff and one selected permission-gate handoff for that path, each with decisive source spans. | Check application and route identity, the header and session-ID data flow, command and access wiring, and the call requesting `configure`. At Step 7, compare the exact handoff set and source roles. S04–S09. | Yes |
| CQ-031 | What can stop the setup request before the permission check, and what does the linked check require once reached? Engineer inspecting why the protected path can proceed or stop. | Select the origin-rejected path and the path admitted to the configuration command. On the latter, use the approved auth gate and the command's maintainer requirement under a stated scenario. | The rejected-origin path can perform the session lookup and then return HTTP 403 with zero calls to the workspace authorization gate. On the admitted command path, a missing or expired session takes the session-denial branch, a viewer cannot configure, and proceeding past authorization requires the effective maintainer role and repository verification for the selected scope. Preserve the conditional bootstrap route to that role. Explain authorization as a condition for continuation. | Check the origin branch, source order, call to the gate, gate conditions and command result handling. In the later fixtures, compare rejected, viewer and eligible maintainer paths. Query for zero gate use on the early return and require the expected conditions and conditional authorization results on the command path. S05–S09. | Yes |
| CQ-032 | What can the graph show if the link to the auth policy cannot be established? Engineer assessing incomplete or ambiguous evidence. | Compare the complete case with the command-to-gate binding withheld. Use an authored control with the same method and mounted path in a second application at the same revision. | Preserve the supported route, handler, request-session link and evidence when the concrete gate target is withheld. Return zero resolved operation-to-gate handoffs in that variant. An independently known auth policy remains inspectable. With both apps present, attach the verified gate only to the supported setup path. The second app cannot inherit it from the route string. | Hold source revision, method and path equal in the comparison. Withhold the injected access implementation link in the partial case. Check retained identities and evidence, no resolved gate for the partial or wrong-app case, and the exact supported association in the full case. S02–S08. | Yes |

At Step 7, compare standalone answers before and after the composition for the covered entities. Validate the source evidence for each admitted bridge claim. Run an authored comparison as a portability check alongside the real Narys case. The bridge should remain usable with different session and permission implementations when they supply the required evidence.

### Interview and decisions

**DEC-001 — Open the auth–backend bridge.** On 2026-12-01, the user asked to start Step 1 using the pinned Narys workspace setup endpoint to connect the HTTP operation to its session and permission checks, with both modules independent.

**DEC-002 — Proposed scope checkpoint.** Cover CQ-030 through CQ-032 on the selected setup paths. Use the bridge to show the request session lookup and link the concrete permission check only when the handler path, forwarded context and access implementation support it. Stop at authorization and its implication for continuing the command. Keep both partial and wrong-application cases in the acceptance scope.

**DEC-003 — Approve Step 1.** On 2026-12-01, the user said “OK yes, I approve DEC-002.” The user requested Step 2 and reiterated that the auth and backend modules must remain independent. The checkpoint table identifies the reviewed artifacts.

#### Q-001 — Where the first bridge ends

- Question — Do you approve the proposed Step 1 scope through the setup permission decision, or should the boundary change?
- Alternatives and example — The bounded scope explains why the route can look up a session and return an origin error before reaching the workspace gate. A wider scope would follow an authorized setup into publication, job creation and persistence. Those effects would require additional evidence and questions.
- Answer — The user approved DEC-002 without changing scope. See DEC-003.
- Evidence — S01–S09.

## Step 2 — Consider reuse

### Reuse by competency question

| Need | Reuse from the standalone modules | What the bridge needs to add |
|---|---|---|
| Identify the registered operation and path (CQ-030–032). | Backend owns the HTTP backend application, route registration, HTTP operation, handler binding, and selected behavior path. Use `has HTTP handler binding` and `has behavior path` in their existing roles. Use backend call sites and target bindings for source-supported calls. S03. | Tie each proposed handoff to the exact operation, application, handler and behavior path. A shared revision, method and path in a second application supplies no evidence of the handoff. |
| Find the session lookup (CQ-030–032). | Auth owns the request identity binding, application session and principal. `uses application session` and `identifies request principal` describe the auth-side association when supported. S02. | Tie the request headers and lookup site on the selected backend path to the auth binding. The bridge can identify which lookup the path reaches even when that lookup's session or principal association is unresolved. |
| Find the permission gate and explain its conditions (CQ-030–032). | Auth owns the authorization gate, protected operation, protected resource, permission, conditions and outcomes. `guards operation` points to the auth protected operation. `evaluates request identity` points to the auth binding. S02. | Record the source evidence linking the selected path to this concrete gate, including command dispatch, the access implementation and the forwarded session, workspace and repository context. Keep the backend HTTP operation and the auth protected operation as separate referents. |
| Explain an early return or an unresolved target (CQ-031–032). | Backend owns guard requirements and declared HTTP responses. Auth owns the meaning of its binding status and authorization outcome. S02–S03, S05–S09. | Keep evidence that a known path stops before the gate distinct from a missing link to a gate that the path may call. Preserve a supported session handoff in either case. An HTTP 403 can come from the origin guard. An allow outcome at the selected gate only permits the configuration command to continue. |
| Pin the evidence for each path and association (CQ-030–032). | Reuse the two shared source classes, Source revision and Source span, and their seven shared properties. `has source evidence` has a Source span range and no global domain. S02–S03. | Require evidence for each role in a handoff, such as route identity, branch, forwarded request context or implementation binding. Source coordinates identify the cited code. The bridge's evidence must also establish how that code supports the claim. |

Auth's `has binding resolution` triggers its standalone binding shape. Keep that status on auth bindings and give bridge handoffs their own resolution semantics. Three questions remain independent. Can the selected HTTP path be linked to the lookup or gate? Can the auth binding be linked to a session or principal? What result does the declared gate produce for a supported scenario? S02, S10.

The shared evidence terms originated in backend and are already declared in the standalone auth schema. Both owner shape sets target subjects of `has source evidence`, so validation takes each owner's assertions as a separate input. The bridge can reuse the same property and validate its own handoff evidence with the participating facts. S02–S03, S10.

### Options and recommendation

| Approach | Decision and reason |
|---|---|
| Qualify each cross-module handoff with the selected path and its evidence. | **Recommend.** The Narys setup route performs the lookup on the rejected-origin path, while the concrete `configure` gate belongs to the admitted command path. The evidence and resolution for these links can differ. This follows W3C's n-ary relation pattern. S05–S09, S12. |
| Assert a direct HTTP operation-to-gate edge as the authoritative fact. | Decline. The same HTTP operation has multiple paths, including one that exits before calling the gate. A UI can derive an edge for a selected path from its supported handoff. |
| Equate HTTP operation with protected operation, or merge the owner modules into a new canonical schema. | Decline. A protected command can be called from different operations. The two modules already own different concepts and make independent release decisions. |
| Use OpenAPI security declarations or import an HTTP or provenance vocabulary. | Reference only. OpenAPI describes an operation's security requirements for consumers. HTTP in RDF describes messages. PROV-O gives general derivation terms. The approved Narys schemas already cover the required entities and source coordinates. None establishes a source-backed path to the concrete workspace gate. S13–S15. |

### Dependencies and offline composition

Use the following approved artifacts as inputs. Auth and backend remain independently governed and validated. The bridge references their existing IRIs and adds its own terms under its own ontology IRI. It adds no reverse imports or dependencies. The frontend and Next.js records in S04 identify the first case and supply source context.

| Owner | Approved version | Ontology IRI | Version IRI | OWL SHA-256 | SHACL SHA-256 |
|---|---|---|---|---|---|
| Auth | DEC-016, `0.1.0-draft.3` | `urn:uuid:a5832d3a-91df-4692-b0d8-494b2815a0b7` | `urn:uuid:36fac54a-f48c-4ece-b23d-0993ba49cd1d` | `67998ed000c46dc1c7d6d98797ff129e11f4780ecc73ba31fdad37770a37ab94` | `ce3cbdb7d3b394ed1a6a274a86416691b50a7a6446ede7c4a07252cd8f6bba26` |
| Backend | DEC-016, `0.1.0-draft.2` | `urn:uuid:afe383bb-3b53-454b-b858-20fa1ce43349` | `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5` | `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56` | `8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b` |

- Keep Turtle and OWL 2 DL. Assign bridge-owned terms stable UUID URNs when formal modeling starts. Keep distinct ontology and release version IRIs. Compare the dependency bytes with the pins and compose local OWL files with ROBOT 1.9.11. Use HermiT for coherence and equivalence checks. Avoid resolver or network imports. S11, S17.
- Use Apache Jena 6.3.0 for RDF parsing, SHACL Core and SPARQL ASK over asserted fixtures with the existing Node validator. Run each owner's shapes against its own assertions and the applicable schema. Run the bridge's later shapes against bridge assertions and the participating facts needed for cross-module checks. At Step 7, compare standalone answers before and after composition, then test the exact bridge answer sets and their evidence. S10–S11, S16–S17.
- The two local vocabularies use the repository's Apache-2.0 terms. Treat the external standards as versioned references and vendor no third-party ontology artifacts. Reverify a changed input version before adopting it. S17–S18.

### Interview and decision

**DEC-004 — Proposed reuse checkpoint.** Approve the pinned owner vocabularies, qualified path-specific handoffs, bridge-owned identifiers, offline composition and scoped verification above. The competency questions and acceptance cases remain those in DEC-002.

#### Q-002 — How the bridge should link the two modules

- Question — Do you approve the proposed path-specific reuse strategy in DEC-004, or should the bridge represent a different association?
- Alternatives and example — The alternatives table compares a qualified handoff with direct edges, entity equivalence and external vocabulary imports. In the Narys case, the origin-rejected path has a lookup and an HTTP response. Linking that path to the workspace gate would change the answer to CQ-031.
- Answer — The user replied “approved” to the DEC-004 checkpoint. See DEC-005.
- Evidence — S02–S18 and CHECK-002.

**DEC-005 — Approve Step 2.** On 2026-12-01, the user replied “approved” to DEC-004. The approval covers the path-specific handoff strategy, pinned standalone vocabularies, bridge identifiers, offline composition and scoped validation. The checkpoint table identifies the reviewed artifacts.

## Step 3 — Enumerate important terms

**DEC-006 — Proposed bridge glossary.** The [glossary](glossary.md) defines seven working terms for CQ-030–CQ-032. It keeps backend registration and behavior terms, auth conditions and outcomes, and shared source terms under their approved definitions. It distinguishes reaching an auth check from resolving its target and from the check's result. The [manifest](validation.json) retains the same three questions. Working terms and display verbs have no class or property assignments at this checkpoint.

#### Q-003 — Wording for incomplete and early-return paths

- Question — Approve the DEC-006 glossary as written, or revise how it distinguishes an unresolved permission handoff from a return before the gate?
- Alternatives and example — A single “no gate” label hides the difference between the pinned origin-rejected branch and the authored case where the command-to-gate binding is withheld. The proposed terms let both retain the session handoff. One records a supported early return and the other records an unresolved target. A reached gate can still deny when the session is missing.
- Answer — The user replied “yes approved” to the DEC-006 checkpoint. See DEC-007.
- Evidence — S02–S09, S10 and CHECK-003.

**DEC-007 — Approve Step 3.** On 2026-12-01, the user replied “yes approved” to DEC-006. The approval covers the seven working terms, reuse of the standalone vocabulary, and the distinction between an early return, an unresolved handoff and a denial. The checkpoint table identifies the reviewed artifacts.

## Step 4 — Define classes and hierarchy

**DEC-008 — Proposed bridge class model.** Add one class, `Auth handoff assessment` (`urn:uuid:d25134cd-cf1f-486b-bb98-6af70e25103e`), with implicit superclass `owl:Thing`. The [taxonomy](taxonomy.md) maps the class to the approved glossary and the competency questions. The ontology IRI is `urn:uuid:38f0f97d-545f-469f-aa25-fdaedfcc37ab`. The version IRI for `0.1.0-draft.1` is `urn:uuid:c9eef15d-0119-4094-a003-1b1f011657bf`. S01–S12, S17.

| Class decision | Reason |
|---|---|
| An assessment concerns one candidate auth use on one selected path. | The pinned setup command path can support both a session lookup and a permission gate, each with its own evidence. Withholding the access implementation can leave the gate unresolved while the lookup stays supported. CQ-030, CQ-032. |
| Use one class for both kinds of check and both evidence outcomes. | Lookup and gate identify different roles and reuse different auth target classes. Resolved and unresolved describe evidence about the assessed link. Separate classes for kinds or states would add a hierarchy before the questions require one. CQ-030–CQ-032. |
| Preserve the identities of the assessed path and the auth participants. | The route keeps the backend HTTP operation identity. The gate and request identity binding keep their auth identities. A change in the evidence assessed can change the finding without changing its participants. A matching method and path in a second application supplies no auth link. CQ-032. |
| Explain an early return through the backend's path, guard and response. | The origin-rejected path has a session lookup and a declared HTTP `403` before the command. An unresolved gate assessment describes a candidate use whose implementation cannot be established. Auth retains the meaning of any denial returned by a reached gate. CQ-031–CQ-032. |

| Artifact | Exact candidate |
|---|---|
| [Authored ontology](ontology.ttl) | SHA-256 `8df38a994c31563c436a8b127b541529739ddd2363bd872166b518fe75192e40` |
| [Taxonomy](taxonomy.md) | SHA-256 `a1b4aca3978eb2644b69b50da9d9abb057faa4151637bafb80795aa4dd5d949f` |
| [Schema dependency lock](schema-dependencies.sha256) | SHA-256 `1c23b42f08412fa0e1289f0c2e1d52897fb4a3effc6b538f34c640027b56f84c` |
| [Composed ontology](validation-reports/composed-stage-4.ttl) | SHA-256 `a0ef0ccaf0670f99578f32d056e557ce8df011f2751b6cc46f90b313e9f00841` |
| [Validation manifest](validation.json) | SHA-256 `fc504252d9786220d42b0ee63e8bde36fd3db576db164bcb4af783bd74c49cd6` |

### Reproduce the offline schema composition

Run from the bridge directory with the [pinned tools](../sql_database/development.md#local-verification-tools) on the command path. The manifest uses the generated composition. The authored bridge is the first input and supplies the ontology and version identifiers. S02–S03, S11, S17.

```bash
shasum -a 256 -c schema-dependencies.sha256 &&
  robot merge --input ontology.ttl --input ../auth/ontology.ttl --input ../backend/ontology.ttl \
    --output validation-reports/composed-stage-4.ttl
```

Step 5 defines participant, evidence and status properties. Step 6 defines conformance for resolved and unresolved assessments.

#### Q-004 — Class boundary for the assessment

- Question — Approve the single assessment class in DEC-008, or revise the boundary between the assessment and the paths and checks it describes?
- Alternatives and example — Separate classes for lookups and permission checks would share the same assessment scope and evidence mechanics. A single assessment per HTTP operation would obscure the supported lookup when the gate target is withheld. The proposed class allows one assessment per candidate use on the selected path.
- Answer — The user replied “approved” to the DEC-008 checkpoint. See DEC-009.
- Evidence — S02–S12, S17 and CHECK-004.

**DEC-009 — Approve Step 4.** On 2026-12-01, the user replied “approved” to DEC-008. The approval covers the single assessment class and the pinned offline composition. The reviewed artifacts are the [record](validation-reports/run-3eJKgH/approved-record.txt), [ontology](validation-reports/run-3eJKgH/approved-ontology.txt), [taxonomy](validation-reports/run-3eJKgH/approved-taxonomy.txt), [schema dependency lock](validation-reports/run-3eJKgH/approved-schema-dependencies.txt), [manifest](validation-reports/run-3eJKgH/approved-manifest.txt) and [composed Step 4 ontology](validation-reports/composed-stage-4.ttl). DEC-008 identifies their digests.

## Step 5 — Define properties (slots)

**DEC-010 — Proposed bridge relationships.** The [relationship contract](relationships.md) defines 13 bridge-owned properties and the source evidence needed to admit a handoff for CQ-030–CQ-032. Version `0.1.0-draft.2` uses version IRI `urn:uuid:97541009-49ea-4dd9-8653-412aedb30a1a`. The bridge ontology and assessment class keep their approved IRIs. S01–S12, S17, S19.

| Decision | Consequence |
|---|---|
| Link each assessment to the HTTP operation, selected backend path and assessed call site. | The backend supplies application registration, handler binding and trace. The auth lookup and concrete authorization gate use separate target properties and retain their original types. The same method and route in another application supplies no target link. |
| Qualify the assessment by evidence role. | Each checked span can support HTTP registration, path reachability, forwarded inputs or target binding. All four roles reuse the shared source evidence relation as their parent. |
| Record use, resolution, forwarded context and the unresolved gap separately. | An unresolved gate assessment can carry the known call site and checked inputs while its target relation is absent. The session handoff stays visible. An evidenced origin-reject branch uses the backend guard and response. |
| Keep auth decisions in auth. | A single permission-check assessment can link multiple records for supported decision scopes of the same concrete check, with each record keeping its own conditions and outcome. This preserves one assessed invocation and explains both an allow and a denial under different scenarios. |

| Artifact | Exact candidate |
|---|---|
| [Authored ontology](ontology.ttl) | SHA-256 `c8c7d5547e25b4e1017e0b055f727b91b8403f1f90654fd357532eb290d33f0c` |
| [Relationship contract](relationships.md) | SHA-256 `92091b0186a4516397f425fb4c048d004eef0c6a09ed94e3340e5ba73eb63e88` |
| [Schema dependency lock](schema-dependencies.sha256) | SHA-256 `1c23b42f08412fa0e1289f0c2e1d52897fb4a3effc6b538f34c640027b56f84c` |
| [Composed ontology](validation-reports/composed-stage-5.ttl) | SHA-256 `fee5f5fa2c42c93717dc9153df351e8dfa681acd291b74627b03a813e8344032` |
| [Validation manifest](validation.json) | SHA-256 `072f5781fac5ad9f3a9fda5dc3442436aa04e787a2cdaf41c30c1c278f656e28` |

Use the same pinned offline composition command as DEC-008 with output `validation-reports/composed-stage-5.ttl`. Its manifest points to this output. Step 6 defines literal datatypes, cardinality, permitted combinations and cross-graph integrity checks on asserted data.

#### Q-005 — Evidence and unresolved targets

- Question — Approve the relationship contract in DEC-010, or revise how the bridge should retain a candidate call when its auth target is unresolved?
- Alternatives and example — Dropping an unresolved candidate hides the supported trace and args. Attaching the nearest matching auth policy asserts a link without the applicable binding. The proposed relationship keeps the call and its evidence. A concrete target is present only with support from the selected trace and binding.
- Answer — The user replied “approved continue” to the DEC-010 checkpoint. See DEC-011.
- Evidence — S02–S12, S17, S19 and CHECK-005.

**DEC-011 — Approve Step 5.** On 2026-12-02, the user replied “approved continue” to DEC-010. The approval covers the relationship meanings, evidence roles and unresolved-target treatment. Reviewed artifacts include the [record](validation-reports/run-dMKPaw/approved-record.txt), [ontology](validation-reports/run-dMKPaw/approved-ontology.txt), [relationship contract](validation-reports/run-dMKPaw/approved-relationships.txt), [dependency lock](validation-reports/run-dMKPaw/approved-schema-dependencies.txt), [manifest](validation-reports/run-dMKPaw/approved-manifest.txt) and [composed Step 5 ontology](validation-reports/composed-stage-5.ttl). DEC-010 records their digests.

## Step 6 — Define facets (constraints)

**DEC-012 — Proposed bridge validation.** The [validation rules](constraints.md) define datatype, cardinality, evidence, and scope checks for CQ-030–CQ-032. Retain the approved authored ontology, dependency lock and OWL composition from DEC-010. Use SHACL Core for the asserted record and a separate SPARQL integrity query for joins. Source review confirms actual control flow and input or target binding. S02–S10, S16–S17, S19.

| Decision | Consequence |
|---|---|
| An assessment has one operation, selected trace and site. | Typed IRI participants and the applicable registration and handler establish the source context. Two apps can expose the same method and mounted path without sharing an assessment. |
| A resolved assessment supplies a typed target appropriate to its use. | Resolved session lookups have one request identity binding. Resolved permission checks have one or more decision records for the same check. Both require target evidence. |
| An unresolved assessment keeps its known path, call and evidence. | It carries an explicit gap and omits concrete targets. A path that returns before the assessed call fails the trace join. Auth outcomes stay on the linked gate records. |
| Assert the applicable evidence roles and check their revision and participant anchors. | Require checked registration and path roles, support forwarded context descriptions with input spans, and require proof of the selected implementation to link a concrete gate. Numeric line ranges and join keys check submitted coordinates. Source review establishes what those lines prove. |

| Artifact | Exact candidate |
|---|---|
| [Validation rules](constraints.md) | SHA-256 `d8dcaca211818e73768015f5779c96b4e60789de245e03b70e3c9bfae08fdb3c` |
| [SHACL shapes](shapes.ttl) | SHA-256 `0e4d1fdbc6dca44ceddee93e0408721f703ab90cdc8ab7b50db08455fb51d10e` |
| [Integrity query](queries/relationship-integrity-violations.rq) | SHA-256 `babb89c061549eff8d6ba663b8fa7e1be5b9218f5ea06965e48c9148341c6f51` |
| [Validation manifest](validation.json) | SHA-256 `b679a337f83ebfe0d14240b9205d22430058458d51ea4d576ce9e51408d86bbc` |
| [Valid probe](fixtures/constraints-valid.ttl) | SHA-256 `3720bc30eed165b5b89f1e61c6f94c52f2bfd83b5ec0d4bbfad163072acfbf7d` |
| [Invalid shape probe](fixtures/constraints-invalid.ttl) | SHA-256 `38a887d4d476f4201411117cbb4208f97e001bb64a9da7faaff93e2298da1906` |
| [Negative shape report check](queries/constraints-invalid-expected.rq) | SHA-256 `8112c8b2e57ccc2e6d6fbb5ca04810311a0a7f1f664c4931ee5cb80e4da2c74a` |
| [Invalid join overlay](fixtures/constraints-invalid-joins.ttl) | SHA-256 `db97d65597b75fa446ef48a844dfca83698d8c5ac03c25e8827d98cf69adc86c` |

#### Q-006 — Validation of partial and wrongly joined assessments

- Question — Approve DEC-012 as the admission rules for the pinned Step 7 fixtures, or revise the evidence needed to admit a resolved target?
- Alternatives and example — Field counts alone would accept a claim that pairs a valid call from one application with the same path in another application. Requiring a target on every assessment would discard a supported candidate whose implementation is withheld. The proposed rules validate the known fields, then require a supported join for any declared target.
- Answer — The user replied “Yes approved, please continue” to the DEC-012 checkpoint. See DEC-013.
- Evidence — S02–S10, S16–S17, S19 and CHECK-006.

**DEC-013 — Approve Step 6.** On 2026-12-02, the user replied “Yes approved, please continue” to DEC-012. Approval covers the SHACL facets, cross-module joins and treatment of unresolved assessments. The [approved input checksums](validation-reports/run-MaH4LS/approved-inputs.sha256), SHA-256 `765f93938729beeb49f58bc45fcc4524b209263aa35a6774a28689553127b383`, identify the reviewed material. Separate snapshots retain the [record](validation-reports/run-MaH4LS/approved-record.txt), [constraint rules](validation-reports/run-MaH4LS/approved-constraints.txt) and [validation manifest](validation-reports/run-MaH4LS/approved-manifest.txt).

## Step 7 — Create instances and verify

**DEC-014 — Proposed auth–backend bridge release candidate.** The [fixture guide](instances.md) describes the pinned Narys setup operation at `f262cd016389982f9e8426c2d16a8650f1e5fce7`, the withheld gate binding and the authored same-path application comparison. The [source evidence index](fixtures/representative/source-evidence.json) identifies the cited spans and distinguishes the authored comparison file from Git source. The bridge checks CQ-030 through CQ-032. Auth and backend remain under their existing owners and releases. S02–S10, S17, S19.

| Question | Representative case and exact answer |
|---|---|
| CQ-030 | The registered Narys setup POST reaches one session lookup and one permission check on the admitted path. The permission assessment binds to the concrete workspace authorizer and preserves the forwarded session ID or null, workspace and repository inputs. Each assessment links its exact evidence roles. |
| CQ-031 | The origin-rejected path can look up the session and return `403` before the permission call. The admitted path links distinct missing or expired session, viewer, assigned maintainer and bootstrap maintainer records under the same authorization invocation. The two allow cases require verified repository access in the applicable session and scope. |
| CQ-032 | Withholding the workspace access binding keeps the registered operation, handler, session lookup, candidate call and input context with an unresolved assessment and zero concrete gate links. The authored second app has the same method, path and fixture revision and keeps its distinct registration and trace. |

### Release review

The bridge's class and property names distinguish backend selection, handoff evidence and auth decisions. SHACL and the integrity checks permit unresolved cases and reject inconsistent asserted links. Stable IRIs, separate owner validation and exact regression answers preserve interoperability. One assessment can describe a shared lookup site in each selected trace or a concrete permission call with several conditional gate records. The scoped evidence describes these cases without claiming deployment behavior, executed permissions or successful setup. Additional frameworks, broader routes, automatic extraction and the production canvas remain outside this candidate.

| Artifact | Exact candidate |
|---|---|
| [Fixture guide](instances.md) | SHA-256 `65b7bffb65e61a3c2977eb13d1e969ef8a09b03cd7ab1531350d0f5fc7062fdb` |
| [Validation manifest](validation.json) | SHA-256 `735557e2d6af2b981a75f8030e7ac7558db572cf55575e5040c1d6538b9cd0d7` |
| [Source evidence index](fixtures/representative/source-evidence.json) | SHA-256 `776314ebf2ee89eab47ba46e1b4ac48958a395ab37b8d96aba8c30642b54a65d` |
| [Exact verification script](fixtures/representative/verify-instances.mjs) | SHA-256 `e3d99f94af76053a0eb4d0552a096a2e5de5fa1c28855954ced66f34af08552c` |

#### Q-007 — Release candidate

- Question — Approve DEC-014 for the verified auth–backend scope, or revise an evidence or answer requirement?
- Example — The comparison graph keeps an independently known Narys policy while the support for the command-to-gate binding is withheld. The endpoint remains visible with an unresolved gate, alongside its known session handoff. The authored second application keeps its own route identity.
- Answer — The user replied “approved” to the DEC-014 checkpoint. See DEC-015.
- Evidence — S02–S10, S17, S19 and CHECK-007.

### Final release checkpoint

**DEC-015 — Auth–backend bridge release candidate approved.** On 2026-12-02, the user replied “approved” to DEC-014 and asked what comes next. The approval covers the checked bridge artifacts and pinned joint fixtures for CQ-030 through CQ-032. The [reviewed record](validation-reports/run-VGmyPW/approved-record.txt) and [reviewed validation manifest](validation-reports/run-VGmyPW/approved-validation.txt) retain the exact approved bytes. All 57 entries in the release candidate checksum manifest matched before approval was recorded.

| Item | Value |
|---|---|
| Ontology and version IRI | `urn:uuid:38f0f97d-545f-469f-aa25-fdaedfcc37ab` and `urn:uuid:97541009-49ea-4dd9-8653-412aedb30a1a` |
| Release version | `0.1.0-draft.2`, approved |
| Release candidate checksum manifest | [57 verified release inputs](validation-reports/run-VGmyPW/release-candidate.sha256), SHA-256 `dee1e2bdaa9d38a1ec50f40580e7b9c2f9361494a351e205b87bd5920d6e27a8` |
| Approval | DEC-015 |

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| CHECK-001 | 1 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 1`. Python `3.14.3` checked the scope record and used `git show` for the pinned ranges. | Pre-check input digest `61896813795cf15174d1061d7d5337f445276731823c091684225bc8ef48268a`. Both reports record individual hashes. | Record structure and input stability passed. Checked 13 pinned ranges, eight local references, three unique competency questions and eight unchanged files from the standalone modules. Formal and fixture checks are inapplicable at Step 1. | [Record report](validation-reports/run-G071d4/report.json), SHA-256 `5a871d967d213d3700694eceb877546eb0318181205143ed3f4f0de006ff82b2`. [Source and scope check](validation-reports/run-G071d4/scope-check.json), SHA-256 `192dd6bf2526ae8512e8ce453a0be5de9d6cc9982748f290518e286096f62b79`. |
| CHECK-002 | 2 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 2`. Python `3.14.3`, ROBOT `1.9.11` with HermiT and Jena `6.3.0` ran the separate reuse check. | Pre-check input digest `18beabfbbc398b1d49dee7d05289d82d65cb3fab9b37ebe4eb859ddd67ce1f39`. The reuse check records input and dependency hashes and composition commands. | Record check passed. The two approved owner schemas compose offline and pass OWL 2 DL profile and HermiT checks. Nine shared terms have identical subject triples. Four existing fixtures conform to their respective shapes with standalone and composed schemas. The three competency questions and eight checked standalone files match Step 1. Bridge axioms, shapes and competency query results are inapplicable until their artifacts exist. | [Record report](validation-reports/run-DIbEp7/report.json), SHA-256 `3e2fd92f4e5aed437e13eb9ee00ad8683c6e1abc689ad0ac217ae85f50aab37a`. [Reuse check](validation-reports/run-DIbEp7/reuse-check.json), SHA-256 `984e32489d077a0c0a56c184d212e9bc9216c9e6f115ba1ab0d052f9409a9673`. |
| CHECK-003 | 3 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 3`. Python `3.14.3` checked term traceability, approved inputs, links and source ranges from `git show`. | Pre-check runner input digest `a7f3e52a866af6f3ed541633c7db9aa40299afa9f9b7babc8f8745b3c0f80741`. Glossary SHA-256 in the checkpoint table. | Record and glossary checks passed. Verified seven unique terms, coverage of three unchanged questions, 29 reused canonical labels, 13 pinned spans, source ordering and implementation wiring, and 27 local links and anchors. The approved reuse sections, eight standalone artifacts and four existing representative fixtures matched their recorded bytes. The two authored controls are prose cases. Bridge OWL, SHACL and CQ execution apply at later steps. | [Record report](validation-reports/run-1t23R4/report.json), SHA-256 `d6d8d152968fb16148c8088bff771d48fb1bffcf6a402d05eb20e95d6d7afa37`. [Glossary check](validation-reports/run-1t23R4/glossary-check.json), SHA-256 `2e023719fad7cb77f9c0502c7cd72a18c2230d5bb71dbb73ceb0ae2fab851791`. |
| CHECK-004 | 4 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 4`. Python `3.14.3`, ROBOT `1.9.11` with HermiT, Jena `6.3.0` and Temurin `25.0.2+10-LTS` checked both ontology files and the taxonomy. | Pre-check runner input digest `f0fdc50482cada467b86a41f7a00b34e84df7dca60be304b507ea330c9ccb8cf`. Class artifact and dependency hashes appear in DEC-008 and the composition check. | Turtle parsing, OWL 2 DL and HermiT passed for both ontology files. Rebuilding the composition reproduced its bytes. Outside the ontology header, the composed schema adds one class declaration and two class annotations and preserves the owner axioms. Two distinct synthetic assessments were consistent apart from participant types. The contradictory type control failed as expected. The taxonomy matches the class definition and all seven terms and three questions. Bridge relationships, shapes and executable CQ checks apply at later steps. | [Class checkpoint report](validation-reports/run-3eJKgH/report.json), SHA-256 `ee3cf1cb2fdbd266bf205faaa78e0a27cbf2a5286cdaca6109eadd378408e85e`. [Class composition check](validation-reports/run-3eJKgH/class-composition-check.json), SHA-256 `f67f0db622bee7f3e441110d19f9d888b93de06cfa89a173cdf569f26d2effbb`. |
| CHECK-005 | 5 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 5`. Python `3.14.3`, ROBOT `1.9.11` with HermiT, Jena `6.3.0` and Temurin `25.0.2+10-LTS` checked the source fragment, contracts and generated composition. | Pre-check runner input digest `c4f350a7f74d0120cdb127f30786b2ff7980b40ef055b787de5655a2309ccbb3`. Exact artifacts and command inputs appear in the relationship check. | Both files parse as Turtle. The pinned composition is byte-reproducible and passes OWL 2 DL and HermiT. The authored fragment alone reports only missing owner declarations, which the composition supplies. The composed non-header delta contains only the 13 properties and their axioms. The synthetic unresolved and conditional gate cases are logically consistent. Contradictions against the shared evidence edge and auth gate type fail as expected. Checked the 13 contract rows, 48 local links, and 13 pinned spans. SHACL, cross-graph integrity and executable CQ checks follow later. | [Relationship checkpoint report](validation-reports/run-dMKPaw/report.json), SHA-256 `32acd89778c53354d29b20afaa88906b4991e2be2dc964fb4c062cb3272c68ce`. [Relationship check](validation-reports/run-dMKPaw/relationship-check.json), SHA-256 `6b8ff00dd105e15bfde5618dcb8ee9b8826416ae0e0a2a74183827c64640f912`. |
| CHECK-006 | 6 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 6`. ROBOT `1.9.11` with HermiT, Jena `6.3.0`, Temurin `25.0.2+10-LTS` and Python `3.14.3` executed automated and supplemental checks. | Pre-check runner input digest `c5ec70f89073006c63260e7024881eb39046c6d56e9a82ef3b7ee838ba09be02`. Exact inputs and commands appear in both reports. | OWL 2 DL, HermiT and SHACL passed on the valid cases. Verified exactly seven local shape failures and seven join failures on their negative controls. The join overlay conformed to SHACL. The valid graph had zero join findings. Additional probes checked duplicate status, missing asserted type, reversed lines and handler binding scope. Four standalone fixtures conformed to their own shapes using the composed schema and their own assertions. Approved OWL, relationship contract and competency questions match Step 5. Pinned joint source cases and exact answers follow in Step 7. | [Constraint checkpoint report](validation-reports/run-MaH4LS/report.json), SHA-256 `934393e16c3ed5c53f2238bc551abf14452e0434ba7e00d2169facbaef54d640`. [Facet and integrity check](validation-reports/run-MaH4LS/facet-integrity-check.json), SHA-256 `1f120ac3eb1856b248a27c3360cf25ea6b156db15bd0ef381a9b71e155ead301`. |
| CHECK-007 | 7 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/auth_backend_bridge/validation.json --stage 7`. `node packages/ontology/auth_backend_bridge/fixtures/representative/verify-instances.mjs` checked exact facts, source, standalone regressions and targeted mutations. Used the pinned validation tools from CHECK-006. | Pre-check runner input digest `79a3a8593e3781a3ad52e337c2a20b63ae89eb39cde206d4f826444a0244a77c`. Both reports record exact inputs. The release checksum list includes both reports. | OWL 2 DL, HermiT and SHACL passed on all positive cases. Six ASK tests passed across all three questions. Exact checks found three assessments in each graph, four conditional decisions, and zero integrity findings. Verified 18 Git spans and one authored span, plus 16 unchanged standalone query answers. The explicit negative gate relation was consistent with the withheld graph and contradicted the resolved graph. A wrong-app mutation passed SHACL and failed the operation-context join. No assertions about live execution were verified. | [Instance checkpoint report](validation-reports/run-VGmyPW/report.json), SHA-256 `978513e8b73e1860a3cc1ab5d0e03bbbfdb825dd384c96bd4acee100ca816f19`. [Representative check](validation-reports/run-VGmyPW/representative-check.json), SHA-256 `a34c27bab9d3728563e981a75ea903eb6d8ea163e2552d0a3a049c5627446078`. |

## Source register

| ID | Source and owner | Version or revision | Use |
|---|---|---|---|
| S01 | Narys develop-ontology skill [methodology](../../../.agents/skills/develop-ontology/references/methodology.md) and [evidence-backed modeling](../../../.agents/skills/develop-ontology/references/evidence-backed-modeling.md) | Local working skill | Frame answerable questions and qualify each cross-module association by evidence and context. |
| S02 | Narys [auth release](../auth/development.md#final-release-checkpoint) and [auth OWL](../auth/ontology.ttl) | DEC-016, `0.1.0-draft.3`, OWL SHA-256 `67998ed000c46dc1c7d6d98797ff129e11f4780ecc73ba31fdad37770a37ab94` | Owns session, request identity binding, protected operation and authorization gate meanings. Its fixture evidence supplies the first auth reference. |
| S03 | Narys [backend release](../backend/development.md#final-release-checkpoint) and [backend OWL](../backend/ontology.ttl) | DEC-016, `0.1.0-draft.2`, OWL SHA-256 `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56` | Owns HTTP operation, registered application context, handler and behavior. |
| S04 | Narys [existing setup handoff](../frontend_backend_bridge/development.md#competency-questions), [App Router entry point](../nextjs_app_router/development.md#competency-questions), [app package](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/package.json#L1-L5) and [Next config](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/next.config.ts#L6-L18) | CQ-020 and CQ-025 at the Narys pin | Identify the existing setup POST context and source route. Use these records to orient the first case. Formal dependency choices remain for Step 2. |
| S05 | Narys [registered handler and early guards](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts#L11-L26), [body guards and configure call](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts#L28-L49) and [origin check](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/api/workspaces/%5BworkspaceId%5D/setup/route.ts#L52-L60) | Narys pin | Header input, origin rejection before configuration, and the forwarded session ID, workspace and repository. |
| S06 | Narys [request context and session lookup](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts#L39-L62), [workspace access construction](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts#L64-L75) and [request services and command wiring](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts#L82-L94) | Narys pin | Better Auth session and local user lookup, concrete access implementation and its binding to the command. |
| S07 | Narys [configure command and authorization check](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/workspace-commands.ts#L43-L55) | Narys pin | The command requests `configure` with the forwarded context and stops unless it receives an allow result with maintainer role. |
| S08 | Narys [session, role and bootstrap checks](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/workspace-access.ts#L84-L105) and [repository verification and allow result](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/workspace-access.ts#L107-L143) | Narys pin | Session and role gates, repository verification scope, and conditional allow or deny behavior. |
| S09 | Narys [session and local role store](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/access/access-store-better-auth-sqlite.ts#L26-L51) and [repository verification store](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/access/access-store-better-auth-sqlite.ts#L91-L104) | Narys pin | Check the session and role by the relevant keys and keep verification scoped to session and repository. |
| S10 | Narys [auth shapes](../auth/shapes.ttl) and [backend shapes](../backend/shapes.ttl) | Approved versions and digests above | Verify shape targets, partial binding semantics and what each module validates. |
| S11 | Narys [frontend–backend composition precedent](../frontend_backend_bridge/development.md#reproduce-the-offline-schema-composition) | Local bridge record | Reuse pinned, local schema composition and independent owner checks. |
| S12 | W3C [Defining N-ary Relations on the Semantic Web](https://www.w3.org/TR/2006/NOTE-swbp-n-aryRelations-20060412/) | Working Group Note, 12 April 2006, Pattern 1 | Guide qualification of each handoff with context and evidence. |
| S13 | OpenAPI Initiative [Security Requirement Object](https://spec.openapis.org/oas/v3.2.0.html#security-requirement-object) | OpenAPI 3.2.0, §4.30 | Compare declared security requirements with source implementation paths. |
| S14 | W3C [HTTP Vocabulary in RDF 1.0](https://www.w3.org/TR/2017/NOTE-HTTP-in-RDF10-20170202/), listed by [Linked Open Vocabularies](https://lov.linkeddata.es/dataset/vocabs/http) | Working Group Note, 2 February 2017 | Confirm that its HTTP requests and responses describe messages. |
| S15 | W3C [PROV-O](https://www.w3.org/TR/2013/REC-prov-o-20130430/#wasDerivedFrom) | Recommendation, 30 April 2013 | Compare generic derivation with the required source span and evidence roles. |
| S16 | W3C [SHACL validation](https://www.w3.org/TR/2017/REC-shacl-20170720/#validation) | Recommendation, 20 July 2017, §3.4 | Separate asserted data, shape graphs and validation. |
| S17 | Narys [ontology verification instructions](../../../.agents/skills/develop-ontology/references/verification.md) and [validation runner](../../../.agents/skills/develop-ontology/scripts/validate-ontology.mts) | Local skill, tool versions pinned above | Run ontology profile, coherence, shapes and competency questions as their artifacts are introduced. |
| S18 | Narys [repository license](../../../LICENSE) | Apache-2.0 | Reuse local vocabularies under the same license. |
| S19 | Narys [bridge relationship method](../../../.agents/skills/develop-ontology/references/relation-contract.md), [auth relationship contract](../auth/relationships.md) and [backend relationship contract](../backend/relationships.md) | Local skill and approved module releases | Retain selected operation and call identity, evidence roles and decision scope while composing the existing contracts. |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| 2026-12-01 — Open auth–backend bridge | DEC-001 | Connect the pinned setup HTTP operation to its session and permission checks. | DEC-002 proposes CQ-030 through CQ-032 and their acceptance cases. | Step 1 awaits review. |
| 2026-12-01 — Approve Step 1 and propose reuse | DEC-002, DEC-003 | Reuse the approved standalone semantics and add evidence for the selected handoffs. | Retains CQ-030 through CQ-032. Adds dependency pins and a proposed composition and verification plan. | DEC-004 awaits Step 2 approval. |
| 2026-12-01 — Approve reuse and propose glossary | DEC-004, DEC-005 | Use the approved terms to explain the setup lookup, permission check and incomplete links. | Retains CQ-030 through CQ-032 and the approved dependency pins. Defines local vocabulary and disambiguates early return, unresolved handoff and denial. | DEC-006 awaits Step 3 approval. |
| 2026-12-01 — Approve glossary and propose class model | DEC-006, DEC-007 | Give each candidate auth use on a selected path its own assessment and evidence. | Adds one bridge-owned class and the pinned offline composition. Preserves the three questions and standalone class definitions. | DEC-008 awaits Step 4 approval. |
| 2026-12-01 — Approve class model and propose relationships | DEC-008, DEC-009 | Link a selected HTTP trace to the specific auth use with checked source roles. | Adds 13 properties and the operational contract. Preserves the approved assessment class and all three questions. | DEC-010 awaits Step 5 approval. |
| 2026-12-02 — Approve relationships and propose validation | DEC-010, DEC-011 | Enforce the difference between supported, unresolved, and wrongly joined assessments. | Adds SHACL shapes, integrity checks and synthetic controls. Preserves the ontology and all three questions. | DEC-012 awaits Step 6 approval. |
| 2026-12-02 — Approve constraints and propose release candidate | DEC-012, DEC-013 | Verify the bridge using the pinned Narys setup operation, an incomplete link and an authored comparison. | Adds case graphs, source evidence and executable checks for CQ-030 through CQ-032. Retains the approved OWL and shapes. | DEC-014 awaits release-candidate approval. |
| 2026-12-02 — Approve the auth–backend bridge | DEC-014 and CHECK-007 | The product owner approved the verified candidate. | DEC-015 records the accepted snapshot for CQ-030 through CQ-032. | All seven checkpoints approved. |


## Software federation integration — 2026-12-04

The requested foundation migration is applied in the working ontology. See [integration notes](software-integration.md) and [federation integration record](../software/development.md#federation-integration). Historical approval references and report files remain unchanged. The new ontology version and composed schema require fresh release validation.
