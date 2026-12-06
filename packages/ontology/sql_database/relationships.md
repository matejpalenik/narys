# Relationship contract for the standalone SQL module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 5 approved. [OWL properties and canonical definitions](ontology.ttl), revision `0.1.0-draft.2`, SHA-256 `c363a3028687ec0dab8967693b6e543c2db769d3caa1d265791d2aebdab43acc`. [Approved class boundaries](taxonomy.md) · [Approved questions](development.md#competency-questions) · [Step 6 validation rules](constraints.md).

Start with the relationship the engineer needs to inspect. A table has columns. A statement can insert into the table. A migration can rename one of its columns. These are three different claims with different source requirements.

## How Narys can use the relationships

- **Direction.** Each row reads from source to target. A list of endpoint types gives alternatives. A named superclass also admits its subclasses. OWL domains and ranges describe implications of the relation. Checks for expected endpoint types and required fields belong to Step 6.
- **Evidence.** For each source claim, keep repository identity, immutable revision, path, source span, and what the span establishes. Identify the declaring and binding spans independently when they differ. Add guard, engine, configuration and transaction context where they affect the claim. An occurrence in the domain, evidence about it, and its presentation have separate identities.
- **Unresolved links.** Record the expression and reason for an unresolved binding in the evidence record. Show the partial finding without a resolved edge. Missing, ambiguous and contradicted bindings can each justify withholding an edge. A missing edge conveys no negation.
- **Identity.** Deduplicate equivalent claims only within the same scoped source occurrence, referenced identities and qualifiers. Keep separate use sites, key positions, grants, migration actions, and executions when they differ.
- **Projection.** A canvas edge such as ‘can insert into’ may summarize a supported statement effect and resolved target. Keep the effect, context and evidence reachable from the edge. Navigate incoming links by reverse lookup. Use containment to reveal detail. The OWL model declares no inverse, transitive, symmetric, functional or chain axioms.
- **Literals.** The catalog defines the meaning of literal-valued properties. Datatype, allowed values, cardinality and validation belong to Step 6. Row shape is represented through relation columns. A general mapping of individual cell values to columns is deferred because the approved questions query declared shape and execution results, which have their own identities.

## Property catalog

### Schema and keys

Question references — CQ-004, CQ-005, CQ-006, CQ-008, CQ-009, CQ-010.

Identify a declared object by its logical database and applicable namespace or owning relation. Keep the name-resolution context of the declaration. Match revisions using explicit continuity evidence. Use the same ID for the same object and separate IDs for distinct objects with the same name.

Give each index key term an identity within its index and declared position. For a foreign key, use the written local column occurrence as the identity of each pairing slot. Give the referenced relation and any written counterpart column their own reference occurrences. Record position starting at 1. This preserves order in data even when the triples arrive in a different order.

Resolve the remote side of a foreign key only when the target table and the full ordered column pairing are supported. Attach the table to the written relation reference with `resolves to`. Attach each remote column to the corresponding local slot with `has resolved counterpart column`. The written counterpart stays available for inspection when present. When the source omits the remote column list, use the referenced key and dialect rule only if that binding can be checked. Retain the foreign key, local column references, and any written remote names when the binding is incomplete. Keep resolved foreign key target links absent in that case. [PostgreSQL constraints](https://www.postgresql.org/docs/19/ddl-constraints.html) · [SQLite foreign key support](https://www.sqlite.org/foreignkeys.html)

| Property | Source → target | Example | Evidence rule and boundary |
|---|---|---|---|
| contains schema namespace | SQL database → Schema namespace | The PostgreSQL metadata database contains public. | Resolve CREATE SCHEMA or the applicable engine namespace. SQLite main is a connection's database qualifier. |
| contains schema object | SQL database / Schema namespace → Relational schema object | public contains files. SQLite main's database contains its files table. | Resolve the object's declaring scope and any search path. A similar name in a sibling scope is insufficient. |
| defines schema object | Schema definition → Relational schema object | A CREATE TABLE declaration defines files. | Match the declaration or ORM mapping to the object's identity. A model name alone does not establish a table. |
| has column | Named relation → Column | files has owner_id. | Locate the column declaration or a resolved named view projection. A projected query alias alone does not establish a table column. |
| has SQL type | Column → SQL data type | files.owner_id has PostgreSQL bigint. | Resolve the declaration and dialect. A host-language number type alone is insufficient. |
| has row | Named relation → Row | Synthetic files row 101 belongs to files. | Use example data here. Application source can establish the row shape. |
| has integrity constraint | Table → Integrity constraint | files has its primary key and owner foreign key. | Read SQL or explicit ORM constraint declarations. An ORM association alone does not establish a foreign key. |
| constrains column | Integrity constraint → Column | The files primary key constrains id. | Resolve the local column in the constraint declaration. A remote foreign key target plays a separate role. |
| indexes relation | Index → Named relation | files_owner_idx indexes files. | Resolve the target of CREATE INDEX or equivalent metadata. Shared column names do not establish the relation. |
| has index key term | Index → Index key term | files_owner_idx has the slot for created_at. | Read the ordered key list. Columns included only for coverage remain outside the key sequence. |
| keys on column | Index key term → Column | The first term keys on owner_id. | Resolve that key term in the indexed relation. An expression that uses owner_id is recorded as an expression term. |
| includes non-key column | Index → Column | The PostgreSQL index includes size_bytes. | Read the INCLUDE clause or dialect equivalent. Engine-managed auxiliary columns do not establish explicit inclusion. |
| has referencing column reference | Foreign key → Target reference | The files owner foreign key has a local owner_id slot. | Read the local column list or inline constraint and record its order. |
| has referenced relation reference | Foreign key → Target reference | REFERENCES users supplies the users reference. | Read the constraint clause in its name-resolution context. This reference can exist without a resolved endpoint. |
| names counterpart column | Target reference → Target reference | In the second slot, owner_id names the remote id occurrence. | Pair explicit column lists by position. With an omitted referenced list, preserve that clause and resolve by the applicable dialect key rule. |
| has resolved counterpart column | Target reference → Column | The local owner_id slot has users.id as its counterpart. | Require the complete foreign key binding and column pairing. A similar name or an assumed id column is insufficient. |
| resolves to | Target reference → SQL database / Relational schema object / Connection target / Database role | The users reference resolves to the table in the correct database and scope. | Check the reference, destination identity, and any bindings across files. Ambiguous, contradicted, or missing binding leaves this edge absent. |
| declared name | Named resource in context → literal | files, app_writer, or public. | Preserve the declared spelling and qualification in context. Matching names alone do not establish identity. |
| declared nullability | Column → literal | A NOT NULL declaration records false for permitting NULL. | Use the declaration and applicable dialect rules. Missing evidence does not establish either value. |
| column default expression | Column → literal | created_at has CURRENT_TIMESTAMP as its default. | Read the default declaration. The expression does not establish a value in a particular row. |
| ordinal position | Index key term / Target reference → literal | created_at occupies position 2 in the index key. | Count the declared sequence from the first term. Do not rely on RDF triple order or fill in missing positions. |
| written target expression | Target reference → literal | users, id, or process.env.DB_ROLE. | Preserve the source expression and its context. Do not expose credential values. |
| index key expression | Index key term → literal | lower(path) is one expression term. | Capture the expression from the index declaration. Its input columns are not independent index terms. |
| declared referential action | Foreign key → literal | ON DELETE CASCADE. | Read the foreign key action clause. A cascade declaration does not establish that any deletion occurred. |

### Connections and privileges

Question references — CQ-007, CQ-010.

Bind each access relationship to the applicable client, configuration and source path. Keep conditional access paths distinguishable. Use the chosen driver, file or server endpoint, database, and role evidence only within that context. Server use is optional. [PostgreSQL architecture](https://www.postgresql.org/docs/19/tutorial-arch.html) · [SQLite embedded architecture](https://www.sqlite.org/serverless.html)

Treat a grant as one identifiable assignment to a grantee for a privilege and resource in its authorization context. Split a declaration into more than one assignment when those participants differ. A known grant can remain visible when the client role is unknown. Show an unresolved role setting without claiming that the client receives that grant. [PostgreSQL GRANT](https://www.postgresql.org/docs/19/sql-grant.html)

| Property | Source → target | Example | Evidence rule and boundary |
|---|---|---|---|
| has repository | Data access layer → Repository | A storage layer includes FileRepository. | Resolve the repository's definition and registration in the data access layer. Naming a folder repositories is insufficient. |
| uses ORM | Data access layer / Repository → Object–relational mapper (ORM) | FileRepository uses an ORM to save file metadata. | Follow the data access operation to an ORM instance or API. An installed dependency alone is insufficient. |
| uses database client | Data access layer / Repository / Object–relational mapper (ORM) / Migration runner → Database client | The migration runner uses the application database client. | Resolve the receiving client along an applicable code path. Reject an unrelated client's import. |
| uses database driver | Database client → Database driver | The db client uses the PostgreSQL driver. | Resolve the client construction or adapter selection. Keep mutually conditional bindings in their own contexts. |
| uses connection configuration | Database client → Connection configuration | db uses the metadata connection settings. | Follow the client construction to the applicable settings. An environment variable declaration alone does not identify the client. |
| uses connection pool | Database client / Database driver → Connection pool | The client uses the metadata pool. | Find pool creation and the consumer's access path. A connection option named pool without an applicable call is insufficient. |
| manages connection | Connection pool → Database connection | A synthetic pool manages connection 12. | Use example occurrence facts here. Pool configuration can support declared pooled access. |
| has connection target reference | Connection configuration → Target reference | The config reads its destination from DATABASE_URL. | Locate the settings field or constructor argument. Keep the reference visible if its value is unavailable. |
| has configured role reference | Connection configuration → Target reference | The role setting refers to DB_ROLE. | Require a role-bearing setting and its meaning in the driver. The environment key is not the configured role value. |
| selects database | Connection target → SQL database | A target selects the metadata database or a particular SQLite file database. | Resolve qualified database or file identity and its applicable binding. Keep a relative path unresolved when the base is unknown. |
| uses database server | Connection target → Database server | The metadata target uses the PostgreSQL server. | Establish a server endpoint or its binding. An embedded SQLite file target can have no server edge. |
| uses SQL engine | SQL database → SQL engine | metadata uses PostgreSQL, while the embedded cache uses SQLite. | Bind the engine to this database through driver, configuration, or engine-specific code. The presence of two drivers is insufficient. |
| runs SQL engine | Database server → SQL engine | The PostgreSQL service runs the PostgreSQL engine. | Resolve the service deployment or definition to an engine. A host name alone does not identify the engine. |
| connects to target | Database connection → Connection target | One synthetic connection uses the metadata target. | Use example occurrence facts here. A configured destination describes a possible connection. |
| operates under role | Database connection → Database role | A synthetic PostgreSQL session operates as app_writer in its stated scope. | Use example occurrence facts here. A configured role does not establish an effective session role. |
| grants privilege | Object privilege grant → Database privilege | A grant assigns INSERT. | Read the specific privilege of the grant. Role membership and effective privileges require separate support. |
| granted to role | Object privilege grant → Database role | The INSERT grant names app_writer as grantee. | Resolve the grant's grantee in the authorization scope. Do not join this role to a client with unresolved settings. |
| grant applies to | Object privilege grant → SQL database / Schema namespace / Relational schema object | The INSERT grant applies to public.files. | Bind the object specified by the grant. A grant scoped to files does not establish a grant on users. |
| declared access mode | Connection configuration → literal | The client uses this configuration in a pooled mode. | Use the acquisition path and its settings. Preserve distinct conditional paths when selection cannot be resolved. |
| privilege kind | Database privilege → literal | INSERT on a declared table. | Read the declared privilege and preserve its resource context. A write-shaped method name is insufficient. |

### Statements and transactions

Question references — CQ-008, CQ-010, CQ-012.

Use an effect occurrence for each applicable action, intended target, and source path or call site. A reusable statement definition can describe effects in different contexts. Put guard and declared transaction scope on the effect supported by that context. A SQL row predicate controls row eligibility. An application branch can control whether the statement runs.

Keep a declared result shape on the statement definition. Attach a result to the distinct execution that returned it. The current module uses synthetic examples for execution, concrete transaction, connection, and result facts. [PostgreSQL RETURNING](https://www.postgresql.org/docs/19/dml-returning.html)

Join trigger body and event evidence before displaying a possible trigger-mediated effect. Read and write actions stay conditional on their source paths. An action performed inside a lexical callback still needs transaction-handle evidence to join the same transaction. [PostgreSQL trigger behavior](https://www.postgresql.org/docs/19/trigger-definition.html)

| Property | Source → target | Example | Evidence rule and boundary |
|---|---|---|---|
| specifies statement effect | SQL statement definition → Statement effect | A reusable insert can insert a file row when called from the upload workflow. | Resolve the SQL or equivalent builder action and the relevant call site before adding call-specific guards or scope. |
| has action target reference | Statement effect / Schema change → Target reference | The insert effect refers to public.files. | Capture the relevant SQL or API target expression. Retain the effect and the reference when the name cannot be bound. |
| has guard condition | Statement effect → Guard condition | The update is guarded by shouldReserve, or restricted by WHERE id = ?. | Identify the controlling branch or SQL predicate and its role. An adjacent if statement is insufficient. |
| within declared transaction scope | Statement effect → Transaction scope | The insert and guarded update both use the transaction handle. | Follow the transaction handle or dialect-specific boundary. A separate connection inside the callback stays outside this scope. |
| declares result shape | SQL statement definition → Result shape | RETURNING id declares an id field. | Read the SQL projection or resolved API contract. The clause supplies a shape even when source supplies no returned value. |
| executes statement definition | Statement execution → SQL statement definition | Two synthetic executions use the same parameterized insert definition. | Use distinct example executions. Finding the definition does not establish that it ran. |
| has statement result | Statement execution → Statement result | The first execution returns result A and the second returns result B. | Use example occurrence facts here. Shared result shape does not establish shared result identity. |
| executes within transaction | Statement execution → Database transaction | The synthetic first insert runs in transaction T. | Use example occurrence facts here. A source-described scope does not establish a concrete transaction or commit. |
| result contains row | Statement result → Row | Synthetic result A contains its projected id row. | Use example occurrence facts here. A returned row can be a projection with a separate identity from a stored table row. |
| trigger watches relation | Trigger → Named relation | An AFTER INSERT trigger watches files. | Bind the trigger declaration and its table or view. A function name alone does not establish the event source. |
| trigger invokes statement | Trigger → SQL statement definition | The file trigger can run an insert into the audit table. | Resolve the trigger body or function and reach the statement definition. A registered trigger alone does not establish its write targets. |
| action kind | Statement effect / Schema change → literal | Insert for a statement effect and rename for a schema change. | Identify the specific SQL clause or equivalent API action. A function named save alone does not establish insert or update. |
| guard expression | Guard condition → literal | shouldReserve holds on the applicable branch. | Capture branch polarity or the relevant predicate. Retain the observed expression if its truth cannot be evaluated. |
| guard role | Guard condition → literal | One guard gates statement execution and another restricts the affected rows. | Derive the role from control flow or SQL predicate position. A row predicate alone does not make statement execution conditional. |
| declared result description | Result shape → literal | The result exposes the id selected by RETURNING. | Record the projection or contract and preserve known aliases. Do not substitute an example result. |
| trigger event | Trigger → literal | AFTER INSERT. | Read the trigger definition. The declaration does not establish that the trigger fired. |
| affected row count | Statement result → literal | The synthetic insert returns an affected count of 1. | Use example results here. A count is not evidence of commit. |

### Migrations and continuity

Question references — CQ-009.

Identify a schema change by the definition, change occurrence, and affected object or written target. Keep the old and new names on an explicit rename. Resolve a surviving object identity only with evidence for continuity. A replacement can involve separate drop and create occurrences, even when the resulting name is similar.

Keep source-described changes distinct from applications of the migration. Withhold resolved target and prior or resulting shape links independently when evidence for them is missing. Creation or removal can have only one applicable side. [PostgreSQL ALTER TABLE](https://www.postgresql.org/docs/19/sql-altertable.html)

| Property | Source → target | Example | Evidence rule and boundary |
|---|---|---|---|
| specifies schema change | Migration definition → Schema change | A migration specifies renaming files.user_id to owner_id. | Locate the actual change statement, migration API, or applicable declaration. A migration filename alone is insufficient. |
| declares prior shape | Schema change → Schema definition | The prior files declaration uses user_id. | Resolve the base declaration at the applicable revision and establish continuity. Withhold the shape if the base is missing. |
| declares resulting shape | Schema change → Schema definition | The resulting files declaration uses owner_id. | Resolve a resulting declaration or an explicit partial definition in the migration. A rename alone does not establish the full resulting table. |
| selects migration definition | Migration runner → Migration definition | The configured runner selects the file-ownership migration. | Resolve migration registration or discovery rules and the relevant file. Runner presence does not establish that it selects every migration. |
| applies migration definition | Migration application → Migration definition | A synthetic rollout applies the ownership migration. | Use example occurrence facts here. A definition or runner alone does not establish an occurrence. |
| applies to database | Migration application → SQL database | The synthetic rollout applies it to the example metadata database. | Use example occurrence facts here. The configured migration target does not establish an applied state. |
| prior object name | Schema change → literal | user_id is the old name in the rename. | Read the old identifier in ALTER TABLE or equivalent. Similar names across revisions alone do not establish continuity. |
| resulting object name | Schema change → literal | owner_id is the new name in the rename. | Read the new identifier and keep both names on the change. An explicit drop and add cannot be promoted to a rename. |

## Worked connections

This illustrative file metadata example combines the schema, action and migration without collapsing them into a single writes-to edge.

```text
Upload insert definition
  specifies statement effect → Insert file row
    within declared transaction scope → Upload transaction scope
    has action target reference → public.files [written reference]
      resolves to → Files [table]
        has column → owner_id [column]
        has integrity constraint → Owner foreign key
          has referencing column reference → owner_id [local slot 1]
            has resolved counterpart column → Users.id [column]
Ownership migration
  specifies schema change → Rename user_id to owner_id
    has action target reference → file ownership column [written reference]
      resolves to → owner_id [same column, when continuity resolves]
```

Opening the foreign key can reveal the paired columns and their source. Opening the migration can reveal the prior and resulting names and available shape declarations. When the binding to Users is missing, the constraint and its written names remain visible and the target edges are absent.

## Cases for verification

These cases describe the expected reading of the proposed properties. The approved questions own the acceptance cases. Full fixture and source-checking work happens at their applicable stages.

| Question | Expected reading | Boundary or counterexample |
|---|---|---|
| CQ-004 | From the Files table, reach its declared columns, SQL types, constraints and the index whose target is Files. | Reject a column or index from a same-named table in a different schema. |
| CQ-005 | Recover the index key terms in position order. Recover both the referenced table and each paired local and remote column. | Keep non-key INCLUDE columns out of the key list. Pair composite columns by position even when the names differ. |
| CQ-006 | Preserve the foreign key and written remote references when the target binding is missing. | Withhold checked links to specific remote table and column identities. |
| CQ-007 | Follow the client, driver, access mode and resolved target and role. Read grants scoped to their objects. | Keep the role expression when its binding is unavailable. A separate grant declaration cannot fill the missing role binding. |
| CQ-008 | Follow two effects into a declared transaction scope and see the applicable guard and declared result shape. | A call through a separate connection in the same callback stays outside the scope. A possible effect establishes no execution. |
| CQ-009 | Follow a migration to its rename, both names, resolved column identity and available shapes. | An unresolved rename keeps its names and reference. A drop plus a create supplies separate actions. |
| CQ-010 | Read the database and engine for each connection path. The PostgreSQL path can show a server, and the embedded SQLite path resolves a file target. | The SQLite path needs no server edge or inferred server instance. |
| CQ-012 | Two distinct executions of one statement definition reach their own results. | A definition-only case has no execution records. A shared result shape does not identify any concrete result. |
