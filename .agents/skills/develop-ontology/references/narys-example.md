# Worked application: software behavior ontology for Narys

This is a candidate example derived from the user's brief. It is not a final Narys ontology, not an approved vocabulary, and not a claim about a real repository. Apply all seven stages with the user before adopting terms.

## 1. Candidate competency questions

| ID | Question | Expected answer |
|---|---|---|
| CQ-001 | Which source-supported operations insert rows into this table at revision R? | Set of operation/owner identities with binding and evidence, not merely a count |
| CQ-002 | What conditions and transaction/flush boundaries affect that insert? | Qualified operation details or explicit unknown |
| CQ-003 | Which migration creates the same logical table? | Independently supported migration effect and table identity |
| CQ-004 | Which configured JSON provider is invoked? What is the built-in default? | Separate configured delegation and default claims, with unresolved runtime binding if applicable |
| CQ-005 | What request value is sent by the browser and consumed by the server to select behavior? | Evidence at both boundaries and a justified correspondence |
| CQ-006 | What changes across two pinned merge revisions? | Added, removed or modified supported claims; separate changed coverage and unknowns |
| CQ-007 | Can the engineer reach the same effect from the operation side and the target side? | Identical canonical relation/target IDs, preserving evidence under projection |

Proposed non-goals for milestone: exhaustive whole-program analysis, proving runtime execution from source, comprehensive language/framework coverage, all software engineering concepts. Confirm with user.

## 2–3. Reuse and vocabulary

Investigate PROV-O for evidence provenance; relevant language-neutral software ontologies and public architecture/data vocabularies; inspect definitions before reuse. Candidate terms: software system, component, endpoint, workflow, operation, call site, provider binding, migration, database, schema, table, column, index, storage target, object-key pattern, guard, transaction boundary, revision, source span, claim and rationale. Candidate verbs: contains, calls, mapsTo, insertsRowsInto, createsTable, delegatesTo, transmitsValue. Do not assume all are classes/properties; first ask what each means and whether needed for initial CQs.

## 4–6. Candidate model decisions to challenge

| Distinction | Example / counterexample |
|---|---|
| Component containment vs semantic relationship | Database contains table; backend writing table is not containment or subclassing |
| Workflow definition vs runtime execution | A source-defined insert path does not prove a row was actually inserted |
| Logical table vs revision-specific representation | Migration and workflow can refer to the same table if database binding and schema identity are resolved; matching `UserSession` strings alone is insufficient |
| Operation vs qualified claim | A guarded operation can exist without a resolved target; an admitted insert claim needs operation, target binding and evidence |
| Database effect vs implementation technique | Drizzle and SQLAlchemy can both express inserts; SQLAlchemy pending flush is not equivalent to immediate statement execution or commit |
| Configuration point vs default | Flask configured provider delegation does not prove the default is selected |
| Data-flow correspondence vs matching names | Browser field and server field need endpoint, serialization/key mapping and consumption evidence |

Choose whether `insertsRowsInto` means source establishes possible insertion behavior, a specific statement execution, or a committed effect. Never use one predicate for all three. For initial scope consider the first, with qualified mechanism/condition and separate runtime evidence if needed. Confirm exact semantics with the user.

### Candidate relationship contract (illustrative)

| Relation | Direction | Minimum support | Exclusions / missing evidence |
|---|---|---|---|
| `insertsRowsInto` | Write operation → resolved table | Insert semantics, resolved connection/schema/table binding, revision and source ranges; preserve known guard/transaction/flush context | No resolved edge if binding unknown; does not prove commit |
| `createsTable` | Migration operation → resolved table | DDL or migration API semantics, table identity and pinned source | No claim that migration was applied |
| `calls` | Call site or defined caller → resolved callee | Invocation and resolution evidence with declared static/dynamic scope | Import/reference alone insufficient; dynamic target may be unresolved |
| `delegatesTo` | Delegation operation → provider binding or resolved target, as defined | Call site plus binding resolution; default is separately supported | Do not infer default from an overrideable call |
| `mapsTo` | Defined source binding → defined target binding | Meaning of mapping, producer/consumer or schema correspondence, supporting spans | Generic name similarity insufficient |

## 7. Concrete verification plan

- Database lifecycle: one migration and one workflow write connect to the same revision-scoped table identity using independent evidence. Guard and transaction/flush details remain inspectable. A second framework exercises the same relationship vocabulary. A missing target binding produces a partial observation and no admitted resolved insert.
- Provider delegation: inspect pinned Flask implementation and configuration evidence separately. If only default is available, show it as default, not as the effective runtime target. Include an override example and a missing-binding case.
- Cross-boundary handoff: verify producer and consumer, endpoint/transport correspondence, field mapping and observed use. Removing either evidence end invalidates the resolved handoff. Do not assert runtime communication merely from source compatibility.
- Merge comparison: use two pinned revisions and comparable extraction coverage. Do not classify missing extraction as removed behavior. Keep rationale from a PR or ADR separate from code-supported effects.

## Canvas projection (application contract)

```mermaid
flowchart LR
    B[Backend] -->|display projection| D[Database]
    E[POST /upload] -->|qualified source-supported insert| T[public.files]
    B -. contains .-> E
    D -. contains .-> T
```

Let `projectVisible(endpoint, expandedSet)` select a visible ancestor using the approved containment relation. It must not mint a new canonical semantic assertion. Aggregate visible edges by projected endpoints and compatible relation semantics, with all contributing canonical claim IDs and qualifiers preserved. Never infer a new domain fact from a display aggregate. Avoid double counting when multiple paths reach the same entity. Keep containment expansion and connection traversal independent; pan/zoom persistence belongs to the UX specification, not OWL axioms.

| Expanded side | Expected projection of the same supported claim |
|---|---|
| Neither | Backend → database |
| Source only | POST /upload → database |
| Target only | Backend → public.files |
| Both | POST /upload → public.files |

A workflow action may be a more precise underlying source than the endpoint shown; retain the owner/containment path. Reverse traversal returns the same relation and source evidence, not a separately extracted inverse unless logically justified. Conflicting or incomplete evidence must not disappear at higher zoom levels. Test all four states, reverse navigation, repeated/multiple writers, shared target identity and unresolved cases in the application. This is separate from reasoner/SHACL checks.

## Minimum milestone

Approve only the vocabulary needed for one end-to-end source-supported workflow, a second independent implementation and one missing-evidence case, plus necessary regression probes. Test actual extraction from pinned source and the canvas projections; a hand-authored RDF fixture alone is not an end-to-end demonstration.
