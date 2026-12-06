# Evaluation measurement

[Evaluation home](../README.md) · [Methodology](METHODOLOGY.md) · [Datasets](DATASETS.md) · [Workflow](WORKFLOW.md)

## Contents

- [Grader methodology](#grader-methodology)
- [Metrics](#metrics)
- [Statistical methodology](#statistical-methodology)
- [Reproducibility and provenance](#reproducibility-and-provenance)

## Grader methodology

A reliable evaluation requires a reliable grader.

Grader development must be treated as ordinary software development.

Prefer the following evaluation mechanisms, in order.

| Mechanism                      | Applicable use                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| Deterministic assertions       | Contracts, identities, relationships, exact semantic properties and known evidence.    |
| Structured semantic matching   | Equivalent findings represented through the production ontology and SIR contracts.     |
| Human review                   | Ambiguous semantic correctness and evidence support.                                   |
| Calibrated model-based grading | Semantic judgments that cannot be evaluated reliably through deterministic mechanisms. |

The [ground-truth methodology](DATASETS.md#ground-truth-methodology) governs the expected answers and their evidence.

### Deterministic grading

Use deterministic grading wherever the expected semantics can be represented formally.

The grader must:

- Accept valid equivalent representations.
- Reject contradicted or unsupported findings.
- Distinguish missing and incorrect findings.
- Preserve meaningful ordering and qualifiers.
- Prevent duplicate findings from inflating scores.
- Distinguish unreviewed findings from verified findings.
- Provide actionable failure diagnostics.

Do not compare complete serialized documents as the primary correctness mechanism.

### Grader verification

Every new assertion mechanism must have deterministic verification tests.

Test that the grader accepts known-correct outputs and rejects known-incorrect outputs.

Where applicable, deliberately modify a correct reference output by:

- Removing a required finding.
- Introducing a forbidden finding.
- Changing a relationship target.
- Changing a meaningful qualifier.
- Invalidating a source reference.
- Duplicating a finding.
- Reordering semantically unordered findings.
- Replacing a definitive claim with an unresolved claim.

These tests establish whether the measurement mechanism responds correctly to meaningful defects.

A grader that accepts correct outputs but also accepts known-incorrect outputs is not trustworthy.

### Model-based grading

Do not use another LLM as the default judge of structured semantic extraction.

Introduce a model-based grader only when a specific evaluation requirement cannot be satisfied reliably by deterministic grading.

Before using a model-based grader as a quality gate:

1. Define a narrow, explicit rubric.
2. Establish human-reviewed examples of correct and incorrect outcomes.
3. Include borderline and ambiguous examples.
4. Measure agreement against those labels.
5. Inspect false acceptances and false rejections separately.
6. Validate performance against independent examples.
7. Version the rubric and grader configuration.
8. Periodically review grading drift.

Do not assume that a more capable model automatically provides an accurate judge.

Keep model-based scores distinguishable from deterministic scores.

## Metrics

Report metrics according to their actual meaning and evaluated scope.

| Metric              | Definition                                                                |
| ------------------- | ------------------------------------------------------------------------- |
| Contract validity   | Proportion of assessed outputs satisfying the extraction contract.        |
| Required recall     | Proportion of required expectations correctly matched.                    |
| Assessed precision  | Proportion of assessed extracted findings established as correct.         |
| Semantic F1         | Harmonic mean of compatible precision and recall measurements.            |
| Reference validity  | Proportion of evaluated source references that resolve correctly.         |
| Evidence support    | Proportion of assessed claims whose reviewed evidence substantiates them. |
| Critical violations | Count and rate of explicitly defined critical failures.                   |
| Unreviewed findings | Findings whose correctness has not been established.                      |
| Admission accuracy  | Correctness of evaluated admission outcomes.                              |
| Assertion coverage  | Proportion of applicable assertions with conclusive results.              |
| Trial success rate  | Proportion of attempted trials satisfying the configured success policy.  |
| Latency             | Measured extraction duration.                                             |
| Cost                | Available execution cost and usage information.                           |

Semantic F1 must only be reported when precision and recall are compatible and the annotation scope supports the calculation.

Do not combine unrelated metrics into an arbitrary composite score.

Critical semantic failures must remain visible independently of aggregate performance.

### Aggregation

Preserve individual case and trial results.

Report performance by:

- Semantic capability.
- Complexity tier.
- Dataset partition.
- Framework.
- Repository family.
- Extraction variant.
- Failure category.

Use micro-aggregation to summarize finding-level correctness.

Use case-level and family-level macro-aggregation to prevent large fixtures from dominating the assessment.

Report the applicable denominators.

Do not average percentages without accounting for the intended unit of measurement.

Report incomplete executions and unassessed results explicitly. Do not silently remove failed executions to inflate reported quality.

Provider failures should remain separate from semantic failures, while still contributing to operational reliability measurements.

## Statistical methodology

Agentic systems exhibit nondeterministic behaviour.

A single successful extraction does not establish reliable capability.

### Independent trials

Execute repeated trials using isolated managed sessions.

Do not reuse previous conversational state or cached extraction outputs when measuring variability.

Record the outcome of every trial.

Distinguish:

- Number of independent fixture families.
- Number of evaluation cases.
- Number of executions per case.
- Number of model or provider requests.

Repeated executions of the same fixture measure consistency, not dataset diversity.

### Execution profiles

Use the existing evaluation profiles.

| Profile    | Initial repetitions | Purpose                                              |
| ---------- | ------------------: | ---------------------------------------------------- |
| Smoke      |                   1 | Fast development feedback                            |
| Regression |                   3 | Detect established capability regressions            |
| Full       |                   5 | Comprehensive candidate assessment                   |
| Benchmark  |     5, configurable | Repository-scale quality and efficiency measurements |

These repetition counts are operational defaults, not statistical guarantees.

Increase repetitions when stochastic variation prevents meaningful interpretation.

Increase independent fixture families when the primary uncertainty concerns generalization.

See the [Quickstart](../README.md#4-execute-evaluations) for the corresponding CLI commands.

### Consistency

Measure both average trial success and all-trials success.

For a system expected to perform reliably on its first attempt, repeated attempts must not be used to conceal first-attempt failures.

Report pass@1 as the estimated success rate for an individual attempt.

Where relevant, report pass^k as the proportion of cases for which all k trials succeed.

Do not optimize for pass@k unless the production system actually selects successful results from multiple attempts using a reliable selection mechanism.

### Controlled experiments

Before evaluating a candidate change, record:

- The hypothesis.
- The component being changed.
- The expected improvement.
- The primary evaluation metric.
- Protected metrics.
- The selected dataset.
- The execution configuration.
- The acceptance criteria.

Change one meaningful variable at a time whenever practical.

Compare baseline and candidate against equivalent cases, source revisions, ground-truth versions, scorer versions and execution conditions.

If several components must change together, evaluate the combined intervention and do not claim that individual changes caused the observed improvement.

Where practical, interleave or randomize baseline and candidate execution order to reduce environmental and time-related bias.

### Uncertainty and significance

Do not interpret every numerical improvement as a meaningful improvement.

For early datasets, report:

- Sample sizes.
- Individual outcomes.
- Baseline and candidate differences.
- Repeated-trial variability.
- Relevant capability-level changes.

As datasets mature, report confidence intervals for important metrics and candidate-versus-baseline differences.

Prefer paired comparisons because both variants evaluate the same source fixtures.

When observations are correlated, resample independent repository or fixture families rather than individual findings or repeated trials.

Use suitable proportion intervals for genuinely independent binary outcomes.

Do not report statistical significance unless the experimental design and analysis support that conclusion.

Predefine practically meaningful improvement thresholds before examining protected evaluation results.

If the available evidence is insufficient to distinguish an improvement from ordinary variation, classify the result as inconclusive.

Do not build custom statistical infrastructure initially. Perform advanced analysis only when it is required to support a material decision.

## Reproducibility and provenance

Every evaluation run must identify its effective experimental inputs.

Record:

- Narys revision and relevant local content digests.
- Fixture revision or content digest.
- Dataset and ground-truth versions.
- Extraction skill digest.
- Model identifier and available version information.
- Reasoning configuration.
- Managed execution configuration.
- Ontology release.
- Extraction and SIR contract versions.
- Grader and metric definitions.
- Execution profile and limits.
- Applicable evaluation mode.

Preserve raw execution artifacts and normalized results where available and authorized.

Reproducibility means that an experiment can be reconstructed under documented conditions. It does not imply that a nondeterministic hosted model will produce byte-identical results.

Document external provider limitations and unpinned dependencies that prevent exact reproduction.

Use offline replay to evaluate scorer changes against recorded extraction outputs.

Replay must not be presented as a new independent model execution.

If the scorer or ground truth changes, distinguish rescored historical results from the original measurements.

See the [replay commands](../README.md#7-replay-recorded-evaluations) and [comparison commands](../README.md#8-compare-baseline-and-candidate-variants) for the operational procedure.

## References

See the [shared methodology references](METHODOLOGY.md#references), particularly the OpenAI evaluation guidance, Anthropic agent evaluation guidance and Promptfoo grading documentation.
