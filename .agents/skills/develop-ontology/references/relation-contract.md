# Operational relationship contract

Use when a consumer extracts, qualifies, displays or acts on relations. It supplements OWL properties; it does not redefine their logical semantics. For every relevant property or qualified relationship type, specify:

| Field | Required information |
|---|---|
| IRI and label | Stable reference to the canonical meaning |
| Direction and endpoints | Source/target roles and admissible types (including subclasses); SHACL checks where required |
| Claim and exclusions | What an asserted edge means, what it does not establish |
| Identity | What distinguishes two relation occurrences; when to deduplicate |
| Conditions | Guard, time/revision, lifecycle, transaction/context, quantification as applicable |
| Evidence obligations | What facts must be found, on which sides, with what source identity and completeness |
| Unresolved/negative cases | When to emit a candidate, unresolved observation, or no supported edge; absence is not negation |
| Inference | Whether inverses, chains or summaries may be derived and under what assumptions |
| Projection | How consumer displays/aggregates relation without changing meaning or losing traceability |
| Verification | CQ IDs, positive case, counterexample, missing evidence case, and check method |

Do not use a property such as `calls` for mere imports or `createsTable` for the runtime existence of a table. Define may/must/observed distinction for behavior as relevant. Qualified relations may use an individual with participant links and metadata (W3C n-ary relation pattern). Distinguish domain relation occurrence from statement/claim about that occurrence. Keep evidence and confidence on the appropriate level. Multiple occurrences may connect the same pair of endpoints without being the same occurrence. A graph may contain claims about behavior without asserting that execution happened.

If a binary shortcut is useful, derive it only according to explicitly approved semantics, from supported qualified relation instances; retain links to the qualifying occurrences. Do not assert an unqualified fact that is stronger than the supported claim. Do not use an OWL property chain to filter by evidence status or guard unless the semantics can actually express that restriction; often a query/application projection is the right place.
