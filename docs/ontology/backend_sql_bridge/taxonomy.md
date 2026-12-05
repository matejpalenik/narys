# Class model for the backend–SQL bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 4 approved. The [OWL ontology](ontology.ttl) owns the class definition. See the [approved class snapshot](validation-reports/run-4RMnx9/approved-ontology.txt), [approved glossary snapshot](validation-reports/run-NcjSJz/approved-glossary.txt), and [Step 4 decisions](development.md#step-4--define-classes-and-hierarchy).

## Asserted taxonomy

| Class and IRI | Definition in OWL | Glossary and questions |
|---|---|---|
| Write claim<br>`urn:uuid:82261fbb-4580-423b-a4d2-f9111b0f271a` | Source-supported assertion that a particular backend data-access handoff can reach a particular directly targeted SQL write effect in the context of a selected path at a pinned repository revision. | TERM-001–TERM-003 and TERM-008. CQ-001–CQ-003. |

`Write claim` has the implicit OWL superclass `owl:Thing`. The backend handoff and SQL effect are participants with their own classes in the [backend](../backend/taxonomy.md) and [SQL](../sql_database/taxonomy.md) modules. The bridge class adds no inheritance links to either module.

## Identity and membership

A claim refers to one supported handoff-to-effect connection in its revision and path context. For the planned Flask case, the `/api` and `/v2` mounts give the route different handoffs and therefore distinct claims. Forward and reverse lookup refer to the same claim in each scope. Refreshing its supporting spans or resolving its table keeps the claim identity when the supported connection and its scope are the same. Formal identity rules follow in Step 6.

| Planned case | Class boundary |
|---|---|
| Flask, `POST /api/files` with `filename` supplied | The selected path reaches the insert. It qualifies for a write claim. The SQL module can also link the written target to the scoped `files` table when the binding is supported. |
| The same path with only the table binding withheld | The same `Write claim` remains. The SQL `Target reference` retains the written `files` name. A resolved table link requires separate support. |
| The implementation binding is withheld earlier | Preserve the backend's supported call and its written target. A `Write claim` requires support for the connection to the SQL effect. |
| Fastify binds `this.repository.save` to the logger | The logging call has a resolved target. It gives no support for a `Write claim`. |
| A `files` table exists under a different connection or revision | That table supplies no resolution for this claim. Retain the supported connection to the original write effect. |

## Vocabulary outside the class hierarchy

| Glossary terms | Modeling decision |
|---|---|
| TERM-002, TERM-003 | Claim scope and identity describe how to distinguish claim individuals. The selected path, binding, and revision already have owners. |
| TERM-004–TERM-006 | Evidence role, write evidence, and table-binding evidence distinguish what a source span or reference supports. The same source can support multiple facts. Define those roles through relationships in Step 5. |
| TERM-007 | An unresolved table binding is a resolution state of the written target. One claim can be shown before and after the table is resolved. |
| TERM-008, TERM-009 | Reaching the SQL effect is the connection represented by the claim. “Can write to” is a derived endpoint-to-table answer that uses the claim and SQL resolution. |
