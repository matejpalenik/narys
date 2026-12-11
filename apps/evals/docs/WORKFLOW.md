# Evaluation-driven development workflow

[Evaluation home](../README.md) · [Methodology](METHODOLOGY.md) · [Datasets](DATASETS.md) · [Measurement](MEASUREMENT.md)

## Contents

- [Evaluation-driven development workflow](#evaluation-driven-development-workflow)
- [Release acceptance](#release-acceptance)
- [Initial implementation strategy](#initial-implementation-strategy)
- [Operating the evaluation framework](#operating-the-evaluation-framework)
- [Definition of a trustworthy evaluation case](#definition-of-a-trustworthy-evaluation-case)

## Evaluation-driven development workflow

Follow this workflow when introducing or improving a semantic capability.

```mermaid
flowchart TD
    A[Define capability] --> B[Author and review evaluation cases]
    B --> C[Freeze dataset and scorer]
    C --> D[Measure baseline]
    D --> E[Inspect failures]
    E --> F[Identify root cause]
    F --> G[Implement targeted change]
    G --> H[Run development evaluations]
    H --> I{Improved?}
    I -->|No| E
    I -->|Yes| J[Run regression evaluations]
    J --> K[Run validation evaluations]
    K --> L{Acceptance criteria met?}
    L -->|No| E
    L -->|Yes| M[Freeze release candidate]
    M --> N[Protected holdout evaluation]
    N --> O{Release criteria met?}
    O -->|Yes| P[Accept candidate]
    O -->|No| Q[Reject candidate]
    P --> R[Observe production behaviour]
    R --> B
```

The protected holdout is a confirmation stage, not a debugging loop.

If protected cases must be inspected to diagnose a rejected candidate, retire those cases from protected status before using their details for further optimization.

Follow the [dataset partition rules](DATASETS.md#dataset-strategy) and [controlled experiment requirements](MEASUREMENT.md#controlled-experiments) throughout this process.

### Failure analysis

Inspect the actual evaluation artifacts before modifying the system.

Classify failures according to the observed defect.

| Failure                      | Potential investigation area                                       |
| ---------------------------- | ------------------------------------------------------------------ |
| Missing semantic finding     | Skill guidance, source exploration, ontology expressiveness        |
| Incorrect semantic finding   | Semantic reasoning, ambiguous instructions, contextual assumptions |
| Invalid evidence             | Source discovery, evidence selection, anchor generation            |
| Unsupported finding          | Grounding and uncertainty handling                                 |
| Incorrect ontology selection | Ontology applicability reasoning                                   |
| Admission failure            | Binding, reconciliation or deterministic validation                |
| Contract violation           | Output generation or contract handling                             |
| Provider failure             | Managed execution or infrastructure                                |
| Incorrect evaluation         | Ground truth or grader implementation                              |

Do not modify the extraction skill automatically in response to every failure.

Identify the responsible component and correct the underlying cause.

### Skill optimization

Improve the extraction skill by expressing general semantic principles, evidence requirements and decision rules.

Do not optimize by:

- Adding fixture-specific exceptions.
- Copying golden answers into skill resources.
- Introducing rules dependent on benchmark identifiers.
- Memorizing repository-specific naming patterns.
- Weakening uncertainty requirements.
- Changing expected answers merely to improve scores.

Every skill modification should address an identified failure mode and be evaluated against independently authored implementations of the relevant capability.

## Release acceptance

A candidate may be accepted when:

- Relevant contract and evidence requirements pass.
- No unacceptable critical violations occur.
- Established regression capabilities remain within their approved limits.
- Validation results support the intended improvement.
- Protected metrics do not regress beyond accepted tolerances.
- Execution reliability and cost remain acceptable.
- Required review is complete.
- Protected holdout results satisfy the predefined release criteria, when required.

Define capability-specific quality thresholds after collecting sufficient baseline data.

Do not invent performance targets solely because they appear desirable.

Zero observed critical violations is an appropriate acceptance condition for critical cases. It is not proof that the real-world failure probability is zero.

Record the release decision and supporting evaluation run identifiers.

A candidate with better aggregate performance must not automatically be accepted when it introduces significant regressions in critical capabilities.

## Initial implementation strategy

Build the initial evaluation dataset incrementally.

Do not attempt to establish exhaustive coverage before running the first baseline.

### Phase 1 — Establish the measurement foundation

- Define the semantic capability coverage matrix.
- Establish annotation and review conventions.
- Establish fixture-family and dataset-partition conventions.
- Verify that the existing harness supports the required case metadata.

### Phase 2 — Build the initial curated dataset

Construct approximately 30 carefully reviewed micro-fixtures across independent fixture families.

Prioritize:

- Extraction contract correctness.
- Evidence grounding.
- Basic semantic concepts.
- Behaviour and effects.
- Explicit negative cases.
- Appropriate uncertainty.

Allocate independent fixture families to development, validation and protected holdout partitions.

Use actual discovered failures to begin the regression dataset.

Thirty cases constitute a starting dataset for development, not sufficient evidence of broad production readiness.

### Phase 3 — Establish the baseline

Freeze the initial dataset version as `0.1.0`.

Verify the graders using known-correct and deliberately defective outputs.

Establish the initial managed Codex baseline against the permitted development dataset.

Preserve the extraction artifacts, scores and failure classifications.

### Phase 4 — Improve semantic capabilities

Apply evaluation-driven development to the identified failure modes.

Run regression and validation evaluations before accepting candidate improvements.

Expand the evaluation coverage matrix as new semantic capabilities are introduced.

### Phase 5 — Measure generalization

Introduce independently authored reference applications and real-world repositories.

Evaluate higher-tier capabilities.

Use the protected holdout to assess frozen release candidates.

Increase dataset diversity and statistical rigor in proportion to the decisions that the evaluation results must support.

### Phase 6 — Continuous evaluation

Incorporate representative production failures and new capability requirements.

Monitor extraction quality, reliability, latency and cost.

Maintain evaluation integrity as the system, models and ontology federation evolve.

## Operating the evaluation framework

Use the existing Narys evaluation application under `apps/evals`.

Promptfoo remains the evaluation execution and reporting engine.

The production worker remains the authoritative extraction implementation.

The Narys evaluation feature owns execution policies and provenance.

The extraction evaluation feature owns semantic assertions and scoring.

Refer to the [Quickstart](../README.md#quickstart) and [extraction dataset authoring reference](../datasets/extraction/README.md) for executable configuration and command usage.

Keep ordinary CI verification deterministic and offline.

Run live semantic evaluations deliberately, with explicit execution budgets.

Use offline replay when developing assertions and inspecting recorded outputs.

Do not introduce additional orchestration services, reporting platforms or evaluation engines unless an observed requirement cannot be satisfied by the existing harness.

## Definition of a trustworthy evaluation case

An evaluation case is ready for use when:

- [ ] Its objective is explicit.
- [ ] Its semantic capability is identified.
- [ ] Its fixture family and dataset partition are recorded.
- [ ] Its source inputs are immutable or content-addressed.
- [ ] Its evaluation scope is defined.
- [ ] Its expected findings use authoritative contracts.
- [ ] Its ground truth is established independently of the evaluated system.
- [ ] Its evidence is reviewed.
- [ ] Its acceptable and unacceptable outcomes are explicit.
- [ ] Its annotation completeness is declared.
- [ ] Its critical assertions are justified.
- [ ] Its grader accepts a known-correct answer.
- [ ] Its grader rejects applicable known-incorrect answers.
- [ ] Its expected answers are isolated from the extraction agent.
- [ ] Its results provide actionable diagnostics.

A large number of low-quality evaluation cases does not constitute a reliable evaluation framework.

## References

See the [shared methodology references](METHODOLOGY.md#references), particularly the evaluation flywheel and continuous evaluation guidance.
