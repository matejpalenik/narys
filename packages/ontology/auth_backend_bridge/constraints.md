# Validation rules for the auth–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 proposal for CQ-030 through CQ-032. [Approved relationships](validation-reports/run-dMKPaw/approved-relationships.txt) · [SHACL shapes](shapes.ttl) · [Integrity query](queries/relationship-integrity-violations.rq) · [Validation manifest](validation.json)

## Assessment fields

Validate asserted records with the composed class hierarchy. A subject using any bridge property must have an asserted assessment type. SHACL class checks accept asserted subclasses in that hierarchy. Every assessment and object value uses an IRI. The bridge adds no OWL cardinalities, keys or disjointness. Its OWL domains, ranges and evidence subproperties retain their Step 5 meanings.

| Field | Cardinality per assessment | Rule and purpose |
|---|---|---|
| Assessed operation, selected backend path, assessed call site | Exactly one of each | Use the backend's typed participants. Keep the operation, selected trace and written occurrence when the target remains unresolved. CQ-030–CQ-032. |
| Assessed auth use and handoff resolution | Exactly one of each | Use `xsd:string`. Use `session-lookup` or `permission-check` for the use. Use `resolved` or `unresolved` for evidence status. Auth decisions and session binding status have their existing meanings. CQ-030–CQ-032. |
| Request identity binding, authorization gate and gap | Conditional | Supply the target compatible with the use and resolution. A gap uses one nonblank `xsd:string` on an unresolved record. See the table below. CQ-030–CQ-032. |
| HTTP registration evidence and auth path evidence | One or more spans per role | Retain the checked route and path context on both resolved and unresolved assessments. CQ-030–CQ-032. |
| Auth input evidence and forwarded context descriptions | Zero or more | Each description uses a nonblank `xsd:string`. Any description requires at least one input span. Check each description against its supporting source before publishing. CQ-030–CQ-032. |
| Auth target evidence | One or more spans when resolved. Zero or more when unresolved. | A partial record can retain evidence for a binding step. An asserted target requires evidence for the concrete binding. CQ-030–CQ-032. |
| Coordinates on cited spans | Exactly one revision, file, start line and end line | Revision nodes carry one nonblank repository identifier and revision identifier. Paths use nonblank strings. Lines use positive `xsd:integer` values and an inclusive range whose start is at most its end. Check immutable identity and span contents against source. CQ-030–CQ-032. |

| Assessment | Request identity bindings | Authorization gate records | Gap |
|---|---:|---:|---|
| Resolved session lookup | 1 | 0 | Absent |
| Resolved permission check | 0 | 1 or more for the same check | Absent |
| Unresolved lookup or permission check | 0 | 0 | Required |

A resolved lookup can link to an auth binding whose session or principal is still unresolved. A resolved permission check can link to a scenario that denies. A known return before the gate is expressed by the backend trace and response. Use an unresolved assessment when the path reaches a candidate check whose target remains open. Missing assessment data leaves the evidence status unknown.

## Integrity across the two modules

Run the standalone shape sets with their own asserted records and pinned schema. Run the bridge shape set on the asserted composition used for the assessment. Supplying inferred types or the inferred generic evidence relation cannot substitute for explicit typed participants and evidence roles. Run the integrity query after the shape checks. Each row gives the assessment and rule that failed.

| Rule | Required join |
|---|---|
| `assessment-operation-context` | Follow the app's registration to the exact method-specific operation, selected entry segment and concrete handler. Share at least one registration source span. Use the nearest supplied handler binding in operation, registration or route declaration scope. A matching method and mounted path in another application cannot substitute for this join. CQ-030–CQ-032. |
| `assessment-path-call-site` | Follow the selected entry and its asserted continuations to a segment with the assessed call and matching enclosing caller. The path evidence includes one span already cited on that call site. CQ-030–CQ-032. |
| `assessment-evidence-revision` | Each cited role span shares the registration evidence's repository and immutable revision identifiers. Compare identifier values even when the revision subjects differ. CQ-030–CQ-032. |
| `assessment-lookup-binding-site` | Link a resolved lookup only when its call site, auth binding site and target evidence share a pinned source span. A resolvable lookup can still produce no session or principal. CQ-030–CQ-032. |
| `assessment-gate-implementation` | The assessed trace selects an implementation-level binding for this site's written reference. The callable supplied by that binding, the gate and the assessment's target evidence share a pinned implementation span. The gate identifies its auth protected operation. CQ-030–CQ-032. |
| `assessment-gate-scenario-scope` | When one call assessment links several gate decision records, their asserted protected operation, protected resource and requested permission agree. Conditions and outcomes can differ. CQ-031–CQ-032. |

Reuse shared span identities for these anchors. The source verifier still checks what each span proves, including the applicable registration, branch order, invocation binding, forwarded inputs and auth scope. The shape and integrity checks test consistency of the submitted graph. They cannot establish source truth from valid coordinates. Deduplicate identical findings using operation, selected trace, site, use, pinned revision and evidence scope. The schema gives no global identity rule that could merge a complete finding with a withheld comparison.

## Reproduce the checks

From the repository root, with the [pinned tools](development.md#reproduce-the-offline-schema-composition) on the command path, run the manifest and check the exact overlay outcomes.

```bash
bridge=packages/ontology/auth_backend_bridge
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest "$bridge/validation.json" --stage 6

probe_dir=$(mktemp -d)
riot --output=TTL "$bridge/validation-reports/composed-stage-5.ttl" \
  "$bridge/fixtures/constraints-valid.ttl" > "$probe_dir/valid.ttl"
riot --output=TTL "$probe_dir/valid.ttl" \
  "$bridge/fixtures/constraints-invalid-joins.ttl" > "$probe_dir/invalid-joins.ttl"

for probe in valid invalid-joins; do
  shacl validate --shapes "$bridge/shapes.ttl" --data "$probe_dir/$probe.ttl"
  sparql --data "$probe_dir/$probe.ttl" \
    --query "$bridge/queries/relationship-integrity-violations.rq" --results=TSV
done
```

The positive and overlay fixtures both pass the bridge shapes. The positive fixture returns zero integrity findings. The overlay returns the seven targeted findings below. The manifest's separate invalid shape probe must return exactly the seven results specified in the [negative ASK check](queries/constraints-invalid-expected.rq). These checks use synthetic data. Step 7 covers the pinned Narys fixture and exact competency answers.

| Overlay focus | Expected integrity rule |
|---|---|
| `wrongOperation` | `assessment-operation-context` |
| `afterEarlyExit` | `assessment-path-call-site` |
| `mixedRevision` | `assessment-evidence-revision` |
| `unanchoredLookup` | `assessment-lookup-binding-site` |
| `unselectedImplementation`, `unanchoredImplementation` | `assessment-gate-implementation` |
| `wrongScenarioScope` | `assessment-gate-scenario-scope` |
