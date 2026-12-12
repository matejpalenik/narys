# Ontology development record for the backend–SQL bridge

- Record format: 1
- Ontology slug: `backend_sql_bridge`
- Owner: Narys product owner for scope and approval. Module maintainer open.
- Working directory: [`packages/ontology/backend_sql_bridge/`](validation.json)
- Current stage: 7
- Next action: Run the integrated release validation and review the software migration.
- Release: `0.1.0-draft.3` — software integration draft; previous approvals below are historical. Revalidation pending.

## Current checkpoints (previous approved snapshot)

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | approved | [Reviewed record](validation-reports/run-vh1glC/approved-record.txt), SHA-256 `075a8a5d13c88c842913cdebc0288cbf52dc02d6d40d7bd5747db21497b4b263` | DEC-003 | CHECK-001 |
| 2 — Reuse | approved | [Reviewed record](validation-reports/run-Z1I3sN/approved-record.txt), SHA-256 `41441e177101fc02031001bb029aa552693f1a93c2c581b34f1940fa8f57817b` | DEC-005 | CHECK-002 |
| 3 — Terms | approved | [Reviewed glossary](validation-reports/run-NcjSJz/approved-glossary.txt), SHA-256 `361423da0a524c213e5a0f6d9b64124310ebeaffc469d3147d83d30b13b2975b`. [Reviewed record](validation-reports/run-NcjSJz/approved-record.txt), SHA-256 `d1e47a95f3279fb87cf02a943a47f9b04466bb0834992f77aeb996c33dd97b33`. | DEC-007 | CHECK-003 |
| 4 — Classes | approved | [Reviewed OWL](validation-reports/run-4RMnx9/approved-ontology.txt), SHA-256 `c1a68f2a14fa2354a3d63252cd2840f0fc2b6b0c6671d1bab83860b31434b017`. [Reviewed taxonomy](validation-reports/run-4RMnx9/approved-taxonomy.txt), SHA-256 `04788e484a5e7530597ff8da99aa3da4185d3c006203ca031868a878c8106809`. [Reviewed record](validation-reports/run-4RMnx9/approved-record.txt), SHA-256 `6445b7d09a4b6a395a94e4e2e24b1e1e5af4dd892fc54a2c6d4261db196e9cd2`. | DEC-009 | CHECK-004 |
| 5 — Properties | approved | [Reviewed OWL](validation-reports/run-eL14kt/approved-ontology.txt), SHA-256 `adf9425c354ab28afc127ee72d035e2c7023c05314c534e6b183f6a5f175a5a5`. [Reviewed contract](validation-reports/run-eL14kt/approved-relationships.txt), SHA-256 `39ef08697a6d92f6652a9cfe4ff5f3d151050c8e7d5bda36d8a44ac3b17a66f8`. [Reviewed record](validation-reports/run-eL14kt/approved-record.txt), SHA-256 `5fa5a7e21baed768b446d4e9c003c75beebafd5e6a7f6fda2e02b1274e304c13`. | DEC-011 | CHECK-005 |
| 6 — Facets | approved | [Reviewed rules](validation-reports/run-OFBiVb/approved-constraints.txt), SHA-256 `4eedc6fca5a7f303589d9d69e5e3459dd11c0f71a451a627c6a36681d01be69c`. [Reviewed record](validation-reports/run-OFBiVb/approved-record.txt), SHA-256 `f1c1ffabfbc7f9c7bc28c68d38d882fdb3fa32750703355f8e6030d8eca9495d`. | DEC-013 | CHECK-006 |
| 7 — Instances | approved | [Reviewed record](validation-reports/run-JF4QTa/approved-record.txt), SHA-256 `aa4647360eddbb18ded9bbf5be55729b3e201cef0741cdb2fdde1c80ccfe5cb8`. [Reviewed corpus](validation-reports/run-JF4QTa/approved-corpus.sha256), SHA-256 `dc655b522cda45849e2fbad844a490c02f4de3daf3bae194145a7a6a63406c8e`. | DEC-015 | CHECK-007 |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Proposed scope or decision |
|---|---|
| Domain | Source-supported connections between an HTTP route-based backend and a relational database write at one pinned repository revision. |
| Purpose and intended use | Let an engineer trace a selected endpoint to the table it can write to, inspect the supporting branch and bindings, and follow the same write from the table back to its endpoint. When table resolution is missing, keep the known write available for inspection. S01, S04, S06. |
| Users and maintainers | Engineers using Narys to explore a codebase or review a merge. The source-analysis and graph-view consumers use the answers. The product owner approves scope. Module maintenance ownership is open. |
| Level of abstraction | One selected backend path, one directly targeted, source-described SQL write effect in the example, and the table identity where the checked connection and schema support it. Record the applicable guard and decisive source spans. The answer describes what code can do under those conditions. |
| Module boundary | The standalone backend owns route, path, call, and implementation resolution. The standalone SQL module owns statement effects, written targets, table resolution, and schema details. The bridge owns the source-supported connection between those findings. Both approved modules remain independently usable. S02–S04. |
| In scope | CQ-001 through CQ-003. Start with a new Flask-derived fixture and one explicitly scoped SQLite database, followed by a layered Fastify comparison. Include one supported insert, forward and reverse lookup, a valid partial write with an unresolved table, and negative controls for claims the source does not support. S01, S04–S05, S07. |
| Deferred | Trigger and cascade effects, reads, DDL and migrations, runtime execution and database commit claims, cross-revision identity, automatic extraction, production canvas integration, and other API or database coverage. Import and representation choices belong to Step 2 and later. S04. |
| Known limitations | The existing standalone fixtures describe different databases. The current backend examples declare `filename` without a primary key. Use a new pinned joint fixture with an explicit primary key for CQ-002. The local research probe establishes tool compatibility for schema composition. It supplies no evaluated instance connection. S04–S05, S07. |

### Competency questions

These are the existing deferred integration IDs from the standalone SQL record. The approved bridge scope uses the three answer contracts below. S01.

| ID | Question and consumer | Scope and information needed | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-001 | Which relational tables can this API endpoint write to at revision R? Engineer tracing an endpoint. | One selected source-supported write path per endpoint. Need the mounted operation, selected guard, handoff and implementation binding, SQL effect and written target, and database and table resolution in the checked context. | For the accepted `POST /api/files` path, return the mounted operation, write claim, exact scoped `files` table, guard, and decisive source spans for path, effect, and target binding. The `/v2/files` mount keeps its own operation and path context while reaching the same scoped table in the proposed Flask fixture. Rejection and a logging-only target yield no resolved write edge. Exclude targets from other connection scopes or revisions. | Compare exact operation, claim, and table identities and their evidence roles against the pinned Flask and Fastify cases. Check rejected branches and identity mutations separately. S02–S07. | Required |
| CQ-002 | Which endpoint writes and declared schema details refer to this table? Engineer exploring a database. | One resolved table at revision R. Need the schema declaration and the incoming write claims from CQ-001. | Return the relevant declared columns and primary key with source spans. Reverse lookup returns the same write claim and table identities as forward lookup. For the Flask case, distinguish the two mounted endpoint paths that reach the same table. | Compare the exact incoming claim set and schema details with the declarations. Check the four independent endpoint and target expansion states as separate projection cases. Each view retains the same contributing claim identities and source. S01, S03–S06. | Required |
| CQ-003 | What can the engineer see when a write is present and its target is unresolved? Engineer checking coverage. | The selected path reaches a known insert and retains the written `files` target. Withhold decisive evidence for the database or schema binding while retaining the write source and callable binding. | Return the operation, supported write, guard, written target reference, and unresolved state with the available source evidence. Return zero resolved table links for that write. An earlier gap that withholds the implementation retains the written call and leaves its connection to the SQL effect unsupported. | Remove only target binding evidence from the positive fixture. Compare the exact retained statements and withheld table links. Then test the earlier missing-implementation case separately. S01–S07. | Required |

### Proposed fixture sequence

| Case | Expected comparison |
|---|---|
| Flask first | Derive a joint fixture from the existing direct `insert_file` path and the `/api` and `/v2` mounts. Add a declared primary key in the new fixture and use one source-scoped SQLite binding. Pin the backend and SQL evidence to the same revision. |
| Fastify comparison | Follow `service.create` and `this.repository.save` to the storage implementation. In the logging application, the same written call and method name reach a logger. Preserve that resolved call without a write claim. |
| Withheld binding and invalid joins | Retain a known insert while withholding table-binding evidence. Compare this with withholding the implementation. Try a same-named table under another connection and a stale or mismatched revision. Check the exact absence of resolved table links in those cases. |

The source files above are references for new cases. A shared table name across the existing Flask, Fastify, and SQL fixtures supplies no join. S04–S05, S07.

### Interview and decisions

**DEC-001 — User direction.** On 2026-11-30, the user asked to start Step 1 for the backend–SQL bridge, keep the two modules independent, and scope the work to CQ-001 through CQ-003 with Flask first and Fastify as the comparison. The request starts this development record.

#### Q-001 — Which writes count for the initial scope

- Question — Does Step 1 cover the direct target of the selected SQL statement, with trigger and cascade writes deferred?
- Alternatives and example — A direct-target scope reports the `files` table named by a supported insert. A wider scope also reports an `audit` table when a database trigger writes to it. The wider scope needs trigger or cascade evidence and separate verification of those effects.
- Answer — “Approved let’s continue” on the Step 1 checkpoint, including the direct-target boundary.
- Evidence — CQ-001 and the bridge research describe a selected source-supported write. The proposed Flask and Fastify scenarios use inserts with a direct target. S01, S04–S05.
- Decision — DEC-002 proposes the direct-target scope. It lets the first release test endpoint, write, and table identity with one relationship contract and an independent implementation comparison.
- Impact — CQ-001 and CQ-002 cover directly targeted writes. CQ-003 preserves their partial form. Trigger and cascade paths would need a later scope review.
- Record origin — User direction in DEC-001 and proposed scope interpretation from the research.

**DEC-003 — Step 1 approved.** On 2026-11-30, the user replied, “Approved let’s continue” to the reviewed scope and direct-target boundary. The checkpoint table identifies the exact reviewed record. CQ-001 through CQ-003, Flask first, Fastify as the comparison, and independent ownership of the standalone modules govern Step 2.

## Step 2 — Consider reuse

### Candidate comparison

| Candidate | Meaning and coverage | Proposed disposition |
|---|---|---|
| Approved Narys backend module | A `Data-access handoff` belongs to the selected behavior path and uses its concrete implementation binding. The path retains the HTTP operation, branch polarity, and call evidence. CQ-001–CQ-003. S02, S05. | Reuse the existing term and instance IRIs for those facts. The handoff can be known while its connection to a particular SQL effect remains unsupported. |
| Approved Narys SQL module | A `SQL statement definition` specifies a `Statement effect`. The effect's `Target reference` retains the written target and can resolve to a table. SQL already owns column and primary-key declarations. CQ-001–CQ-003. S03. | Reuse these terms and instance IRIs directly. Use the existing written reference when table resolution is missing. Reverse lookup can reuse the resolved table identity and SQL schema facts. |
| W3C n-ary relation guidance | Pattern 1 gives a qualified relation its own resource with links to the participants and relevant attributes. It does not define a meaning for a backend path reaching an effect. CQ-001–CQ-003. S08. | Reuse the design pattern. Define the handoff-to-effect claim locally. Keep a single claim identity for forward and reverse lookup in the same scope. |
| W3C PROV-O | `prov:wasDerivedFrom` describes derivation between entities. A qualified derivation carries contextual information. Relevant to evidence in all three questions. S09. | Use as provenance guidance. Reuse the backend's checked source spans and the SQL fixture evidence where they support the join. Keep any formal PROV mapping for a later interoperability need. The bridge's evidence contract establishes what must support the specific connection. |
| SKOS alignment and query-only linkage | `skos:exactMatch` expresses conceptual correspondence and is symmetric and transitive. SPARQL can traverse published graph relationships and group them by context. Neither supplies source evidence for relating this particular handoff to this particular effect. S04, S10–S11. | Use queries for forward lookup, reverse lookup, and display projection. Use the bridge claim for the checked connection. Keep the two existing guard terms and their source context distinct. |

### Approved releases proposed as dependencies

Pin these dependencies to their approved artifacts when the bridge gains a formal model. The exact version IRIs and byte digests were checked for this proposal. S02–S04, S13.

| Dependency | Version IRI | Local artifacts and SHA-256 |
|---|---|---|
| Backend DEC-016 | `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5` | [OWL](../backend/ontology.ttl) `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56`. [SHACL](../backend/shapes.ttl) `8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b`. [Integrity query](../backend/queries/relationship-integrity-violations.rq) `d6b821fe489962d7b1aee3c12499078138cb2417d1e52f2cdce95152a339cb21`. |
| SQL DEC-020 | `urn:uuid:d6a75b59-0829-42e8-a137-61b1cde6bea1` | [OWL](../sql_database/ontology.ttl) `c363a3028687ec0dab8967693b6e543c2db769d3caa1d265791d2aebdab43acc`. [SHACL](../sql_database/shapes.ttl) `6c0b2e484b230ef40234823fde073062141e821dd54745ab3209f6b99b17a185`. [Integrity query](../sql_database/queries/key-integrity-violations.rq) `2e8f3f0d08573488765d9aab531d1e9d1fa8cf4a507ca16118fd00fc8cef4af6`. |

### Proposed reuse and verification plan

1. **Keep the bridge dependency one-way.** Reference the approved classes and properties from a separate bridge module. Use a digest-pinned list of local inputs to build one OWL-aware, import-free working ontology for the existing validator. Check versions and digests before loading. Verify that the combined declarations include both locked modules and use a bridge-owned ontology header. This is the initial plan for composition. Reserve catalog-backed `owl:imports` for an authoring or exchange need that warrants it. Peer imports and a single merged authoring module would couple the standalone releases. S02–S04, S12–S13.
2. **Give the bridge its own identifiers and claim meaning.** Assign Narys-managed UUID URNs for the new ontology, formal terms, and each version when those artifacts are introduced. Keep term IRIs stable across compatible releases. Reuse module-owned instance identities in their pinned context. The new claim identifies which selected handoff reaches a particular source-described SQL effect. The SQL module continues to own any written target and table resolution. When only table binding is missing, retain the claim and effect with the unresolved written target. Reserve formal class and property decisions for Steps 4 and 5. S02–S04, S08, S12.
3. **Separate provenance, graph validation, and source checks.** Match a claim's participants through the pinned source revision, bound code path, and statement occurrence. Preserve evidence roles for call, effect, and table binding. Keep a backend branch guard distinct from a SQL row filter. Use RDF 1.1 Turtle, OWL 2 DL, SHACL Core, and SPARQL 1.1. SHACL checks asserted data. Local SPARQL checks joins and exact answers. The pinned evidence check establishes whether the source supports the connection. Graph selection may partition inputs, but names alone establish no provenance. S04, S08–S12.
4. **Reuse the commissioned local tools and run both kinds of regression.** Use ROBOT `1.9.11` with HermiT, Jena `6.3.0`, and the Develop Ontology runner. Test the approved modules separately and the composed graph together. Compare exact answers and relevant named entailments, including the logging path, a withheld table binding, a wrong-scope table, and a mismatched revision. Check the four canvas projection cases separately from graph answers. Schema composition is verified for the pinned inputs. The bridge-specific joined instances, additional validation, and answers follow in later steps. S04, S11, S13.
5. **Keep external material at reference level.** The repository records Apache-2.0 in its license. This plan reuses the Narys-controlled artifacts inside the workspace and cites the W3C publications for guidance. Before adding an external ontology artifact or publishing a distribution, review its license, notices, and dependency closure. S08–S14.

### Step 2 approval checkpoint

**DEC-004 — Proposed reuse plan.** Reuse the pinned backend and SQL vocabularies without changing their ownership. Author the new connection as a qualified bridge claim. Assemble an explicit local composition and use the proposed identifier and validation plan above. The temporary schema check supplies tooling evidence. Step 3 awaits approval.

**DEC-005 — Step 2 approved.** On 2026-11-30, the user replied, “Approved, continue” to the reviewed reuse, dependency, and verification plan. The checkpoint table identifies the exact reviewed record. Step 3 uses its pinned dependencies and the three approved competency questions.

## Step 3 — Enumerate important terms

**DEC-006 — Proposed bridge glossary.** The [draft glossary](glossary.md) records nine numbered vocabulary entries, the terms reused from both approved modules, and answer wording. Each numbered entry traces to the approved questions. The Flask and Fastify examples are planned cases. S01–S09.

| Question | Terminology decision for review |
|---|---|
| CQ-001 | A write claim ties a selected backend handoff to a specific SQL effect under checked conditions. Write evidence establishes that connection. Separate table-binding evidence supports the table reached in that database and schema scope. |
| CQ-002 | The same scoped claim is visible from the endpoint and table. Two Flask mounts that lead to the same table can retain separate claims. The existing SQL vocabulary supplies the table's column and primary-key details. |
| CQ-003 | When only table binding is withheld, retain the claim, guard, effect, written target, and available evidence. A missing implementation leaves the connection to the write unsupported earlier in the path. The known Fastify logger illustrates a resolved call without a supported write claim. |

The glossary uses distinct meanings for a backend branch guard and a SQL row filter. It treats `can write to` as answer wording derived from supported claims and SQL target resolution. Class selection, formal properties, and identity rules follow in their own steps. The checkpoint awaits approval of the glossary and accompanying record.

**DEC-007 — Step 3 approved.** On 2026-11-30, the user replied, “approved continue” to the reviewed glossary and accompanying record. The checkpoint table identifies both exact snapshots. The terms govern the Step 4 proposal. Class and property choices retain their own approval steps.

## Step 4 — Define classes and hierarchy

**DEC-008 — Proposed bridge class model.** The [OWL ontology](ontology.ttl) adds one named class, `Write claim`. Its [taxonomy](taxonomy.md) traces its definition, identity, and membership to the approved glossary and all three questions. The local ontology IRI is `urn:uuid:b5ede115-b9f8-461c-9f1e-6f7292c79ba6`. The version IRI for `0.1.0-draft.1` is `urn:uuid:9a5c66e0-5b6d-45cb-a683-a7e483109841`. S01–S04, S08, S12.

| Design choice | Reason |
|---|---|
| Give each supported handoff-to-effect connection a named claim individual. | One identity can carry the selected context and support both lookups. A bare endpoint-to-table property would leave no claim to inspect when the written target is unresolved. The qualified relation pattern gives the connection its own resource. CQ-001–CQ-003. |
| Use the same class for resolved and unresolved table cases. | Resolving the SQL target can change the answer while the handoff-to-effect connection stays the same. A separate class for each resolution state adds no claim identity or query capability. When the implementation is missing, the evidence stops earlier. A resolved logging call also supplies no write claim. CQ-001–CQ-003. |
| Reuse the participant classes and model evidence through its roles. | The backend owns the handoff, selected path, and implementation resolution. SQL owns the effect, written reference, scoped table, and schema details. Source spans can support multiple facts. A generic claim superclass or separate evidence types add no necessary classification for this scope. CQ-001–CQ-003. |

The class has only the implicit superclass `owl:Thing`. Relationship definitions and evidence obligations belong to Step 5. Formal identity rules and data constraints belong to Step 6. The OWL class declaration adds no property, subclass, equivalence, or existence axiom over the two independent modules.

### Reproduce the offline schema composition

The following commands record the original Step 4 run from the bridge directory with pinned ROBOT `1.9.11` on `PATH`. The [schema lock](schema-dependencies.sha256), SHA-256 `8b98f767d26a002f6d7034f9602e031389b6f4ada1df3bd17b141b7d84fc0bba`, pins both schema inputs from Step 2. The [generated OWL composition](validation-reports/composed-stage-4.ttl), SHA-256 `a4de6182b4e63bf1c12758bcb2589c59c7c2081a26b8d6239ea0afe9dfc0c6c6`, was the input to the Step 4 manifest. To rebuild that composition, use a Turtle copy of the exact reviewed Step 4 OWL snapshot as the first input. S02–S03, S12–S13.

```bash
shasum -a 256 -c schema-dependencies.sha256 &&
  robot merge --input ontology.ttl --input ../backend/ontology.ttl \
    --input ../sql_database/ontology.ttl --output validation-reports/composed-stage-4.ttl
```

**DEC-009 — Step 4 approved.** On 2026-12-01, the user replied, “OK yes, I approve Step 4. Let's move to Step 5 and define the bridge relationships and evidence requirements, keeping the write claim valid when the table is unresolved.” The checkpoint table identifies the exact reviewed artifacts. The unresolved-table requirement governs the relationship design and evidence checks in Step 5.

## Step 5 — Define properties

**DEC-010 — Proposed bridge relationships.** The [OWL ontology](ontology.ttl) adds five object properties with `Write claim` as their domain. The [relationship contract](relationships.md) specifies their direction, evidence, and display behavior. The class IRI and meaning stay the same. The version IRI for `0.1.0-draft.2` is `urn:uuid:74f5d6aa-16ab-4465-8384-56cdaf3f04f4`. S01–S04, S08, S12.

| Decision | Consequence |
|---|---|
| Connect the claim to the backend handoff and SQL effect. | The backend path retains the mounted operation, selected guard, and concrete callable binding. SQL retains the written target and its resolution. A claim needs source support for the connection from that handoff to that effect. CQ-001–CQ-003. |
| Use three evidence roles over the existing pinned source-span type. | Write-path and SQL effect evidence support admitting the write. Table-binding evidence qualifies showing the exact scoped table. Withholding that later evidence preserves the supported write and its claim identity. A linked span provides a locator for checking the fact. CQ-001–CQ-003. |
| Use the same claim in both lookup directions. | Query the supported claims and the SQL-owned resolution to display “can write to.” Resolve the exact target in its connection, database, schema, and revision before projecting. Keep contributing claim IDs when the canvas collapses either side. CQ-001–CQ-003. |

The model adds no new literal fields, property chains, inverses, or cardinality axioms. The evidence contract identifies the conditions for emitting a claim or a table answer. Step 6 will define graph constraints and integrity checks. Step 7 will use pinned joint fixtures and verify the competency answers and projection. S04, S08, S11–S13.

The [Stage 5 composition](validation-reports/composed-stage-5.ttl), SHA-256 `49d5627d7beea2a5ade2cc781fe1b0a2b5b0324044875df924b1a88c25c32c46`, is the input to the [validation manifest](validation.json). Reproduce it from the bridge directory with the pinned tools.

```bash
shasum -a 256 -c schema-dependencies.sha256 &&
  robot merge --input ontology.ttl --input ../backend/ontology.ttl \
    --input ../sql_database/ontology.ttl --output validation-reports/composed-stage-5.ttl
```

**DEC-011 — Step 5 approved.** On 2026-12-01, the user replied, “approved let's run validation” to the reviewed relationship checkpoint. The checkpoint table identifies the exact reviewed artifacts. The two evidence requirements for admitting a write and the separate table qualification govern Step 6.

## Step 6 — Define facets

**DEC-012 — Proposed bridge validation.** Keep the approved OWL model byte-for-byte. The [validation rules](constraints.md) use SHACL Core for counts and asserted types, local SPARQL for cross-record checks, and source review to establish factual support. A claim requires one handoff, one effect with a written target, and evidence for the path and effect. Table-binding evidence is optional. When supplied, it qualifies one SQL table resolution for the same written reference, repository, and revision. A stale or unsupported table link can be withheld while the admitted write remains visible. CQ-001–CQ-003. S02–S04, S06, S11, S13.

| Step 6 input | SHA-256 |
|---|---|
| [Bridge shapes](shapes.ttl) | `17a710702365abf6c36197c6320ad42cc8f742c7a8175ba72acc25ebe7544412` |
| [Bridge integrity query](queries/relationship-integrity-violations.rq) | `4d3eb2c1ee61c15cf21efec412798fd4dd8ec1ad84806eea0e3c4ba5f6b19b44` |
| [Reviewed Step 6 validation manifest](validation-reports/run-OFBiVb/approved-manifest.txt) | `061ced2a1925f4c56dc7cb6eb55f922ef7473e2f342865adfcd0328922799f76` |
| [Unresolved-write probe](fixtures/constraints-unresolved.ttl) | `952822a5b22f6a55a4e44c4d0240257af9657fc10b288264188ad8c34f7257ac` |
| [Resolved overlay](fixtures/constraints-resolved-overlay.ttl) | `d272179526ebc3828bfc40e409cd235dacab29579904b469de3f0c69b6ff4db1` |
| [Invalid shape probe](fixtures/constraints-invalid.ttl) | `1914fb6f11299af1df563b21b34db3a8757fe6595b649f1d1385030f4c2f1d25` |
| [SHACL report check](queries/constraint-probe-violations.rq) | `324ad0ca32ecf884e2b0efe03ec1a2070c727a15f0ec9662b8869b88d4dc757f` |
| [Invalid joins overlay](fixtures/constraints-invalid-joins.ttl) | `8c5e6ad160575db65ea4720de508fc10333d52daf86fbe268c59f38078cee680` |
| [Existing backend context probe](../backend/fixtures/constraints-resolved.ttl) | `0288298d8c1d1f4e0467e7d4780585a016f58f75234604e11fb0a8747fe68757` |

The native schema, shape, and query pins are listed in Step 2. Use the same composed OWL input from Step 5. The checks exercise synthetic graphs. Source-backed cases and exact competency answers remain Step 7 work.

**DEC-013 — Step 6 approved.** On 2026-12-01, the user replied, “OK yes, I approve Step 6. Let's move to Step 7 and build the pinned joint fixtures, with Flask first and Fastify as the comparison. Include the unresolved table case and verify all three competency questions.” The checkpoint table identifies the exact reviewed artifacts. The approved graph constraints govern Step 7.

## Step 7 — Create instances and verify

**DEC-014 — Proposed bridge release candidate.** The [representative examples](instances.md) cover the direct Flask path first, followed by Fastify's layered storage and logging bindings. Both examples add an explicit SQLite primary key to the derived source. The unresolved Flask variant withholds the allocation and declaration evidence from the graph while retaining the write. The Fastify gap withholds the storage implementation and retains the call. S02–S05, S07, S15.

| Question | Candidate answer |
|---|---|
| CQ-001 | The two Flask mounts return distinct write claims for the same scoped `main.files`. Fastify's storage path returns a separate scoped table and claim. The rejected, logging, and unknown implementation paths supply no write claims. A separate same-name SQLite allocation and stale evidence supply no resolved answer. |
| CQ-002 | The reverse query returns the same respective claim and table IDs with `id INTEGER PRIMARY KEY`, `filename TEXT`, and the declaration span. The projection probe preserves the exact contributing claim rows in all four independent expansion states. |
| CQ-003 | Withheld table binding preserves each Flask write claim, guard, effect, written target, and both required evidence roles. The result has no table. Withheld Fastify implementation retains the written `this.repository.save` with its gap and no write claim. |

### Release candidate

The candidate retains ontology IRI `urn:uuid:b5ede115-b9f8-461c-9f1e-6f7292c79ba6`, version `0.1.0-draft.2`, and version IRI `urn:uuid:74f5d6aa-16ab-4465-8384-56cdaf3f04f4`. The [authored OWL](ontology.ttl) and [composed OWL](validation-reports/composed-stage-5.ttl) match Step 5. The [bridge shapes](shapes.ttl) and [integrity query](queries/relationship-integrity-violations.rq) match Step 6. The native dependencies remain locked to the Step 2 versions and hashes. The candidate introduces no new classes, properties, or graph constraints.

| Candidate input | Exact pin |
|---|---|
| Flask source snapshot | `sha256:c1ddde1b469c54a61aefaeba6b74d3e82e81589337c9d5277532714fe4914b8f` |
| Fastify source snapshot | `sha256:95b7ab8aebaccf7742986626c1efb689f485a0e52c662c5687fe7f24cf30940f` |
| [Source evidence index](fixtures/representative/source-evidence.json) | SHA-256 `5652d65470d13e2f4dec1043f5bb8013ed3fe7ca9b1e2c96981aee136564cdab` |
| [Stage 7 manifest](validation.json) | SHA-256 `b3adba134e25bb32f374fae372ebebcbd8fe3436e56c2d209de69f94543785e1` |
| Fixture and query corpus | SHA-256 `dc655b522cda45849e2fbad844a490c02f4de3daf3bae194145a7a6a63406c8e` across `instances.md`, `validation.json`, `queries/*.rq`, and every file below `fixtures/`. Sort module-relative POSIX paths and hash the `<file SHA-256>  <path>` lines with one LF after each line. |

The examples preserve the three required meanings with one claim class and a revision-scoped pair of participants. The profile, native validators, and negative controls check coherence and reuse. Framework mechanisms and UI projections use the same claim identity and add no obligations to the standalone modules. Automatic extraction, production canvas integration, cross-revision identity, broad engine coverage, and runtime history remain outside the candidate. Maintenance ownership remains open.

**DEC-015 — Bridge release candidate approved.** On 2026-12-01, the user replied, “I approve this release candidate.” The approved snapshots bind the Step 7 answer corpus, source revisions, approved standalone dependencies, and CHECK-007. The follow-on Storybook experiment can exercise the approved bridge on a new pinned example. This approval concerns the ontology and representative evidence.

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| CHECK-001 | 1 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 1`. Supplemental Python `3.14.3` checks via `python3 -` and `git diff --check`. | Runner input digest `a0e88284b432cc25296b18b9e7d0f6e5fa362f0597775d49cf13da955cd2c1c4` before recording the check. | Record structure and input stability passed. The two approved standalone records and their OWL and shape digests, the research digest, both framework source revisions, the three inherited questions, and local links were checked. Formal validation is inapplicable at Step 1. The bridge acceptance cases remain proposals. | [Report](validation-reports/run-vh1glC/report.json), SHA-256 `9d89bb57aadc1a1bba74793b2d1f172481733b6e38a0377bd3c8c5d90c9dc8aa` |
| CHECK-002 | 2 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 2`. Supplemental Python `3.14.3`. In a temporary directory, `robot merge` with a fresh header and two explicit local ontology inputs, `riot --validate`, `robot validate-profile --profile DL`, and `robot reason --reasoner hermit --equivalent-classes-allowed asserted-only`. Tool versions in S13. | Runner input digest `8d4277be0152bee08f38e0b2cc887da9ef75b36bf9ab336b9e9d2bffb35ce1b4` before recording the check. The checked record contains six dependency file digests. | Record structure, input stability, Step 1 snapshot and answer contracts, dependency pins, and local links passed. The temporary combined schema retained 176 named class and property declarations and one ontology header. It passed Turtle, OWL 2 DL, and HermiT checks. Formal validation of bridge definitions is inapplicable at Step 2. The schema check joins no matching instance data and establishes no endpoint-to-table answer. | [Report](validation-reports/run-Z1I3sN/report.json), SHA-256 `d93103528341d6ae3e25a987dea7cbe8ceff39b98a8fdb645c3850305ae72be6` |
| CHECK-003 | 3 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 3`. Supplemental Python `3.14.3` checks via `python3 -` and `git diff --check`. | Runner input digest `5f0acdbb53ef10524ef99217fa34db55b8ee1b7660cb965d20e94ff537bf1781` before recording the check. The checked record includes the exact glossary digest. | Record structure and input stability passed. Checked both approval snapshots, three required CQ traces, nine draft term entries, 19 term references against their owning ontologies, five planned example cases, manifest, and local links. Formal bridge validation is inapplicable at Step 3. Joint instance and extraction claims remain untested. | [Report](validation-reports/run-NcjSJz/report.json), SHA-256 `1de835f6dda90e3a96070ad790ea24b4d3cce383a9b95306e307cdaa0451bae4` |
| CHECK-004 | 4 | Pinned Node, Jena, ROBOT with HermiT, and Temurin versions in S13. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 4`. Supplemental `riot --validate`, `robot validate-profile --profile DL`, and `robot reason --reasoner hermit --equivalent-classes-allowed asserted-only` on the authored bridge and each independent schema. `robot convert --format ofn`, Python `3.14.3`, `cmp`, and `git diff --check` checked composition, taxonomy, snapshots, and file integrity. | Runner input digest `f774b62b0d8c0736d6facf9523893c97eba58344ab7433abb74a0f59683164f1` before recording the check. The checked record pins the source schemas, bridge ontology, taxonomy, schema lock, and generated composition. | Turtle parsing, OWL 2 DL profile, HermiT coherence, and input stability passed. The offline rebuild reproduced the same bytes. The composition retains all 732 non-header axioms from the three inputs, with 177 named declarations. The reasoned graph retains the 14 named class hierarchy axioms without new named equivalences. A temporary `Write claim` subclass-of-`owl:Nothing` mutation was rejected with one unsatisfiable class. The taxonomy matches the OWL label, definition, and class IRI. SHACL, executable CQ answers, and source extraction await the applicable stages. | [Report](validation-reports/run-4RMnx9/report.json), SHA-256 `c7fefc8fbcdccc72b58a7018d1e682f59a1be9128df945286d6e97600dc249cf` |
| CHECK-005 | 5 | Pinned tools in S13. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 5`. Supplemental `riot --validate`, `robot merge`, `robot convert --format ofn`, `cmp`, Python `3.14.3`, and `git diff --check` checked schema and artifact correspondence. `sparql --data <probe.ttl> --query <probe.rq> --results=JSON` compared exact rows on temporary synthetic graphs. `robot validate-profile --profile DL` and `robot reason --reasoner hermit --equivalent-classes-allowed asserted-only` checked the schema with resolved and unresolved synthetic claims separately. | Runner input digest `9d824d5e78c435ac44af75e546a379b39c96ac482a331cccb1ad68d396154857` before recording the check. The record pins both schemas, the authored bridge, the relationship contract, and the composed schema. | Turtle parsing, OWL 2 DL, HermiT, input stability, and the local byte-for-byte rebuild passed. The five property definitions match the contract. The 732 prior axioms and 14 named hierarchy axioms were preserved. Ten synthetic SELECT checks passed. Both lookup directions reused the same IDs. Missing or stale table evidence and a wrong database scope withheld only the table answer. Stale write evidence withheld the write. A logger and an unresolved implementation retained distinct call prefixes without bridge claims. Resolved and unresolved example graphs were both coherent. SHACL, pinned joint-source acceptance, automatic extraction, and canvas behavior remain unverified. | [Report](validation-reports/run-eL14kt/report.json), SHA-256 `b636ac321b9ddfb432d4a952900a4b3169b05c76f0fdaf8e6236e43845d3c985` |
| CHECK-006 | 6 | Pinned Node, Jena, ROBOT with HermiT, and Temurin versions in S13. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 6`. Supplemental `riot --output=TTL`, `shacl validate`, `sparql` with JSON results, `robot validate-profile --profile DL`, `robot reason --reasoner hermit --equivalent-classes-allowed asserted-only`, Python `3.14.3`, and `git diff --check`. Reproduction commands in the validation rules. | Runner input digest `3877256ebad3f20dab53684141be24f07aa6a47bbcf112b78c9ef8e24467869c` before recording the check. The record pins the rules and inputs, including the native shapes and queries used in the supplemental checks. | The composed OWL and both valid synthetic examples passed OWL 2 DL and HermiT. The resolved and unresolved graphs passed all three shape sets and returned zero findings from all three integrity queries. The same claim, SQL effect, and written target IDs appear in both cases. Only the resolved graph returned a table. The malformed shape probe returned exactly seven expected findings. The invalid-joins overlay passed local bridge SHACL and returned the nine expected integrity findings across seven rules. These results validate graph structure and joins. The pinned Flask and Fastify cases, source support, and canvas behavior remain unverified. | [Runner report](validation-reports/run-OFBiVb/report.json), SHA-256 `e8302e9b005fac824440b78ca08e6a1f594f830064e0dc518df49389f3253b22`. [Composed probe results](validation-reports/run-OFBiVb/integrity-results.json), SHA-256 `de87c55790df34f7472681fcd229e9a158e78ea4c1af3a24ee04f87de0fde148`. |
| CHECK-007 | 7 | Pinned ontology tools in S13. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/backend_sql_bridge/validation.json --stage 7`. `node packages/ontology/backend_sql_bridge/fixtures/representative/verify-instances.mjs` checked pins, exact results, native shapes and joins, four projection states, and OWL mutations. `bash packages/ontology/backend_sql_bridge/fixtures/representative/verify-frameworks.sh` exercised Flask `3.1.2` with Python `3.14.3` and Fastify `5.6.2` with Node `v26.10.0` and cached isolated dependencies. The Stage 7 runner revalidated both native modules from temporary byte-matched copies. Python and `git diff --check` verified revisions and file integrity. | Runner input digest `d26b589ab22ff0b2e39823b6e6cc1cc00f640acfd9cfde87f69373c44b298e11` before recording the check. The checked record pins the 30-file corpus, exact source revisions, and approved dependencies. | All four joint graphs passed OWL 2 DL, HermiT, all three shape sets, and all three integrity queries. All seven bridge ASK assertions and the exact forward, reverse, schema, evidence, and Fastify call results passed. The two Flask mounts share the table and retain their distinct claim IDs even without table binding. Wrong-scope and stale-table mutations withheld only the table answer. HermiT permitted denial of the missing resolution and rejected denial of the asserted resolution. The four test projection states preserved claim rows and evidence. Both framework runtime probes and both native runner regressions passed, including 12 backend and 18 SQL ASK checks. The bridge retained the seven expected SHACL findings and nine exact cross-record violations from Step 6. Automatic extraction and production canvas behavior remain unverified. | [Bridge runner](validation-reports/run-JF4QTa/report.json) `e22ac38db6ca74ecf3c34ec34b2b8de375b31f0f8736faa91c3fc76a26e573a0`. [Exact results](validation-reports/run-JF4QTa/representative-results.json) `bf5ea36a89d084b6ac8d293cc167c58bd54ead80a901210380089396065825a5`. [Framework runtime](validation-reports/run-JF4QTa/framework-results.txt) `3ddd05c63403b9d351eff7c26016225ec94d0f15be5717f84af0a20cd03dd1a1`. [Backend regression](validation-reports/run-JF4QTa/backend-regression.json) `acc8606ccbeefb4d52928b0f97afec5df0e85be92140eba678dfca0ef1ebdbfe`. [SQL regression](validation-reports/run-JF4QTa/sql-regression.json) `6c0621502d892b6d6a6222a14cf843ade1f16008e7e342fd131edc7f3a769b09`. [Stage 6 integrity regression](validation-reports/run-JF4QTa/stage6-integrity-regression.json) `4f497218d969c4cfe73cbe91692f084d0d5d1f49eaa79b1d39c58076d3f10570`. |

## Source register

| ID | Author / owner, title | URL or path | Version / revision and section | Evidence and limitations |
|---|---|---|---|---|
| S01 | Narys standalone SQL module | [Competency questions](../sql_database/development.md#competency-questions) | CQ-001 through CQ-003, deferred integration questions | Source of the preserved question IDs, including reverse lookup and unresolved table behavior. |
| S02 | Narys standalone backend module | [Approved release](../backend/development.md#final-release-checkpoint) · [Relationship contract](../backend/relationships.md#reusable-behavior) | DEC-016, version IRI `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5`. Reviewed record SHA-256 `e7dd7c754682e017bda9cc72c878213fb85a7f2cedc438c77c7752056340def2`. | Owns vetted endpoint, path, handoff, and implementation-binding semantics. Its acceptance covers CQ-013 through CQ-016. |
| S03 | Narys standalone SQL module | [Approved release](../sql_database/development.md#final-release-checkpoint) · [Relationship contract](../sql_database/relationships.md) | DEC-020, version IRI `urn:uuid:d6a75b59-0829-42e8-a137-61b1cde6bea1`. Reviewed record SHA-256 `62ec02b1b703695f39bec86383b7a41a96cf501a45c13c268b79e7fb2a9b0e47`. | Owns statement effects, written target references, resolution, and schema details. Its standalone questions exclude this bridge. |
| S04 | Narys research, *Federating the backend and SQL ontologies* | [Findings and proposed acceptance checks](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-11-30-federating-backend-and-sql-ontologies.md#6-conclusions-and-recommendations) | 2026-11-30, SHA-256 `40ffc259043996bc9c48dd5b8184b343e5d52459cc36cfc7f87c6a018f893514`, §§4 and 6 | Explains why a joint fixture needs common pinned evidence and why a known write with an unresolved table is a distinct case. |
| S05 | Narys authored backend examples | [Instances](../backend/instances.md) · [Source evidence index](../backend/fixtures/representative/source-evidence.json) · [Flask storage](../backend/fixtures/representative/source/flask/storage.py) · [Fastify logger](../backend/fixtures/representative/source/fastify/logging-repository.mjs) | CHECK-008. Flask `sha256:2dbe8617717027406f1b2f7a3b81bcc553e110bb5bc3a2f21722c3b35e252ead`. Fastify `sha256:1489f69588690a4bbc84e0791782a008d8d418fcf5b9c4ac08fd116d0954047e`. | Existing examples verify direct and layered paths, multiple mounts, and a logging delegate. The planned joint fixture needs SQL evidence from the same source. |
| S06 | Narys specification | [Observable behavior](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#3-observable-behavior) | SPEC-001, SPEC-008, SPEC-020 and source correspondence rules | Requires revision-pinned evidence and visible gaps for insufficient support. |
| S07 | SQLite, *In-Memory Databases* and *CREATE TABLE* | [In-memory databases](https://www.sqlite.org/inmemorydb.html) · [Primary key](https://www.sqlite.org/lang_createtable.html#the_primary_key) | Accessed 2026-11-30, ordinary `:memory:` connections and primary-key declarations | Different ordinary `:memory:` connections have separate databases. The new fixture can declare an explicit primary key for CQ-002. |
| S08 | W3C, *Defining N-ary Relations on the Semantic Web* | [Pattern 1](https://www.w3.org/TR/2006/NOTE-swbp-n-aryRelations-20060412/#pattern1) | Working Group Note, 2006-04-12, accessed 2026-11-30 | Illustrates a relation resource with participant roles and attributes. Used as guidance. |
| S09 | W3C, *PROV-O: The PROV Ontology* | [Derivation property and axioms](https://www.w3.org/TR/2013/REC-prov-o-20130430/#wasDerivedFrom) · [Registry entry](https://lov.linkeddata.es/dataset/vocabs/prov) | Recommendation, 2013-04-30, accessed 2026-11-30 | Defines provenance semantics. The registry aids discovery. |
| S10 | W3C, *SKOS Simple Knowledge Organization System Reference* | [Concept mappings](https://www.w3.org/TR/2009/REC-skos-reference-20090818/#mapping) | Recommendation, 2009-08-18, §10, accessed 2026-11-30 | Describes alignment between concepts. Supplies no source-path meaning. |
| S11 | W3C representation and validation standards | [Turtle](https://www.w3.org/TR/2014/REC-turtle-20140225/) · [RDF datasets](https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/#section-dataset) · [SHACL validation](https://www.w3.org/TR/2017/REC-shacl-20170720/#validation) · [SPARQL query on datasets](https://www.w3.org/TR/2013/REC-sparql11-query-20130321/#rdfDataset) | Recommendations, 2013–2017, accessed 2026-11-30 | Supplies syntax, graph selection, validation, and query semantics. |
| S12 | W3C, OWL 2 Structural Specification. IETF, RFC 9562 | [Ontology version and imports](https://www.w3.org/TR/2012/REC-owl2-syntax-20121211/#Ontologies) · [UUID format](https://www.rfc-editor.org/rfc/rfc9562.html#section-4) | OWL 2 second edition, 2012-12-11. RFC 9562, May 2024. Accessed 2026-11-30. | Covers version IRIs, transitive import closure, and UUID URN syntax. |
| S13 | ROBOT and the Narys local verification toolchain | [ROBOT merge](https://robot.obolibrary.org/merge#import-closure) · [Tool versions and checksums](../sql_database/development.md#local-verification-tools) · [Runner](../../../.agents/skills/develop-ontology/scripts/validate-ontology.mts) | ROBOT `1.9.11`, Jena `6.3.0`, Node `v26.10.0`, Temurin `25.0.2+10-LTS`. Runner SHA-256 `ed4f9813450d73e2fe2665ef2573817ef1a476630269adba0b33c0ad463ddb84`. | Documents merge behavior. The starter expects an import-free working closure. |
| S14 | Narys repository license | [LICENSE](../../../LICENSE) | Apache License 2.0. SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Records the repository license context. This checkpoint makes no distribution decision. |
| S15 | Narys authored joint Flask and Fastify fixtures | [Pinned source and coverage](fixtures/representative/source-evidence.json) · [Examples and repeatable checks](instances.md) | Source snapshot digests in the release candidate. Flask `3.1.2`. Fastify `5.6.2`. | Verifies direct and layered paths, declared table details, and two independent gaps in evidence. The graphs are authored. |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| 2026-11-30 — Open bridge Step 1 | Backend DEC-016 and SQL DEC-020 | User requested a separate bridge for the three integration questions and selected the framework sequence. | DEC-001 records the direction. DEC-002 proposes the initial write boundary and acceptance cases. | Step 1 awaits approval. |
| 2026-11-30 — Approve bridge Step 1 | DEC-002 proposed the scope | User approved the checkpoint and requested continuation. | DEC-003 records the exact approved scope and three required CQs. | Step 1 approved. |
| 2026-11-30 — Draft bridge Step 2 checkpoint | DEC-003 approved the scope | Compared the approved vocabularies, qualified relation and provenance references, and reuse alternatives. | DEC-004 proposes one-way dependencies, a local qualified claim, and an offline verification plan. | Step 2 awaits approval. |
| 2026-11-30 — Approve bridge Step 2 | DEC-004 proposed reuse | User explicitly approved the reuse checkpoint and requested continuation. | DEC-005 records the exact approved plan. | Step 2 approved. |
| 2026-11-30 — Draft bridge Step 3 checkpoint | DEC-005 approved reuse | Enumerated the terms needed for the three approved questions and checked their boundaries against the planned cases. | DEC-006 proposes the bridge glossary and reused vocabulary. | Step 3 awaits approval. |
| 2026-11-30 — Approve bridge Step 3 | DEC-006 proposed the glossary | User approved the reviewed glossary and record and requested continuation. | DEC-007 records the exact approved snapshots. | Step 3 approved. |
| 2026-11-30 — Draft bridge Step 4 checkpoint | DEC-007 approved the glossary | Defined the qualified write claim and assembled the pinned local validation inputs. | DEC-008 proposes the class ontology and taxonomy. | Step 4 awaits approval. |
| 2026-12-01 — Approve bridge Step 4 | DEC-008 proposed the class model | User approved the checkpoint and confirmed that missing table resolution preserves the write claim. | DEC-009 records the exact approved class artifacts. | Step 4 approved. |
| 2026-12-01 — Draft bridge Step 5 checkpoint | DEC-009 approved the class model | Defined the claim participants, separate evidence roles, and rules for a resolved table answer. | DEC-010 proposes the relationship model and operational contract. | Step 5 awaits approval. |
| 2026-12-01 — Approve bridge Step 5 | DEC-010 proposed the relationship model | User approved the relationship checkpoint and asked to run validation. | DEC-011 records the exact approved artifacts. | Step 5 approved. |
| 2026-12-01 — Draft bridge Step 6 checkpoint | DEC-011 approved the relationships | Defined and exercised the local shape and cross-record rules for resolved and unresolved writes. | DEC-012 proposes the validation rules. | Step 6 awaits approval. |
| 2026-12-01 — Approve bridge Step 6 | DEC-012 proposed the constraints | User approved the checkpoint and requested the two pinned framework cases and all three competency checks. | DEC-013 records the exact approved artifacts. | Step 6 approved. |
| 2026-12-01 — Draft bridge Step 7 checkpoint | DEC-013 approved the validation rules | Pinned the joint source examples and verified the complete, partial, and negative cases. | DEC-014 proposes the bridge release candidate. | Step 7 awaits release approval. |
| 2026-12-01 — Approve bridge release candidate | DEC-014 proposed the release | User approved the candidate and requested a separate Storybook extraction experiment. | DEC-015 records the exact approved review artifacts. | Step 7 approved. |


## Software federation integration — 2026-12-04

The requested foundation migration is applied in the working ontology. See [integration notes](software-integration.md) and [federation integration record](../software/development.md#federation-integration). Historical approval references and report files remain unchanged. The new ontology version and composed schema require fresh release validation.
