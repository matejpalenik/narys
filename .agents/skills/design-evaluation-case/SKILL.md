---
name: design-evaluation-case
description: Design, construct, annotate, review, and register small, evidence-backed evaluation cases for agentic systems using a human-in-the-loop process. Use when creating evaluation datasets, synthetic source fixtures, golden answers, semantic extraction evaluations, ontology capability evaluations, or regression cases. Do not use for executing live evaluations or optimizing the system under evaluation.
---

# Design Evaluation Case

## Objective

Create trustworthy evaluation cases that measure clearly defined capabilities and provide actionable evidence for evaluation-driven development.

Optimize for measurement validity, simplicity, independent ground truth, reproducibility, and generalization.

Prefer a small number of well-understood cases over a large number of poorly understood cases.

An evaluation case is an executable specification of expected behaviour, not merely an input and expected output.

## 1. Establish context

Read the applicable repository instructions and evaluation methodology before designing cases.

For Narys, consult:

- `apps/evals/docs/METHODOLOGY.md`
- `apps/evals/docs/DATASETS.md`
- `apps/evals/docs/MEASUREMENT.md`
- `apps/evals/docs/WORKFLOW.md`
- `apps/evals/datasets/extraction/README.md`

Inspect the relevant authoritative implementation and contracts:

- Ontology modules, competency questions, constraints, and federation definitions in `packages/ontology/`.
- Canonical SIR contracts and validation in `packages/sir/`.
- Production semantic findings, discovery, binding, and admission contracts in `apps/worker/`.
- Existing cases, graders, and capability coverage in `apps/evals/`.

Read only the resources relevant to the capability under consideration.

Verify current contracts and paths rather than relying on historical documentation.

## 2. Identify the capability

Determine the smallest meaningful capability that the evaluation should measure.

Establish:

- What the system must understand or accomplish.
- Why this capability matters.
- Which component is responsible for it.
- What constitutes correct and incorrect behaviour.
- Whether the current contracts can represent the expected result.
- Whether the existing grader can reliably assess it.

For semantic extraction, distinguish deterministic structural analysis, ontology selection, semantic discovery, evidence grounding, and canonical SIR admission.

Do not evaluate managed Codex on deterministic responsibilities unless testing the production integration explicitly.

If an intended semantic concept cannot be represented by the current ontology or extraction contract, record a capability gap rather than inventing a new representation.

### Ontology-driven evaluation

When evaluating semantic extraction, derive capabilities from the authoritative ontology rather than generating arbitrary source examples.

Use ontology competency questions as a starting point for defining measurable semantic capabilities.

Distinguish between:

| Evaluation target    | Question                                                             |
| -------------------- | -------------------------------------------------------------------- |
| Ontology correctness | Can the ontology represent the intended semantics consistently?      |
| Ontology selection   | Does the agent identify the applicable modules?                      |
| Ontology application | Does the agent correctly apply semantic concepts to source evidence? |
| Semantic binding     | Can the extracted findings be resolved and admitted into SIR?        |

Ontology correctness belongs primarily to deterministic ontology verification, including existing SHACL and competency-query checks.

Ontology application is a principal target of agentic semantic extraction evaluations.

Maintain a concise capability coverage matrix at `apps/evals/datasets/extraction/COVERAGE.md`, or its established equivalent.

Record capability identity, ontology references, evaluation target, tier, case references, and coverage status.

Do not create a second ontology catalogue.

## 3. Design evaluation cases

Propose a maximum of three new cases per approval batch.

Start with the smallest meaningful fixture. Introduce additional complexity only when required to measure a distinct capability or failure mode.

Prefer controlled fixture families that progressively extend an established capability.

Where applicable, consider:

| Case type             | Purpose                                                      |
| --------------------- | ------------------------------------------------------------ |
| Minimum functionality | Establish the simplest correct behaviour.                    |
| Negative              | Detect invented or unsupported conclusions.                  |
| Ambiguous             | Verify appropriate uncertainty.                              |
| Invariance            | Preserve semantics under irrelevant changes.                 |
| Directional           | Change expected semantics when meaningful behaviour changes. |
| Composition           | Combine previously established capabilities.                 |

Do not require every capability to have every case type.

For each proposed case, present:

| Field                   | Required information                                   |
| ----------------------- | ------------------------------------------------------ |
| Case                    | Stable, descriptive identifier                         |
| Objective               | One precise question the evaluation answers            |
| Capability              | Relevant ontology concepts and production contracts    |
| Fixture                 | Minimum source structure required                      |
| Required understanding  | Conclusions the system must reach                      |
| Incorrect understanding | Conclusions the system must avoid                      |
| Assessment              | How correctness will be measured                       |
| Scope                   | What the case does not measure                         |
| Classification          | Dataset partition, fixture family, and complexity tier |

Include a short source sketch when it helps the human understand the proposed fixture.

### Approval gate 1 — Evaluation design

Present the proposed cases to the human.

Obtain explicit approval before implementing fixtures or generating executable golden answers.

Stop after presenting the proposal.

Approval of the overall capability or dataset strategy does not constitute approval of individual cases.

## 4. Construct the fixture

Implement only approved evaluation designs.

Keep each fixture:

- Minimal.
- Realistic.
- Self-contained.
- Deterministically understandable.
- Independent of the evaluation implementation.
- Immutable or content-addressed.

Use the programming language and implementation pattern appropriate to the evaluated capability.

Follow repository engineering standards without introducing unrelated architectural complexity.

Do not add artificial comments, identifiers, or instructions that reveal the expected semantic conclusions.

Include ordinary comments or misleading names only when they are intentional parts of the evaluation design.

Verify relevant syntax, types, and source behaviour using appropriate offline checks.

Do not execute untrusted repository code.

Preserve the fixture's source identity before annotation.

## 5. Derive independent ground truth

Derive expected findings from the actual implemented source and authoritative semantic contracts.

Do not derive ground truth from the extraction system's output.

Separate the responsibilities of fixture authoring, annotation, and review.

Prefer a fresh annotation context that receives the approved objective, frozen source, and applicable contracts, but not the fixture author's proposed answers or the evaluated system's output.

If a fresh context is unavailable, perform a separate source-first annotation pass and disclose the limitation. Do not claim independent review when none occurred.

Classify expectations as:

| Expectation | Meaning                                                |
| ----------- | ------------------------------------------------------ |
| Required    | The finding must be present.                           |
| Forbidden   | The finding must not be present.                       |
| Optional    | The finding may legitimately be present.               |
| Unresolved  | The evidence does not justify a definitive conclusion. |

For every expectation:

- Use authoritative semantic concepts and identifiers.
- Establish the relevant source identity and scope.
- Record supporting evidence or the reason a claim is unsupported.
- Preserve meaningful relationships, conditions, and qualifiers.
- Define acceptable equivalent representations where necessary.
- Justify criticality.

Declare whether annotation is exhaustive or partial.

Do not classify unannotated findings as incorrect when the annotation is partial.

Record uncertainty explicitly rather than forcing a definitive answer.

## 6. Document the case

Every case must include a concise human-readable `README.md`.

Use the existing dataset directory and manifest conventions.

A typical case contains:

```text id="j0bh26"
case-id/
  README.md
  manifest.json
  ground-truth.json
  repository/
    ...
```

Keep drafts outside the active evaluation registry until approval.

The case README must contain:

### Objective

Explain the single capability being evaluated and why it matters.

### Fixture

Explain the relevant source behaviour.

### Expected understanding

| Finding | Expectation                                  | Source evidence and rationale |
| ------- | -------------------------------------------- | ----------------------------- |
| ...     | Required, forbidden, optional, or unresolved | ...                           |

### Evaluation scope

Explain what the case measures and does not measure.

### Failure interpretation

Explain what incorrect results establish and which conclusions cannot be drawn.

### Review

Record the fixture identity, annotation completeness, review status, and known limitations.

The executable ground truth and human-readable specification must agree.

The human must be able to understand the evaluation without inspecting its JSON representation.

## 7. Verify the measurement

Before registering a case, verify that the existing grader can distinguish correct from incorrect outputs.

Use deterministic, offline verification.

Construct a known-correct reference output using the production extraction contract.

Where applicable, verify that the grader responds correctly when:

- A required finding is removed.
- A forbidden finding is introduced.
- A relationship target or meaningful qualifier changes.
- Supporting evidence becomes invalid.
- A definitive claim is made without sufficient evidence.
- A finding is duplicated.
- Semantically unordered findings are reordered.

Select only mutations relevant to the case.

Verify both acceptance of correct understanding and rejection of incorrect understanding.

Reuse existing grader verification tests where they already establish the required behaviour.

Do not create a new grader for every case.

If the current grader cannot reliably assess the approved expectations, report the limitation and propose the smallest necessary improvement.

Do not weaken the expected behaviour to accommodate the grader or the current extraction model.

## 8. Review the evaluation case

Perform a separate review of the completed draft.

Where practical, use a reviewer that did not construct the fixture or author its annotations.

The reviewer must inspect the source and challenge the expectations rather than simply approve their explanation.

Verify:

- The case measures its stated capability.
- The source fixture is minimal and understandable.
- The expected findings follow from the source.
- The ontology and extraction contracts support the expectations.
- Required and forbidden findings are justified.
- Uncertainty and annotation completeness are correctly represented.
- The grader detects relevant incorrect outputs.
- The case does not reveal its answers to the evaluated system.

Resolve material disagreements before proceeding.

Present the human with:

1. The source fixture or relevant source excerpt.
2. The expected semantic conclusions and their evidence.
3. The forbidden and unresolved conclusions.
4. Offline grader verification results.
5. Review findings and outstanding limitations.

### Approval gate 2 — Ground truth

Obtain explicit human approval of the implemented fixture and its expected semantics.

Stop after presenting the review.

Do not register an unapproved case in the active evaluation dataset.

## 9. Register and freeze

After approval:

- Register the case using the existing dataset contracts.
- Record its fixture family and dataset classification.
- Preserve the approved fixture and ground-truth identities.
- Update the capability coverage matrix.
- Validate the registry.
- Verify that the case is discoverable under its intended profile.

For Narys, use applicable offline commands:

```bash id="4r9bvb"
pnpm eval:validate
pnpm eval:list
pnpm eval:smoke --case CASE_ID --dry-run
```

Use the profile that applies to the case.

Run `pnpm eval:self-test` when evaluation implementation changes require infrastructure verification.

Do not initiate live extraction.

Report the registered case, its capability, approved expectations, verification results, and remaining limitations.

## 10. Preserve dataset integrity

Follow the repository's dataset partitioning methodology.

| Classification    | Rule                                                         |
| ----------------- | ------------------------------------------------------------ |
| Development       | May be inspected and used for system improvement.            |
| Validation        | Use independent fixture families for candidate selection.    |
| Regression        | Protect established behaviour and resolved failures.         |
| Protected holdout | Reserve independent cases for restricted release assessment. |

Regression is an engineering classification, not independent evidence of generalization.

Keep related implementations, revisions, renamed variants, and metamorphic transformations within the same independent data partition.

Do not promote a development-derived case into validation or protected holdout.

Do not access or create protected holdout cases during ordinary development.

Protected holdout construction requires a separate authorized workflow with appropriate access restrictions.

Never expose golden answers, grader logic, or evaluation annotations to the system under evaluation.

Do not invent unsupported manifest fields. If the current harness cannot express the required metadata or isolation, report the gap.

## Constraints

- Create no more than three cases per approved batch.
- Do not bypass either approval gate.
- Do not run live evaluations.
- Do not optimize the extraction skill or evaluated system.
- Do not modify ontology semantics or SIR contracts to make a case pass.
- Do not derive golden answers from unreviewed model outputs.
- Do not silently modify existing golden expectations.
- Do not introduce unnecessary infrastructure, scripts, or abstractions.
- Do not claim independent human review when review was performed by AI.
- Do not claim semantic accuracy before live evaluation.

## Completion criteria

An evaluation case is complete only when:

- Its capability and objective are explicit.
- The human has approved its design.
- Its source fixture and expected semantics are understandable.
- Its ground truth is evidence-backed and reviewed.
- Its grader has been verified offline.
- The human has approved the ground truth.
- Its dataset classification and fixture family are recorded.
- It is registered, validated, and reproducibly identifiable.
- Its limitations are documented.

The objective is to create a trustworthy measurement of intelligence, not to maximize the number of cases or their pass rate.
