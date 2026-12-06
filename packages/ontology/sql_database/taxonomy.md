# Class hierarchy for the standalone SQL module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 4 class model approved. The [working OWL module](ontology.ttl) carries these class declarations. The [approved glossary](glossary.md) supplies the term references. The [development record](development.md#step-4--define-classes-and-the-class-hierarchy) explains the decisions.

**Accepted class snapshot** — [OWL revision](validation-reports/run-rTTUdS/approved-ontology.txt) `0.1.0-draft.1`, SHA-256 `3f1bccba237f291c169397fc0206d5ea73301ee5f207661d7b03ed5dfb4fdf2e`.

## Asserted hierarchy

Indentation shows the parent class. Every child is a kind of its parent. Classes outside this branch have no asserted parent. Section headings are for reading.

```text
Relational schema object
├── Named relation
│   ├── Table
│   └── View
├── Column
├── Integrity constraint
│   ├── Primary key
│   ├── Unique constraint
│   └── Foreign key
├── Index
└── Trigger
```

For example, every table exposes rows and columns as a named relation. A column belongs to a relation. On the canvas, a table can open into its columns, keys, and indexes even though those belong to different classes.

## Class boundaries

The identity notes describe how engineers distinguish particular objects or occurrences. They impose no OWL keys or instance constraints. The examples are illustrative. The glossary maps each referenced term to the competency questions.

### Relational structure

| Class | Glossary basis | Identity in context | Example | Boundary example |
|---|---|---|---|---|
| SQL database | TERM-001 | Logical database in its deployment or configuration context. | The configured PostgreSQL database or an opened SQLite database. | The engine and its server can each have their own identities. |
| Schema namespace | TERM-002 | Database and namespace name or a known engine-specific identifier. | The PostgreSQL namespace `public`. | SQLite's `main` qualifies the database attached to a connection. |
| Relational schema object | TERM-002–006, TERM-010, TERM-014, TERM-038 | Database context and the identity of the particular design element. | `files`, an index on it, or one of its columns. | An individual row is data. |
| Named relation | TERM-004–006, TERM-008 | Database context and the identity of the table or view. | `public.files` and `public.active_files`. | An anonymous SELECT result has no identity as a schema object. |
| Table | TERM-004 | Database, applicable namespace, and table identity. A supported rename can preserve it. | The `public.files` table. | `File` in application code may describe or map to the table. |
| View | TERM-005 | Database, applicable namespace, and view identity. | A named `active_files` view defined with SELECT. | An ad hoc SELECT produces a result without declaring a view. |
| Column | TERM-006 | Owning relation and field identity. A supported rename can preserve the field. | `files.owner_id`. | `users.id` is a distinct column even when a foreign key connects them. |
| SQL data type | TERM-007 | Engine and type identity. Keep the declared parameters of a particular use distinguishable. | PostgreSQL `bigint`. | A host-language number type has a separate meaning. |
| Row | TERM-008 | Owning relation and stable row identity when available, or result occurrence and row position for synthetic returned data. | The `files` record with ID 101. | Rows cannot generally be identified by a shared column value such as `owner_id = 42`. |
| Integrity constraint | TERM-010 | Scope of the constrained resource and constraint identity, including unnamed declarations where identifiable. | A `CHECK (size >= 0)` constraint. | An application validation check can enforce the same rule before the write. |
| Primary key | TERM-011 | Identity of the designated primary key on a particular table. | A `PRIMARY KEY (id)` declaration. | A unique email field does not designate the primary key. |
| Unique constraint | TERM-012 | Identity of the declared uniqueness rule within its scope. | `UNIQUE (team_id, email)`. | A unique index alone does not declare a UNIQUE constraint. |
| Foreign key | TERM-013 | Identity of the referencing relation and its particular constraint. Target resolution is independent. | `files.owner_id` REFERENCES `users.id`. | An ORM association can exist without this integrity constraint. |
| Index | TERM-014 | Database context and identifiable index definition. | `files_owner_idx`. | An index name alone does not say which columns it indexes or which constraint it supports. |
| Index key term | TERM-015 | Index identity and position in the declared index key sequence. | `created_at` as the second key in `(owner_id, created_at)`. | A PostgreSQL INCLUDE column serves a separate purpose. |
| Trigger | TERM-038 | Identity of the trigger in the scope of the resource and engine. | An AFTER INSERT trigger on `files`. | A standalone function is only a possible action of the trigger. |

### Application access and database system

| Class | Glossary basis | Identity in context | Example | Boundary example |
|---|---|---|---|---|
| Data access layer | TERM-016 | Codebase and organized data access boundary. | A data access layer that exposes operations for multiple stores. | A database engine performs the underlying database work. |
| Repository | TERM-017 | Application and particular repository abstraction or binding. | `FileRepository`. | A low-level SQL client can run SQL directly without exposing domain operations. |
| Object–relational mapper (ORM) | TERM-018 | Identifiable mapping facility in the application or integration context. | An ORM that maps the `File` model and builds the insert. | A raw SQL executor need not provide object–relational mapping. |
| Database client | TERM-019 | Identifiable application-facing database access facility in its use context. | The application database client exposed as `db`. | An unused driver dependency need not be the client in this path. |
| Database driver | TERM-020 | Identifiable adapter or binding in the database access path. | The adapter that sends requests using the PostgreSQL protocol. | A domain repository need not communicate with the engine directly. |
| Connection configuration | TERM-021 | Configuration declaration or assembled settings in the applicable environment context. | Configuration with a database name and a `DB_ROLE` reference. | A live connection is the result of obtaining a usable handle. |
| Connection target | TERM-022 | Logical destination within its deployment context, identified when the binding is known. | A named database at a PostgreSQL endpoint, or the SQLite file the application opens. | An unevaluated `DATABASE_URL` expression supplies a reference. |
| Connection pool | TERM-023 | Particular pool facility within the application's access configuration. | A session pool serving requests to one configured database. | A single direct connection can exist without a pool. |
| Database connection | TERM-024 | Session or handle instance in its client or engine context. | One borrowed PostgreSQL session or an SQLite connection handle. | A setting such as a hostname identifies part of the intended destination. |
| SQL engine | TERM-025 | Engine implementation, or version when needed to distinguish behavior. | PostgreSQL or SQLite. | Two servers can run the same engine. |
| Database server | TERM-026 | Particular running service in its deployment context. | The PostgreSQL service serving the example database. | An embedded SQLite application can call the engine in its own process. |
| Database role | TERM-027 | Engine-defined authorization scope and role identity. | `app_writer` in the example PostgreSQL role scope. | A web application's user role can mean something else. |
| Database privilege | TERM-028 | Permission kind and database resource scope. | Permission to insert into `public.files`. | The grant identifies the grantee to which that permission is assigned. |
| Object privilege grant | TERM-029 | Particular assignment of object privilege, recipient, and resource within its authorization context. | The declared INSERT grant on `files` to `app_writer`. | A grant of membership in another role expresses a different assignment. |
| Target reference | TERM-046 | Reference occurrence and its naming or configuration context. | `REFERENCES users(id)` even before `users.id` resolves. | The resolved column is the target, with a distinct identity. |

### Declarations, execution, and change

| Class | Glossary basis | Identity in context | Example | Boundary example |
|---|---|---|---|---|
| Schema definition | TERM-003 | Particular source declaration or declaration set in its revision context. | The DDL that declares `public.files` and its columns. | The table described by the DDL has a database-side identity. |
| SQL statement definition | TERM-030 | Statement declaration or query-building operation in its source context. | A parameterized insert defined once. | Two uses at different times can execute that same definition. |
| Statement execution | TERM-031 | Each execution occurrence in its execution context. | The second execution of the parameterized insert. | Equal inputs do not identify executions as the same occurrence. |
| Statement effect | TERM-032 | Particular possible action described by a statement, with the intended target and context when known. | The possible row insert into `public.files`. | A statement accepting INSERT syntax does not by itself establish a committed write. |
| Statement result | TERM-033 | Execution occurrence and returned outcome within its result interface. | The result containing ID 101 from the first insert. | The declaration of an `id` return field supplies a result shape. |
| Result shape | TERM-034 | Result schema in the relevant statement definition or interface context. | An `id` field declared by RETURNING. | A particular returned `id` value is part of a statement result. |
| Guard condition | TERM-035 | Condition occurrence in its source context and governed operation. | An application `if` before the insert, or a SQL `WHERE` condition. | The transaction boundary by itself expresses a unit of work. |
| Database transaction | TERM-036 | One transaction occurrence in its database context. | The transaction that commits two writes together. | The callback declaration can describe many transactions. |
| Transaction scope | TERM-037 | Source-described transaction context at the relevant code location. | A callback using its transaction handle for both writes. | A statement through a separate connection can appear inside the same callback. |
| Migration definition | TERM-039 | Particular migration in the project's migration sequence and source context. | A migration that renames `files.user_id`. | An ORM declaration can describe the resulting schema after the rename. |
| Migration runner | TERM-040 | Particular tool or application component responsible for applying migrations. | The migration runner called at server startup. | The migration file provides instructions for the runner. |
| Migration application | TERM-041 | Particular application occurrence for a migration and a database. | One rollout of the rename to the example database. | The same migration can be applied to a separate database. |
| Schema change | TERM-042 | Identifiable schema change within the defining statement or migration and target context. | The explicit rename of `user_id` to `owner_id`. | A data-only backfill can change rows without changing schema. |

## Modeling choices for review

- **Containment and interaction.** Database and schema namespace, table and column, client and driver, and migration and schema object stay independently identifiable. Their links belong to the property step. The same library can implement client and driver responsibilities.
- **Variants.** PostgreSQL and SQLite illustrate different topology through SQL engine, database, database server, and connection target. The SQLite example can stand on its own with an embedded engine and file target.
- **Unresolved references.** A foreign key can retain the written name of its intended target through Target reference. Naming a target and resolving that target have different meanings. The same distinction applies to a role supplied by external settings.
- **Values and qualifiers.** Column value, position, column pairing, role configuration, target resolution, and action verbs remain vocabulary for property design. A dedicated class for any of these needs a specific identity or query justification.
- **Class additions.** Relational schema object and Named relation group shared meanings from the glossary. Target reference is the independently identifiable part of TERM-046. A resolution state can qualify the reference when property design specifies how.

## Inferred hierarchy

OWL can infer that Table and View are Relational schema objects through Named relation. It can infer the same for Primary key, Unique constraint, and Foreign key through Integrity constraint. The diagram shows direct declarations.
