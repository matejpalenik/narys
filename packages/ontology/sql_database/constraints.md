# Validation rules for the standalone SQL module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 approved. [Domain ontology](ontology.ttl) · [Approved relationship contract](validation-reports/run-alNbKt/approved-relationships.txt) · [SHACL shapes](shapes.ttl) · [Validation manifest](validation.json) · [Step 7 examples](instances.md).

Validate a scoped, asserted SQL graph and the ontology's asserted subclass edges. A missing target, guard, connection, or result can be a valid partial finding. A link that claims a resolved identity needs a typed endpoint and the recorded relationships that support its role.

## What the checks establish

| Layer | Responsibility |
|---|---|
| OWL 2 DL | Defines the class hierarchy and the type implications of the approved relationships. The module retains the Step 5 axioms. |
| SHACL Core | Checks asserted types, literal values, occurrence cardinality, and the structure of complete and incomplete findings. It sees explicit types and the asserted subclass hierarchy. [W3C SHACL](https://www.w3.org/TR/2017/REC-shacl-20170720/#ClassConstraintComponent) |
| SPARQL integrity checks | Detect duplicate positions under the same index or foreign key and verify that each resolved foreign key counterpart belongs to the resolved target table. [Integrity query](queries/key-integrity-violations.rq) |
| Source verification | Establishes that the pinned source supports the declaration, target binding, complete pairing, guard, scope, or rename. Graph checks exercise the representation of those facts. [Relationship contract](relationships.md) |

Object relationships use IRIs for both ends. Each end has an explicit admissible type, including subclasses such as Table where Named relation is accepted. A declared name can annotate an IRI without assigning it a type. Apply these checks to the asserted graph before inference supplies any missing type. The shape graph stays open to properties from other modules.

## Literal datatypes

Counts are per node in the submitted graph. An absent value means the graph supplies no value for that field. Text values must contain a non-whitespace character. The datatype and count checks are graph validation rules.

| Property | Datatype | Count and value |
|---|---|---|
| Declared name | `xsd:string` | Zero or more. Context determines which declaration supports a name. |
| Declared nullability | `xsd:boolean` | Zero or one. `false` means the column disallows SQL `NULL` in the declared context. |
| Column default expression | `xsd:string` | Zero or one. Preserve the supported expression. |
| Ordinal position | `xsd:integer` | One-based. Exactly one for an index key term or foreign key slot. Zero or one on other target references. |
| Written target expression | `xsd:string` | Exactly one per target reference. Preserve the written selector. |
| Index key expression | `xsd:string` | Zero or one per term. An expression and a direct column binding use different representations. |
| Declared referential action | `xsd:string` | Zero or more. Keep the event with the action, such as `ON DELETE CASCADE`. |
| Declared access mode | `xsd:string` | Zero or more supported modes. This revision accepts `direct` and `pooled`. Distinct conditional paths retain their source context. |
| Privilege kind | `xsd:string` | Zero or one per privilege. Preserve its declared operation category. |
| Action kind | `xsd:string` | Zero or one normalized token. Start with a lowercase ASCII letter and use lowercase letters, digits, or hyphens, such as `rename` or `insert`. |
| Guard expression | `xsd:string` | Zero or one per guard. Preserve the branch condition or predicate. |
| Guard role | `xsd:string` | Zero or one. This revision accepts `execution` and `row-filter`. |
| Declared result description | `xsd:string` | Zero or more supported descriptions of declared output. |
| Trigger event | `xsd:string` | Zero or more supported event and timing descriptions. |
| Affected row count | `xsd:integer` | Zero or one per result. At least zero, in rows. An absent count is distinct from a reported zero. |
| Prior object name | `xsd:string` | Zero or one. Required once a change is classified as a rename. |
| Resulting object name | `xsd:string` | Zero or one. Required once a change is classified as a rename. |

## Identity and cardinality

Stable instance IRIs identify scoped objects and occurrences. Same-named resources can have distinct identities. An explicit rename can preserve an identity and record both names on the change. Slots are identified within the constraint or index and its declared position. A sparse declared sequence can remain partial. The graph supplies no inferred positions.

| Area | Rule | Reason and coverage |
|---|---|---|
| Schema | A column has at most one declared SQL type per scoped node. An index has at most one indexed relation. Relations can contain many columns, and tables can carry many constraints. | A known structural declaration can be inspected with partial coverage. CQ-004, CQ-005. |
| Index key term | One index owner and one positive integer position. At most one direct column or one key expression. A term can be present without either binding. Positions are unique within each index. | Preserve explicit positions and distinguish expression, direct and incomplete terms. CQ-005. |
| Target reference | One written expression and zero or one resolution. The reference's role narrows the allowed target. A configured role resolves to a Database role, a connection destination to a Connection target, and a foreign key relation reference to a Table. | Retain unresolved references. Wrong endpoint types and multiple candidates asserted as resolved are invalid. CQ-005 through CQ-010. |
| Foreign key | Each written local slot has one owning constraint and one position. It can name one written counterpart. A resolved foreign key has one remote table and a resolved local and remote column on every recorded slot. Every remote column belongs to the resolved table. The unresolved form keeps written references and withholds remote resolution. | Prevent partial resolution from becoming a supported relationship. An implicit referenced key can resolve without a written remote column list when source verification establishes the pairing. CQ-005, CQ-006. |
| Connection and privilege | Each connection destination selects at most one database and uses at most one server. Access can be direct or pooled. Each grant occurrence has at most one privilege, grantee, and resource. Separate support establishes each participant. | SQLite can omit a server. A known grant cannot fill an unresolved configured role. CQ-007, CQ-010. |
| Statement effect | Each effect occurrence has at most one intended target reference. Many effects can come from one statement definition. Guards and declared scope stay on the applicable effect and can be missing. | Call-site effects and actual statement executions have distinct identities. CQ-008. |
| Statement execution and result | One definition per execution. An execution can have zero or more results. Every result has one owning execution. A concrete execution has at most one recorded database transaction. Declared scopes can remain incomplete. | Several executions can share one definition while each result retains its own owner. CQ-008, CQ-012. |
| Migration | A migration definition can specify multiple changes. A recorded rename needs both names and can keep its target unresolved. A concrete migration application has one definition and one database. | Separate planned changes and resulting shapes from a particular application occurrence. CQ-009. |

Typed links outside these requirements remain optional unless a contextual shape requires them. The shapes do not introduce OWL keys, equality, disjoint classes, functionality, or global counts. In particular, two targets for one reference are rejected as submitted data without merging the targets.

## Reproduce the checks

From the repository root, use the pinned Jena, ROBOT, HermiT, Node, and Java versions recorded in the [development record](development.md).

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/sql_database/validation.json --stage 6
```

The manifest checks one resolved graph and one legal partial graph. It expects the invalid graph to fail and checks each intended focus node and constraint in the SHACL report. Run the separate integrity query after SHACL.

```bash
sql_module=packages/ontology/software-source-analysis
for probe in resolved partial invalid-joins; do
  sparql --data="$sql_module/fixtures/constraints-$probe.ttl" \
    --query="$sql_module/queries/key-integrity-violations.rq" --results=JSON
done
```

The resolved and partial probes return no integrity violations. The cross-node probe returns duplicate-index position, duplicate-foreign-key position, and a counterpart outside the resolved target table. These synthetic probes validate data rules. The full competency fixtures and source-backed extraction checks are separate work.
