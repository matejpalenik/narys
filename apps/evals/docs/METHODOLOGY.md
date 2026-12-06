# Evaluation methodology

[Evaluation home](../README.md) · [Datasets](DATASETS.md) · [Measurement](MEASUREMENT.md) · [Workflow](WORKFLOW.md)

## Contents

- [Purpose](#purpose)
- [Principles](#principles)
- [Evaluation objectives](#evaluation-objectives)
- [Evaluation dimensions](#evaluation-dimensions)
- [Evaluation complexity tiers](#evaluation-complexity-tiers)
- [Capability coverage](#capability-coverage)
- [References](#references)

## Purpose

Narys follows evaluation-driven development (EDD) to establish, measure and improve the reliability of its agentic capabilities.

The purpose of evaluation is to determine whether Narys accurately understands software, produces evidence-backed semantic representations and behaves reliably across previously unseen repositories.

Evaluations form an executable specification of the capabilities that Narys is expected to provide. Development decisions must be supported by measurable evidence rather than subjective impressions of model performance.

The evaluation system must optimize for correctness, generalization, reproducibility, diagnostic value, statistical integrity, continuous improvement and cost efficiency.

The evaluation infrastructure is not the product. Prefer simple, reliable tooling and invest primarily in the quality of evaluation datasets, ground truth and experimental methodology.

## Principles

| Principle                  | Requirement                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------- |
| Evaluation first           | Define expected behaviour before optimizing the system.                               |
| Production fidelity        | Evaluate the actual production execution mechanism.                                   |
| Independent ground truth   | Establish correct answers independently of the system under evaluation.               |
| Generalization             | Evaluate performance on previously unseen source implementations.                     |
| Reproducibility            | Identify and preserve the effective inputs of every experiment.                       |
| Deterministic scoring      | Use executable assertions whenever correctness can be established programmatically.   |
| Human calibration          | Verify automated grading against expert judgment.                                     |
| Controlled experimentation | Isolate changes and compare equivalent evaluation conditions.                         |
| Transparency               | Report failures, uncertainty, limitations and incomplete coverage.                    |
| Continuous evaluation      | Convert newly discovered failure modes into executable tests.                         |
| Simplicity                 | Introduce evaluation infrastructure only when an identified requirement justifies it. |

These principles apply to prompts, skills, models, agent configurations, ontology releases and other components that influence agentic behaviour.

## Evaluation objectives

Narys must understand what software is, what it does, how its components interact and what evidence supports these conclusions.

Semantic extraction evaluation must distinguish the following responsibilities:

| Responsibility           | Evaluation objective                                                             |
| ------------------------ | -------------------------------------------------------------------------------- |
| Structural analysis      | Extract correct deterministic source information.                                |
| Ontology selection       | Identify the applicable ontology modules.                                        |
| Semantic discovery       | Identify correct and complete semantic findings.                                 |
| Evidence grounding       | Associate findings with supporting source evidence.                              |
| Semantic admission       | Correctly bind, reconcile and admit findings into SIR.                           |
| Repository understanding | Produce a coherent representation of the software within the investigated scope. |

The primary evaluation target is semantic discovery performed by the managed Codex harness.

Production-mode evaluations additionally measure the interaction between semantic discovery and deterministic SIR admission.

Deterministic software behaviour should primarily be verified using conventional unit and integration tests.

A valid extraction contract does not establish semantic correctness. A valid source reference does not establish evidence support. Successful SIR admission does not establish semantic completeness.

Evaluate these properties independently.

## Evaluation dimensions

Every evaluation case must identify the capability and correctness properties it measures.

| Dimension             | Question                                                                     |
| --------------------- | ---------------------------------------------------------------------------- |
| Contract compliance   | Does the output conform to the extraction contract?                          |
| Semantic accuracy     | Are the extracted findings correct?                                          |
| Semantic completeness | Were the required findings identified?                                       |
| Grounding             | Are findings associated with valid source evidence?                          |
| Evidence support      | Does the cited evidence substantiate the findings?                           |
| Uncertainty           | Does the system avoid conclusions that the evidence cannot establish?        |
| Consistency           | Does the system produce reliable results across independent executions?      |
| Robustness            | Does the system remain correct when irrelevant input characteristics change? |
| Generalization        | Does the system understand unfamiliar implementations?                       |
| Efficiency            | What resources are required to achieve the measured result?                  |

Do not reduce these dimensions to a single aggregate quality score.

A system with excellent completeness but frequent unsupported findings is not equivalent to a system with conservative, accurate findings and incomplete coverage.

## Evaluation complexity tiers

Build evaluations progressively from isolated capabilities to complete repository understanding.

| Tier | Scope                                                        |
| ---: | ------------------------------------------------------------ |
|    1 | Extraction contract, evidence references and uncertainty     |
|    2 | Atomic semantic concepts                                     |
|    3 | Behaviour, control flow, business rules and effects          |
|    4 | Cross-component relationships and dependencies               |
|    5 | Framework semantics and ontology federation                  |
|    6 | End-to-end workflows and asynchronous interactions           |
|    7 | Repository-level architectural and behavioural understanding |

Ontology selection is also evaluated as an independent capability.

Higher-tier evaluations combine capabilities established by lower-tier evaluations.

Begin with the smallest meaningful source fixture that can establish a particular capability. Do not use a large repository to investigate a behaviour that can be isolated in a small fixture.

However, passing isolated evaluations does not establish that the same capabilities generalize to complete applications. Higher-tier evaluations remain necessary.

## Capability coverage

The ontology federation and production SIR contracts define the semantic concepts that Narys can represent.

Use these contracts to derive a semantic capability coverage matrix.

The matrix must identify:

- Capability identifier.
- Relevant ontology modules and concepts.
- Relevant extraction and SIR contracts.
- Applicable ontology competency questions.
- Expected semantic behaviour.
- Complexity tier.
- Supported implementation patterns.
- Known failure modes.
- Evaluation case references.
- Current coverage status.

A capability may require multiple ontology modules. Cross-module relationships and behaviours must be evaluated explicitly.

The coverage matrix must also identify capabilities that cannot currently be represented, extracted or evaluated.

Do not introduce evaluation expectations for concepts that the current contracts cannot express. Record these as capability gaps.

### Coverage categories

Where applicable, evaluate each capability using the following categories.

| Category              | Purpose                                                                         |
| --------------------- | ------------------------------------------------------------------------------- |
| Minimum functionality | Establish the simplest correct example of a capability.                         |
| Positive              | Verify that existing semantic information is identified.                        |
| Negative              | Verify that absent semantic information is not invented.                        |
| Ambiguous             | Verify appropriate uncertainty when evidence is insufficient.                   |
| Boundary              | Verify behaviour at meaningful semantic or implementation boundaries.           |
| Invariance            | Verify that irrelevant source changes preserve semantic understanding.          |
| Directional           | Verify that meaningful source changes produce corresponding semantic changes.   |
| Adversarial           | Verify resistance to misleading names, comments, dead code and hostile input.   |
| Composition           | Verify that independently understood capabilities remain correct when combined. |

This methodology draws on behavioural testing and metamorphic testing principles.

Coverage is measured by meaningful capabilities and failure modes, not merely by the number of registered cases.

## References

This methodology adapts established evaluation, machine learning and behavioural testing practices to Narys.

- [OpenAI — Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices)
- [OpenAI — Testing Agent Skills Systematically with Evals](https://developers.openai.com/blog/eval-skills)
- [OpenAI — Model optimization](https://developers.openai.com/api/docs/guides/model-optimization)
- [OpenAI Cookbook — Building resilient prompts using an evaluation flywheel](https://developers.openai.com/cookbook/examples/evaluation/building_resilient_prompts_using_an_evaluation_flywheel)
- [Anthropic — Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)
- [Promptfoo — Test case configuration](https://www.promptfoo.dev/docs/configuration/test-cases/)
- [Promptfoo — LLM as a Judge](https://www.promptfoo.dev/docs/guides/llm-as-a-judge/)
- [Google — Dividing datasets for machine learning](https://developers.google.com/machine-learning/crash-course/overfitting/dividing-datasets)
- [Ribeiro et al. (2020) — Beyond Accuracy: Behavioral Testing of NLP Models with CheckList](https://aclanthology.org/2020.acl-main.442/)

The Narys-specific dataset classifications, semantic complexity tiers, execution profiles and governance policies are engineering decisions derived from these principles. They are not prescribed verbatim by any individual reference.

## Governing principle

The objective is not to maximize benchmark scores.

The objective is to build a system that accurately understands previously unseen software, grounds its conclusions in evidence and communicates uncertainty when that understanding is incomplete.

Evaluations exist to establish whether Narys achieves that objective.
