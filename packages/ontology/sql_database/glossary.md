# Glossary for the standalone SQL module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 draft for review. Every numbered entry is a vocabulary candidate. The headings group terms for reading. The term IDs identify entries in this draft.

**Scope** — SQL databases as used by web applications. See the [approved scope and competency questions](development.md#competency-questions) and the [source register](development.md#source-register). All examples below use illustrative data.

## Worked example

An application inserts file metadata into `public.files`. The schema tells us what can be stored, the statement tells us what the application can write, and the migration tells us how the schema is meant to change.

| Question an engineer can ask | Vocabulary the answer needs |
|---|---|
| Where does the file metadata go? | A statement definition specifies an insert with `public.files` as its target. The table defines an `owner_id` column. A foreign key references `public.users.id` if both endpoints resolve. |
| What does the index cover? | The index declares `owner_id` as its first key term and `created_at` as its second. The constraint and the index have separate meanings. |
| What changed in the schema? | A migration definition specifies renaming `user_id` to `owner_id`. The explicit rename supports following the same column across the change. |
| What can happen in one transaction? | The transaction scope groups an insert and a guarded update. If the insert runs twice in a synthetic case, each execution has its own result, even when both executions use the same statement definition. |

## Relational structure

| ID | Term | Definition | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | SQL database | Collection of relational data and the objects that define and organize it. | PostgreSQL can host multiple named databases on a server. An SQLite database may be backed by a file or held in memory. S06–S07, S18. | CQ-004, CQ-010 |
| TERM-002 | Schema namespace | Named scope for the identity and lookup of database objects. | PostgreSQL's `public` is a namespace inside a database. For SQLite database naming, see the terminology notes. S18. | CQ-004, CQ-005, CQ-010 |
| TERM-003 | Schema definition | Declaration of the structure of one or more database objects. | SQL DDL or an ORM schema can define a table. Several declarations can describe the same table. S08–S10. | CQ-004, CQ-009 |
| TERM-004 | Table | Database object that organizes data into rows with a defined set of columns. | `public.files` is a table. `Files` may also be the name of an ORM model that maps to it. | CQ-004, CQ-005, CQ-008 |
| TERM-005 | View | Named relation defined by a query. | `active_files` can expose a subset of `files`, with database-specific rules for writing through the view. S10–S11. | CQ-004, CQ-008 |
| TERM-006 | Column | Named part of a table or view that describes one field in its rows. | `files.owner_id` and `users.id` are separate columns, even when a constraint links them. | CQ-004, CQ-005, CQ-006, CQ-009 |
| TERM-007 | SQL data type | Named SQL value category with engine-defined semantics. | `bigint` and `text` are PostgreSQL examples. Type compatibility across engines requires separate support. S09. | CQ-004, CQ-010 |
| TERM-008 | Row | One record in a relation. | A row in `files` can have a value for `owner_id`. A schema definition describes row shape. | CQ-004, CQ-008, CQ-012 |
| TERM-009 | Column value | Content associated with a column in a particular row. | A synthetic `files` row has `owner_id = 42`. Nullability describes the column's rule for SQL `NULL`. | CQ-004, CQ-012 |
| TERM-010 | Integrity constraint | Rule that limits which data states the database permits. | A key, a `CHECK` condition, or a non-null requirement. S19. | CQ-004, CQ-005 |
| TERM-011 | Primary key | Designated row identifier, expressed as an integrity constraint on one or more columns. | `files.id` can be a primary key. A name ending in `_id` alone supplies no key declaration. S19. | CQ-004 |
| TERM-012 | Unique constraint | Integrity constraint that requires distinct combinations of column values under the engine's rules. | A unique constraint on `users.email` establishes an integrity rule. The supporting index is a separate concept. S19. | CQ-004 |
| TERM-013 | Foreign key | Integrity constraint that requires values in referencing columns to match a qualifying key in a referenced relation, subject to the engine and constraint rules. | `files.owner_id` references `users.id`. An ORM association may exist independently of a database foreign key. S19. | CQ-004, CQ-005, CQ-006, CQ-008 |
| TERM-014 | Index | Database object that provides an access path based on one or more columns or expressions. | `files_owner_idx` supports lookup by `owner_id`. Some indexes also enforce uniqueness. S09, S20. | CQ-004, CQ-005 |
| TERM-015 | Index key term | Column or expression in the declared key sequence of an index. | In `(owner_id, created_at)`, `owner_id` comes first. PostgreSQL `INCLUDE` columns serve a different purpose. S20. | CQ-005 |

## Application access and database system

| ID | Term | Definition | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-016 | Data access layer | Application code responsible for access to stored data. | It can contain a repository or use a database client directly. The glossary covers its database-facing part. | CQ-007 |
| TERM-017 | Repository | Application abstraction that exposes data access in domain terms. | `FileRepository.save` can delegate to an ORM or run SQL through a client. Some applications call the client from the handler. | CQ-007, CQ-008 |
| TERM-018 | Object–relational mapper (ORM) | Library or facility that maps application data structures to relations and can translate data operations into database operations. | A `File` model can map to `public.files`. The mapping and the database constraint declarations answer different questions. | CQ-004, CQ-007, CQ-008 |
| TERM-019 | Database client | Application-facing facility for accessing a database. | A library can expose connect and execute operations through a client object. The same library can also provide the driver or pool. | CQ-007, CQ-010 |
| TERM-020 | Database driver | Adapter that communicates with a database engine through its protocol or local API. | A PostgreSQL driver can use the server protocol. An SQLite binding can call the embedded engine. S06–S07. | CQ-007, CQ-010 |
| TERM-021 | Connection configuration | Settings that describe how the application opens or obtains database connections. | A database URL, file path, role name, or environment variable reference. An unset role value can leave the configured role unresolved. | CQ-007, CQ-010 |
| TERM-022 | Connection target | Logical destination selected by the connection configuration. | A named PostgreSQL database reached through a server endpoint, or a SQLite file. A relative path or environment reference can leave the destination unresolved. S06–S07, S18. | CQ-007, CQ-010 |
| TERM-023 | Connection pool | Facility that manages connections for reuse. | An application can borrow a pooled connection for a transaction. A direct connection is another access mode. | CQ-007 |
| TERM-024 | Database connection | Session or handle through which the client issues statements. | A PostgreSQL session or an SQLite connection handle. Connection settings describe how to obtain one. S06–S07, S18. | CQ-007, CQ-008, CQ-010 |
| TERM-025 | SQL engine | Software that interprets and executes SQL and manages relational data. | PostgreSQL and SQLite supply engines with different deployment models. S06–S07. | CQ-010 |
| TERM-026 | Database server | Running service that receives requests from database clients. | A PostgreSQL server handles client requests. An embedded SQLite application calls the engine in its own process. S06–S07. | CQ-007, CQ-010 |
| TERM-027 | Database role | Named authorization identity to which privileges or role membership can be assigned where the engine supports them. | PostgreSQL can give `app_writer` an object privilege. A configured role may differ from the effective role of a particular session. S22. | CQ-007, CQ-010 |
| TERM-028 | Database privilege | Permission to perform a kind of operation on a database resource. | `INSERT` on `public.files` is distinct from `INSERT` on `public.users`. S22. | CQ-007 |
| TERM-029 | Object privilege grant | Assignment of a privilege on a specific database resource to a grantee. | `GRANT INSERT ON public.files TO app_writer` declares one assignment. A role-membership grant assigns membership. S22. | CQ-007 |

## Statements, transactions, and schema changes

| ID | Term | Definition | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-030 | SQL statement definition | Description of a SQL operation that can be submitted for execution. | Literal SQL with placeholders and application code that builds a query can describe a parameterized operation. One definition can be reused. S11, S24. | CQ-008, CQ-009, CQ-012 |
| TERM-031 | Statement execution | One occurrence of running a particular statement definition with its inputs and execution context. | Running the same insert twice gives two executions, even when the inputs match. A prepared statement can be reused across executions. S24. | CQ-008, CQ-012 |
| TERM-032 | Statement effect | Read, mutation, schema change, or other database action a statement can cause on a target. | An insert can add rows to `files`. A guarded update can affect zero rows. A trigger or referential action can cause additional effects. S11, S19, S25. | CQ-008, CQ-009 |
| TERM-033 | Statement result | Output associated with one execution. | A result can include returned rows or an affected-row count, depending on the statement and interface. | CQ-008, CQ-012 |
| TERM-034 | Result shape | Description of the fields or form a statement can return. | An insert with `RETURNING id` describes a result with an `id` field. A concrete result can contain an ID such as `101`. | CQ-008, CQ-012 |
| TERM-035 | Guard condition | Condition that governs whether an operation runs or which data it acts on. | An application `if` can skip a statement. A SQL `WHERE` clause can restrict the affected rows when the statement runs. | CQ-008 |
| TERM-036 | Database transaction | Unit of database work with a commit or rollback boundary. | Two writes can commit together or roll back together. A statement on a different connection is outside that example transaction. S21. | CQ-008 |
| TERM-037 | Transaction scope | Source-described context in which operations can participate in the same database transaction. | A client can give a callback a transaction handle. A call through a separate connection within that callback still falls outside the transaction. S21. | CQ-008 |
| TERM-038 | Trigger | Rule that invokes database-side behavior in response to specified events and conditions. | An `AFTER INSERT` trigger on `files` can write to an audit table. S25. | CQ-008 |
| TERM-039 | Migration definition | Instructions for a particular change to database structure or data. | A migration can contain `ALTER TABLE ... RENAME COLUMN` and a data backfill. A schema definition can describe the resulting shape. S03, S23. | CQ-009 |
| TERM-040 | Migration runner | Tool or application component that applies migration definitions to a target database. | An application can invoke the runner during startup or a separate deployment job. S03. | CQ-009 |
| TERM-041 | Migration application | One occurrence of applying a migration definition to a database. | Applying the same definition in two environments gives two applications. The definition can exist before either application. | CQ-009 |
| TERM-042 | Schema change | Effect that creates, modifies, renames, or removes a schema object. | Renaming `files.user_id` to `owner_id` preserves the column in this example. Dropping a column and adding another with a similar name expresses separate operations. S03, S23. | CQ-009 |

## Attributes, qualifiers, and relationship words

The entries below record the vocabulary needed to describe the examples. They leave formal representation open.

| ID | Term or wording | Meaning and example | CQ |
|---|---|---|---|
| TERM-043 | Name, qualified name | The written identifier and its naming context. Preserve `public.files` and `audit.files` as different references. SQLite's `main.files` uses a database qualifier. S18. | CQ-004, CQ-005, CQ-006, CQ-009, CQ-010 |
| TERM-044 | Declared column type, nullability, default | The type written in the declaration, whether SQL `NULL` is permitted, and the value or expression used when a default applies. Each answers a different schema question. S08–S09, S19. | CQ-004 |
| TERM-045 | Position, column pair | Ordinal position among index key terms and correspondence between local and referenced foreign key columns. A composite foreign key can pair `(team_id, owner_id)` with `(team_id, id)`. S19–S20. | CQ-005 |
| TERM-046 | Target reference, target resolution | The written target and whether the available information identifies the intended object. When the target is unresolved, keep the written reference and leave the resolved link absent. An unresolved configured role follows the same distinction. | CQ-005, CQ-006, CQ-007, CQ-008, CQ-009 |
| TERM-047 | Defines, contains | A declaration describes an object or its shape. A database, namespace, or table organizes the applicable objects within it. For example, DDL defines `public.files` and the table has an `owner_id` column. | CQ-004, CQ-009, CQ-010 |
| TERM-048 | References, indexes | A foreign key links its referencing columns with the intended referenced columns when resolved. An index provides an access path over its targets. | CQ-005, CQ-006 |
| TERM-049 | Uses, maps to, configured by, connects to, manages | Trace from data-access code via an optional ORM, client, driver, and connection settings to the database. A pool manages connections. Mapping a model to a table and connecting to a database are different steps. | CQ-007, CQ-010 |
| TERM-050 | Configured role, grants privilege on | Source configuration names an intended authorization identity. An object grant names a grantee, privilege, and resource. Effective access may also depend on role memberships and other rules. S22. | CQ-007 |
| TERM-051 | Reads, inserts, updates, deletes | Words for data actions. Keep action, target, and guard distinguishable. `Writes` can summarize an insert, update, or delete when the engineer needs a higher-level description. S11. | CQ-008 |
| TERM-052 | Runs within, executes, produces, returns | Use a transaction scope to describe possible execution membership. A concrete execution runs the definition and can produce its own result. A definition can describe the form of the return. | CQ-008, CQ-012 |
| TERM-053 | Applies, creates, alters, renames, drops | Use `applies` for the runner's work and specific change verbs for what the migration specifies. Capture the earlier and later names and the continuity supported by an explicit rename. S03, S23. | CQ-009 |

## Aliases and ambiguous terms

| Wording | Preferred term or distinction |
|---|---|
| Database schema | Use **schema namespace** for a named scope and **schema definition** for structural declarations. PostgreSQL's `public` is a namespace. SQLite's `main`, `temp`, and attached names qualify databases on a connection. S18. |
| Database instance | Ask whether the source means a **database server**, a particular **database**, or an application **database client** object. Keep the source word in evidence and use the term that matches the referent. S06–S07, S18. |
| Client, driver, adapter | Prefer **client** for the application-facing facility and **driver** for the engine-facing adapter. A package can serve both roles. |
| Model, table | An ORM model maps application data to a table or other supported database object. A database **table** is the relational object. |
| Query, statement, execution | Use **SQL statement definition** for the reusable operation description and **statement execution** for an occurrence. In this glossary, **read** identifies the action when “query” means a retrieval. SQLite's prepared statement represents a reusable SQL program. S24. |
| Record, row | Prefer **row** for one relational record. An application object or a row-definition declaration has its own meaning. |
| Key, index | Use **primary key**, **unique constraint**, **foreign key**, or **index key term** for the specific meaning. An **index** can support key enforcement. S19–S20. |
| Migration | Use **migration definition** for the instructions and **migration application** for an occurrence of running them against a database. |
| Missing, unresolved, SQL `NULL` | **Unresolved** describes an incomplete identification based on available information. SQL `NULL` belongs to the data model. For example, an unknown target database and a known row whose `owner_id` is `NULL` say different things. |

## Deferred or excluded vocabulary

| Topic | Disposition |
|---|---|
| Internal engine structures | Storage pages, index implementation internals, and query optimizer internals are outside the approved engineer-facing scope. |
| Full dialect catalogs | PostgreSQL and SQLite are the contrast cases. Catalogs of engine-specific index methods, SQL types, role inheritance, procedural SQL, and replication are deferred until a question needs them. |
| Prepared statement handle | Recognized in the terminology notes. The approved execution question needs a reusable definition and distinct executions. Dedicated handle identity, binding and lifetime can be considered if a later question needs them. |
| Live data and observations | Row and value concepts, transaction semantics, and execution and result concepts are in scope. Collection of live rows, applied migration state, and observed executions remains outside this step. |
| Other modules | API endpoints, non-relational stores, and evidence acquisition are outside this module's glossary unless needed to name a boundary. |
