# Glossary for the backend–SQL bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 draft. The numbered entries are candidates for the bridge vocabulary. Term IDs are local to this record. Formal classes, properties, and identity rules follow in later steps.

**Scope** — Directly targeted SQL writes reachable from a selected HTTP request path at one pinned repository revision. See the [approved questions](development.md#competency-questions) and [source register](development.md#source-register). The examples describe planned joint fixtures.

## Worked example

In the planned Flask fixture, `POST /api/files` and `POST /v2/files` use the same route declaration. With `filename` supplied, each mounted path reaches `insert_file` and the insert into `files`. Each path retains its own mounted operation, selected handoff, and write claim. The two claims can lead to one scoped SQLite table. Looking up incoming writes from that table returns those same claim identities with the columns and declared primary key. S01–S05.

| Source case | What the vocabulary lets Narys say |
|---|---|
| Known write and resolved table | The selected path reaches the insert. The applicable connection and schema evidence resolve the written `files` reference to the scoped table. |
| Known write and unresolved table | Keep the write claim, guard, SQL effect, written `files` target, and available evidence. The resolved table link stays absent. |
| Earlier missing implementation | Keep the written call and the supported portion of the path. The source leaves its connection to the SQL effect unsupported. |
| Fastify logging delegate | The implementation behind `this.repository.save` is known in the logging application. The selected delegate logs the request. The scope supplies a resolved call without a write claim. |
| Same name, another connection or revision | Another `files` table has its own identity in its checked context. Its name supplies no table binding for this write. |

## Bridge terms and qualifiers

| ID | Term | Working meaning | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | Write claim | Source-supported assertion that a particular backend data-access handoff can reach a particular directly targeted SQL write effect under the conditions recorded for a selected path. | The accepted `/api/files` path reaches the insert in the Flask example. The claim can remain when the table is unresolved. A successful response or a write-shaped method name alone supplies insufficient evidence. S01–S04, S08. | CQ-001, CQ-002, CQ-003 |
| TERM-002 | Claim scope | Pinned repository revision and the applicable registration, path, and implementation-binding context in which the source supports the claim. | The Flask mount scopes and Fastify application configurations distinguish paths that reuse the same handler or call text. Table resolution supplies separate information about the write's target. S02, S04–S06. | CQ-001, CQ-002, CQ-003 |
| TERM-003 | Claim identity | Identity of the supported handoff-to-effect connection in its claim scope. | Forward and reverse lookup refer to the same claim. The two Flask mounts keep distinct claims when their selected handoff scopes differ. Withholding only the table binding in the same scope preserves the supported claim identity. S01, S04, S08. | CQ-001, CQ-002, CQ-003 |
| TERM-004 | Evidence role | The part of a finding that a pinned source span or source reference establishes. | A registration span supports the entry path, a call and binding support the selected implementation, and a declaration can support the table identity. A shared file location can support different facts in context. S04, S06, S09. | CQ-001, CQ-002, CQ-003 |
| TERM-005 | Write evidence | Pinned evidence that ties the selected backend handoff and implementation to the specific SQL write effect. | Follow `insert_file` to the insert and retain the accepted guard. The mount, call site, binding, and statement can need spans from different files. S02–S06. | CQ-001, CQ-003 |
| TERM-006 | Table-binding evidence | Pinned evidence that resolves the written SQL reference to the table in the applicable connection, database, and schema context. | Follow the selected SQLite connection and the applicable `files` declaration. A name match supplies a candidate table to inspect. S03–S04, S07. | CQ-001, CQ-002, CQ-003 |
| TERM-007 | Unresolved table binding | A scoped finding where the source supports the write and its written target, and the available evidence leaves the table identity unconfirmed. | Withhold the applicable connection or schema binding and keep `INSERT INTO files` and its write claim. Missing implementation evidence is an earlier gap. S01, S03–S04, S06. | CQ-003 |

## Reused vocabulary

These names refer to the existing meanings in the approved modules. See the [backend model](../backend/taxonomy.md) and [SQL model](../sql_database/taxonomy.md). S02–S03.

| Module | Terms used at the bridge boundary | Use in the answer | CQ |
|---|---|---|---|
| Backend | HTTP operation, Behavior path, Guard condition | Identify the mounted entry point and the selected path. Preserve the branch polarity established by source. | CQ-001, CQ-002, CQ-003 |
| Backend | Call site, Written call target reference, Data-access handoff, Target binding | Retain the call as written and the supported implementation binding. The selected handoff is the backend participant in the write claim. | CQ-001, CQ-002, CQ-003 |
| Backend | Source revision, Source span | Reuse the pinned source identity and spans for the backend facts that support the claim. | CQ-001, CQ-002, CQ-003 |
| SQL | SQL statement definition, Statement effect, Target reference | Identify the statement and the specific write effect it describes. Preserve the SQL target as written when table resolution is missing. | CQ-001, CQ-002, CQ-003 |
| SQL | Connection target, SQL database, Schema namespace, Table | Use the applicable connection and object scope to identify the SQL-owned table. Keep the written target and the supported resolved table distinct. | CQ-001, CQ-002, CQ-003 |
| SQL | Column, Primary key, Guard condition | Read the documented schema from the SQL side. Retain SQL conditions, such as a row filter, in their own context. | CQ-001, CQ-002 |

## Relationship and answer wording

The entries below describe how to read an answer. They leave its formal representation open.

| ID | Term or wording | Meaning and example | CQ |
|---|---|---|---|
| TERM-008 | Reaches SQL effect | The scoped connection described by the write claim. Source supports following a selected handoff through its binding to the relevant SQL effect under the applicable conditions. | CQ-001, CQ-002, CQ-003 |
| TERM-009 | Can write to | Forward answer from an HTTP operation to the table resolved through a supported write claim and SQL target binding. Reverse lookup starts at the table and returns the same contributing claims. Expanding or collapsing either side preserves those claims and their source. | CQ-001, CQ-002 |

Use the SQL-owned wording `resolves to` for a supported link from the written SQL target reference to the scoped table. The bridge follows that resolution when it is available. S03–S04.

## Aliases and ambiguous wording

| Wording | Preferred term or distinction |
|---|---|
| Write, write operation | Use **statement effect** for the SQL-side action and **write claim** for the source-supported connection to the selected backend handoff. Runtime executions and database commits are deferred. |
| Target, binding | Use **Target binding** for resolving the backend callable, **Target reference** for the SQL-side written expression, and **table binding** for the supported resolution to a scoped SQL table. |
| Guard | Keep the **backend Guard condition** and selected branch separate from the **SQL Guard condition**. A backend input check controls reachability. A SQL row filter can limit the rows affected by a statement. |
| Files table | Use the SQL-owned table identity under its database and schema scope. Keep `files` as the written reference when that identity is unresolved. |
| No write found | Distinguish a known logging path, a call with an unresolved implementation, and a known write with an unresolved table. A missing resolved edge alone leaves the reason open. |

## Deferred vocabulary

Trigger and cascade effects, read paths, runtime execution and commit, cross-revision identity, automatic extraction, and production canvas behavior remain deferred under DEC-003. The initial examples exercise an insert. S01, S04.
