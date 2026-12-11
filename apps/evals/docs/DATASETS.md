# Evaluation datasets

[Evaluation home](../README.md) · [Methodology](METHODOLOGY.md) · [Measurement](MEASUREMENT.md) · [Workflow](WORKFLOW.md)

## Contents

- [Dataset strategy](#dataset-strategy)
- [Evaluation case sources](#evaluation-case-sources)
- [Ground-truth methodology](#ground-truth-methodology)
- [Dataset governance](#dataset-governance)
- [Evaluation security](#evaluation-security)

This document defines the scientific and engineering requirements for evaluation data. For executable manifest and ground-truth configuration, see the [extraction dataset authoring reference](../datasets/extraction/README.md).

## Dataset strategy

Narys maintains four operational datasets.

Development, validation and protected holdout constitute independent data partitions.

Regression is an engineering classification that protects previously established behaviour. Regression cases may originate from development examples or historical production failures.

Regression performance must not be interpreted as independent evidence of generalization.

### Development dataset

The development dataset supports frequent experimentation and failure investigation.

Developers and coding agents may inspect:

- Source fixtures.
- Ground-truth expectations.
- Evaluation results.
- Failure diagnostics.
- Relevant execution artifacts.

Use this dataset to identify failure modes and improve the extraction skill, model configuration or production implementation.

Development performance measures progress against known problems. It does not establish generalization.

### Validation dataset

The validation dataset supports selection between candidate implementations.

It must contain source implementations and fixture families independent of the development dataset.

Use it to determine whether improvements extend beyond the specific examples used during development.

Validation cases must not be used as ordinary prompt examples or direct sources of skill instructions.

Prefer aggregate and capability-level feedback during candidate selection.

If a validation case is inspected in detail and used to optimize the system, transfer the affected fixture family into the development or regression dataset and replace it with independent validation data.

Repeated validation against an unchanged dataset can introduce selection bias. Refresh validation data when it no longer provides an independent assessment.

### Regression dataset

The regression dataset protects established capabilities.

It includes:

- Previously resolved extraction failures.
- Mature development cases.
- Critical semantic correctness requirements.
- Historical production defects.
- Previously discovered evidence and admission failures.

Regression cases must have stable, reviewed expectations.

A capability may graduate into the regression dataset once its expected behaviour has been established and demonstrated with sufficient reliability.

Regression cases may continue to be inspected and used during development. They must never be treated as protected unseen examples.

### Protected holdout dataset

The protected holdout dataset measures generalization.

It must contain independent repository and fixture families that have not been used to optimize the evaluated system.

Protect both its source implementations and its expected answers from developers and coding agents responsible for skill optimization, where operationally possible.

The protected holdout must:

- Remain outside ordinary development workflows.
- Require explicit execution.
- Be stored outside publicly accessible repository contents.
- Be inaccessible to the extraction agent except for the permitted source inputs during evaluation.
- Be inaccessible to coding agents performing ordinary skill optimization.
- Be evaluated against a frozen release candidate.
- Produce restricted, preferably aggregate, evaluation reports.

Do not repeatedly modify the skill in response to protected holdout scores.

If a holdout failure is investigated and used for development, retire the affected fixture family from the protected holdout. The retired family may become a regression case. Replace it with fresh, independent holdout data.

A private directory is not sufficient protection if development agents have unrestricted filesystem access to it.

For a small team, use a separate restricted repository or controlled local storage and an explicit holdout execution procedure. Do not introduce a dedicated dataset-management service.

When independent human oversight is unavailable, document this limitation. Do not describe a self-authored and previously inspected dataset as a fully blind holdout.

### Dataset independence

Assign data partitions at the repository or fixture-family level.

A fixture family includes related implementations, derived examples, renamed variants, forks and metamorphic transformations.

Keep all related cases in the same independent data partition. Do not distribute closely related examples between development and holdout datasets.

For example, renaming a class and its methods does not create an independent holdout case.

A genuinely independent example should use a separately authored implementation, different architectural structure or different implementation strategy while exercising the same underlying capability.

Assign the partition before using the family for optimization. Maintain the original family identity when cases graduate into regression.

## Evaluation case sources

Use three complementary sources of evaluation data.

| Source                   | Purpose                                                                   |
| ------------------------ | ------------------------------------------------------------------------- |
| Synthetic micro-fixtures | Precise isolation of individual capabilities and failure modes.           |
| Reference applications   | Controlled combinations of semantic concepts and implementation patterns. |
| Real-world repositories  | Generalization, realistic complexity and scalability.                     |

Derive case objectives from the [capability coverage matrix](METHODOLOGY.md#capability-coverage).

### Synthetic micro-fixtures

Synthetic fixtures must be small, purposeful and independently understandable.

Each fixture should isolate a primary semantic capability wherever possible.

Introduce additional complexity only when it is necessary to evaluate the intended behaviour.

Do not generate hundreds of minor variations solely to increase dataset size.

AI-assisted fixture generation is permitted, but generated fixtures require review for correctness, realism, duplication and unintended shortcuts.

### Reference applications

Reference applications combine multiple semantic capabilities in controlled, realistic architectures.

Use them to evaluate interactions between components, frameworks, persistence mechanisms, authorization boundaries and asynchronous workflows.

Reference applications may evolve through explicitly versioned revisions.

Use revision pairs to evaluate semantic changes and incremental extraction where applicable.

### Real-world repositories

Use real-world repositories to measure behaviour beyond deliberately constructed examples.

Select repositories according to the intended production workload.

Consider:

- Programming language.
- Framework.
- Repository size.
- Architectural style.
- Code quality.
- Dependency structure.
- Domain complexity.
- Availability of authoritative source evidence.

Pin every evaluated repository to an immutable revision.

Record licensing, origin and applicable data-handling restrictions.

Public repositories may have appeared in model training data. Their evaluation therefore does not prove that the underlying model has never encountered the source.

Prefer newly authored private fixtures for stronger contamination resistance.

### Production-derived cases

As Narys gains users, incorporate observed extraction failures and representative production examples.

Use only appropriately authorized and sanitized source material.

Record the original failure category and the product impact.

Maintain a distinction between deliberately balanced capability benchmarks and datasets representing observed production distributions.

Do not present a curated stress-test dataset as a statistically representative sample of production traffic.

## Ground-truth methodology

Ground truth defines the expected semantic understanding of the source within an explicitly identified scope.

Ground truth is authoritative only after its correctness has been established independently of the extraction system under evaluation.

Never use unreviewed output from the evaluated system as the expected answer.

### Expectation categories

| Category   | Meaning                                                          |
| ---------- | ---------------------------------------------------------------- |
| Required   | A correct extraction must contain the finding.                   |
| Forbidden  | A correct extraction must not contain the finding.               |
| Optional   | The finding may legitimately be present.                         |
| Unresolved | The available evidence does not justify a definitive conclusion. |

Define acceptable unresolved behaviour explicitly.

Absence of evidence, evidence of absence and appropriately unresolved findings are distinct outcomes.

### Evidence requirements

Every required semantic expectation must identify the source evidence that establishes it.

Every forbidden expectation must identify the reason the claim is unsupported, contradicted or outside the evaluated scope.

Ground-truth annotations should identify:

- Semantic concept or predicate.
- Subject and applicable object.
- Relevant qualifiers.
- Expected source identity.
- Supporting evidence.
- Applicable scope.
- Annotation rationale.
- Criticality.
- Acceptable equivalent representations.

Use the actual production semantic vocabulary and contracts.

Do not require incidental naming, formatting or generated identifiers to match the golden answer.

### Annotation completeness

A case must declare whether its ground truth is exhaustive or partial.

Exhaustive annotation establishes the complete expected finding set within a defined scope.

Partial annotation establishes only selected semantic expectations.

For partially annotated repositories, additional findings remain unreviewed unless independently established as correct or incorrect.

Do not classify every unannotated finding as a false positive.

Do not claim complete repository recall from partially annotated source material.

### Ground-truth creation procedure

Create ground truth using the following process.

1. Define the capability and evaluation objective.
2. Select or construct the source fixture.
3. Freeze the fixture revision or content digest.
4. Identify the applicable semantic concepts.
5. Independently inspect the source.
6. Author required, forbidden, optional and unresolved expectations.
7. Record the supporting evidence and annotation rationale.
8. Review the annotations independently where possible.
9. Resolve disagreements and ambiguities.
10. Validate the golden answers against the applicable contracts.
11. Verify that the grader accepts the correct reference answer.
12. Freeze the reviewed case version.

Use AI agents to assist fixture construction and annotation where useful.

The extraction skill under evaluation must not serve as the authority for its own expected answers.

For critical cases, obtain independent human review.

Where two independent reviewers are unavailable, perform a separate evidence-based review and record the actual review level. AI assistance or repeated self-review must not be represented as independent human agreement.

Record unresolved disagreements rather than forcing unreliable labels.

See [Grader verification](MEASUREMENT.md#grader-verification) and the [definition of a trustworthy evaluation case](WORKFLOW.md#definition-of-a-trustworthy-evaluation-case) before registering a new case.

## Dataset governance

Datasets are versioned engineering assets.

Maintain immutable fixture identities and reviewed case versions.

Changes to a golden answer require an explicit rationale.

A correction to an existing annotation must not silently overwrite the interpretation of historical evaluation results.

Maintain provenance for:

- Fixture origin.
- Fixture family.
- Dataset partition.
- Annotation version.
- Annotation review status.
- Ground-truth changes.
- Capability coverage.
- Deprecation and retirement.

Use Git and the existing evaluation manifests as the primary dataset-management mechanisms.

Do not introduce a dedicated dataset database or management platform without an established requirement.

### Dataset maintenance

Regularly review the datasets for:

- Missing capabilities.
- Duplicate or highly correlated examples.
- Obsolete expectations.
- Unrepresentative implementation patterns.
- Saturated capability evaluations.
- Annotation errors.
- Grader defects.
- Dataset leakage.
- Validation and holdout exposure.

A case that consistently passes may remain valuable as a regression test even when it no longer provides useful capability-development feedback.

Introduce new cases when a capability gap or observed failure justifies them.

## Evaluation security

Ground truth must remain inaccessible to the system under evaluation.

The managed agent must receive only the source and resources necessary for the production-compatible extraction task.

Do not expose expected answers through:

- Repository files or history.
- Prompt interpolation.
- Tool resources.
- Attached archives.
- Environment variables.
- Evaluation artifacts.
- Accessible external resources.

Treat source content and model output as untrusted data.

Include adversarial cases containing misleading source comments, fabricated architectural descriptions and attempts to manipulate extraction behaviour.

Expected semantic findings must be established through source evidence rather than instructions embedded in the investigated repository.

Protect confidential source material and evaluation artifacts according to applicable data-handling requirements.

## References

See the [shared methodology references](METHODOLOGY.md#references), particularly the dataset partitioning, agent evaluation and behavioural testing guidance.
