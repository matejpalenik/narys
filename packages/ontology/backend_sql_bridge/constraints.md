# Validation rules for the backend–SQL bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 approved for CQ-001 through CQ-003. [OWL ontology](ontology.ttl) · [Approved relationship snapshot](validation-reports/run-eL14kt/approved-relationships.txt) · [SHACL shapes](shapes.ttl) · [Integrity query](queries/relationship-integrity-violations.rq) · [Validation manifest](validation.json) · [Representative examples](instances.md)

A supported `INSERT INTO files` can pass validation with its written `files` reference and no resolved table. If the implementation itself is unresolved, keep the backend's supported call prefix and written call target. A published `Write claim` requires evidence that a selected handoff reaches a SQL write effect.

## Validate the submitted graph

1. Apply the bridge and standalone SHACL Core shapes to the asserted graph with the approved subclass hierarchy. OWL reasoning runs separately. The shapes require the publisher to supply the types and fields. [W3C SHACL class and cardinality constraints](https://www.w3.org/TR/2017/REC-shacl-20170720/#ClassConstraintComponent)
2. Run the bridge integrity query and each applicable standalone integrity query. A valid graph returns zero findings. Keep a bridge correction local to the unsupported claim or table binding. [Backend validation](../backend/constraints.md) · [SQL validation](../sql_database/constraints.md)
3. Check source support before publishing the answers. Verify control flow, call binding, the actual statement and action, span contents, and the exact database allocation and schema. Graph validation checks whether the submitted facts fit together. An action label, a well-formed span, or an SQL table triple cannot establish those facts on its own. [Relationship contract](relationships.md#admit-a-claim-and-resolve-its-table)

## Field counts and types

The claim and its relationship values use IRIs with asserted admissible types. A subject using any bridge property must satisfy the claim shape. Additional properties can coexist. This step adds no bridge literals, OWL keys, disjointness, or cardinality axioms.

| Field | Cardinality per claim | Check and purpose |
|---|---|---|
| Backend handoff | Exactly one | SHACL requires a backend `Data-access handoff`. The integrity query requires a path from one mounted operation, with the handoff's binding selected on its segment at the implementation level. CQ-001–CQ-003. |
| SQL write effect | Exactly one | SHACL requires a SQL `Statement effect` with an action and exactly one typed `Target reference`. The integrity query requires a statement definition for the effect. The SQL module checks action and written-reference text. Source verification establishes that the action is a directly targeted write. CQ-001–CQ-003. |
| Write-path evidence and SQL effect evidence | One or more spans per role | SHACL requires both roles. Multiple spans can support one role. The backend shapes check each span's revision, file, and line bounds. The integrity query compares each cited span's repository and immutable revision with the handoff's evidence. Source verification checks the required facts within each role. CQ-001–CQ-003. |
| Table-binding evidence | Zero or more spans | When supplied, the spans must match the handoff's repository and revision, and the exact written reference must resolve to one SQL table. Source verification checks the selected allocation, namespace, and table identity. An unresolved binding can omit both the spans and the table resolution. CQ-001–CQ-003. |
| Claim identity | One named claim per selected handoff and effect | Handoffs carry their selected path, binding, and revision context. Use the same claim IRI in each lookup direction and when a supported table binding becomes available. The integrity query reports both IRIs if the asserted graph gives the same scoped pair two claim IDs. Separate mounts use distinct handoffs. CQ-001–CQ-003. |

If the table cannot be resolved, keep the claim, effect, written target, and valid evidence. Withhold an unchecked table link and any span asserted as evidence for that resolution. Unverified table candidates can remain in the evidence record as unresolved. A SQL resolution supplied independently of the bridge needs the claim's applicable table-binding evidence before it qualifies for the endpoint-to-table answer. Missing evidence leaves the corresponding fact unknown. A known false guard uses the backend's explicit false-branch relation.

## Reproduce the checks

From the repository root, run the [pinned tools](development.md#source-register) against the manifest. It runs the positive bridge shape probe and requires the negative probe to produce exactly seven expected SHACL results. The local positive probe contains the bridge facts and needed participant types. The following composition adds their full backend context for the native and cross-record checks.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/backend_sql_bridge/validation.json --stage 6

bridge=packages/ontology/backend_sql_bridge
backend=packages/ontology/backend
sql=packages/ontology/sql_database
bridge_probe_dir=$(mktemp -d)
riot --output=TTL "$bridge/validation-reports/composed-stage-5.ttl" \
  "$backend/fixtures/constraints-resolved.ttl" \
  "$bridge/fixtures/constraints-unresolved.ttl" > "$bridge_probe_dir/unresolved.ttl"
riot --output=TTL "$bridge_probe_dir/unresolved.ttl" \
  "$bridge/fixtures/constraints-resolved-overlay.ttl" > "$bridge_probe_dir/resolved.ttl"
riot --output=TTL "$bridge_probe_dir/unresolved.ttl" \
  "$bridge/fixtures/constraints-invalid-joins.ttl" > "$bridge_probe_dir/invalid-joins.ttl"

for probe in unresolved resolved; do
  for module in "$bridge" "$backend" "$sql"; do
    shacl validate --shapes "$module/shapes.ttl" --data "$bridge_probe_dir/$probe.ttl"
  done
  sparql --data="$bridge_probe_dir/$probe.ttl" \
    --query="$backend/queries/relationship-integrity-violations.rq" --results=JSON
  sparql --data="$bridge_probe_dir/$probe.ttl" \
    --query="$sql/queries/key-integrity-violations.rq" --results=JSON
done
shacl validate --shapes "$bridge/shapes.ttl" --data "$bridge_probe_dir/invalid-joins.ttl"
for probe in unresolved resolved invalid-joins; do
  sparql --data="$bridge_probe_dir/$probe.ttl" \
    --query="$bridge/queries/relationship-integrity-violations.rq" --results=JSON
done
```

The resolved and unresolved synthetic graphs must pass all three shape sets and return no integrity findings. The invalid-joins overlay passes the local bridge shapes and must return the nine findings below. These probes test graph conformance. Step 7 covers the pinned Flask and Fastify fixtures, exact competency answers, and projection checks.

| Focus | Expected integrity findings |
|---|---|
| `claim` | `claim-ambiguous-operation`, `claim-table-evidence-revision`, `claim-table-evidence-target`, `duplicate-write-claim` |
| `duplicate` | `claim-ambiguous-operation`, `claim-write-evidence-revision`, `duplicate-write-claim` |
| `detached` | `claim-handoff-context`, `claim-statement-definition` |
