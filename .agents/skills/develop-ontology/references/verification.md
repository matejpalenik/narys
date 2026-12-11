# Verification protocol

## What verification establishes

| Layer | Check | Limit |
|---|---|---|
| Record | Correct stage and referenced artifacts | Does not establish truth or human approval |
| RDF | Parse/validate Turtle | Does not establish meaning |
| OWL | Check selected profile; reason over ontology and valid instance graph | Does not establish that the domain model is correct or that all real facts are present |
| SHACL | Validate graph against approved shapes | Does not prove source truth or OWL entailment |
| Competency questions | Check expected query answers, including negatives | Only covers the tested scenarios and specified entailment regime |
| Domain and consumer | Review definitions, sources, extraction, mappings and projections | Requires explicit evidence; not performed by a generic reasoner |

The first three design steps have no new formal model to compile. Check the record, scope, sources, terms and traceability. If formal artifacts already exist, run the applicable checks; do not describe an unexecuted check as passed. From stage 4, every material model change requires syntax, profile and logical checks. At stage 6 run constraint probes (small test individuals are allowed before full stage-7 population); at stage 7 check the full instance and CQ suite. An approval requires the manual semantic checks in SKILL.md as well as mandatory automated evidence.

## Commission the local toolchain

Prefer repository-approved tools and pinned versions. The bundled TypeScript runner is an optional starter using Node.js 22.16+ (native type stripping), ROBOT with HermiT, and Apache Jena `riot`, `sparql` and `shacl` commands on PATH. Use a Java runtime supported by both installed tools. Record exact versions, installation provenance and commands in the development record. Do not install dependencies or alter CI without authorization. The runner is deliberately local-only: it rejects `owl:imports` in all checked RDF files. If imports are needed, prepare a verified, pinned offline flattened closure (record its source inputs and build digest), use it as the ontology input, and separately validate the authored ontology and import resolution. No silent network resolution. Run approved queries and shapes only, with least privileges and network disabled; arbitrary SPARQL can access remote resources. The runner is not a security sandbox.

## Run at a checkpoint

Copy [validation manifest](../assets/templates/validation.json) into the working ontology directory; edit relative paths and stage-appropriate fields. Paths resolve relative to the manifest; all must exist within the current repository directory. Use from repository root:

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/<module>/validation.json --stage 4
```

Use the actual installed skill path for other layouts. Output reports are written under the manifest's `validation-reports/` with unique run directories. Record tool versions separately; the runner includes command logs and content digests for files it read. Do not commit transient logs containing sensitive data. Archive or reference the report and its digest at each approval. The input digest covers the pre-check development record as well as formal inputs; appending the check result or approval to the record changes that file, not the formal ontology. For subsequent approval comparisons, compare the recorded individual hashes of the formal inputs separately from the record history and check relevant decision changes. Do not change files while the runner executes. The runner checks input stability at the end, but it does not enforce atomic Git snapshots. Use a clean immutable revision for releases and verify the full input set including imported source versions. A nonzero exit means failed or blocked, not approved.

| Stage | Required checks by starter |
|---|---|
| 1–3 | Record structure; if ontology, shapes or cases already exist in manifest, run their applicable checks |
| 4–5 | Ontology input required; syntax, no remote imports, selected OWL profile, coherence |
| 6 | Shapes required; parse; at least one conforming and one deliberately invalid probe, both with expected outcome |
| 7 | All above; expected CQ ASK tests; every listed mandatory CQ must have a positive-expected check; include legal unknown case and negative-expected check when applicable |

For an ontology with no application data constraints, use an explicit reviewed minimal shapes graph and adopt an alternate recorded check plan if a genuinely applicable invalid SHACL case does not exist. Do not invent a constraint to satisfy the starter. For CQs that need entailment, SELECT results, source inspection or application tests beyond the starter, record and execute the additional checks explicitly. If a custom verified pipeline replaces the starter, keep equivalent quality gates and failure semantics.

## Manifest contract

- `schemaVersion`: 1.
- `developmentRecord`: `development.md` in the same module directory, with the seven template step headings.
- `ontology`: relative Turtle path or null before modeling. It may be a self-contained flattened closure. Do not use a graph containing SHACL shapes as OWL input.
- `shapes`: relative Turtle path or null before constraints.
- `profile`: `DL` or `EL`; `reasoner`: `hermit` (DL or EL) or `ELK` (EL only). For other profile/reasoner combinations, select compatible tools explicitly rather than weakening checks.
- `requiredQuestions`: list of stable CQ IDs implemented by the starter (cross-check against the human-approved record and record additional manual/external checks). A listed CQ without a positive-expected assertion blocks stage 7.
- `fixtures`: list of `{id, data, conforms, violationQuery?}`. Positive fixtures are reasoned together with the ontology, then SHACL is applied to the asserted union of schema and fixture. Negative fixtures are checked with SHACL only, to distinguish invalid records from logical inconsistency; each requires an ASK query on the resulting validation report that asserts the intended violation (focus node/path or constraint). A tool crash is not a passing negative test.
- `queries`: list of `{id, question, fixture, query, expected}`. Only ASK queries over the asserted ontology + positive fixture graph. Use `FILTER NOT EXISTS` or other patterns to check absence or exact answer sets when appropriate. `expected: false` means no match on this test graph, not logical negation under open-world semantics.

The runner is intentionally narrow. It does not generate documentation projections, infer missing facts, verify actual extraction, authenticate approvals, check all possible OWL entailments or provide a complete ontology-quality audit. Check documentation parity and semantic completeness independently; for explicit entailment questions use a reasoner-compatible test harness with recorded entailment/non-entailment semantics. Do not infer universal correctness from a bounded test set.

## Negative tests

Demonstrate that checks detect a deliberately introduced violation; compare observed failure to the intended one. For example, remove the required target from an admitted relation claim and confirm the SHACL report identifies that claim and target field. Include an incomplete-but-legal observation that intentionally omits the unresolved target and produces no admitted relation. Never weaken a shape or rewrite accepted ontology meaning simply to make invalid data pass.

For important logic, construct a separate test that entails an unsatisfiable intended class or inconsistency and verify that the reasoner detects it. Do not place that intentionally inconsistent ontology in the approved release. Confirm that named class coherence and overall consistency are both checked; compare unexpected inferred class equivalences with approved intent. Inspect reasoner output; the runner rejects newly inferred named class equivalence by default where ROBOT supports the configured check.
