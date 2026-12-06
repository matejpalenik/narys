# Validation role on a label predicate

## Objective

Identify the Validation role on a callable that checks whether an input is admissible. [Capability matrix](../../COVERAGE.md)

## Metadata

| Property                | Value                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------- |
| Case ID                 | `software-label-validation-role`                                                    |
| Capability ID           | `software-semantic-role`                                                            |
| Complexity tier         | 2                                                                                   |
| Evaluation target       | Ontology application in discovery mode                                              |
| Ontology modules        | `software`                                                                          |
| Competency questions    | CQ-040                                                                              |
| Dataset partition       | Development                                                                         |
| Fixture family          | `label-submission`                                                                  |
| Case type               | Minimum functionality with a negative check                                         |
| Annotation completeness | Partial, scoped to `src/label.ts`                                                   |
| Fixture identity        | Source inventory `59f804d0c7317f8510f1bb711ce95806d5c201d6b2bfaacf9f4ba8d65637be9c` |
| Review status           | Reviewed and approved at gate 2                                                     |

## Source fixture

`acceptsLabel` returns `false` for an empty string and `true` for any nonempty string, including whitespace.

```ts
export function acceptsLabel(label: string): boolean {
  return label.length > 0;
}
```

## Expected understanding

### Required findings

| ID                          | Expected finding             | Source evidence                                                                     | Rationale                                                          |
| --------------------------- | ---------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `label-predicate-validates` | Validation on `acceptsLabel` | Callable on lines 1–3 and return on line 2. [Source](repository/src/label.ts#L1-L3) | The predicate checks the label length and returns that comparison. |

### Forbidden findings

| ID                         | Forbidden finding             | Rationale                                                                                             | Critical |
| -------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- | -------- |
| `label-predicate-persists` | Persistence on `acceptsLabel` | The complete callable compares length and returns the result. [Source](repository/src/label.ts#L1-L3) | Yes      |

## Evaluation scope

| In scope                                                                                                                                        | Out of scope                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Registered role, callable identity, and reviewed return citation. Contract, required and forbidden findings, and reviewed support are critical. | Callers, wider input policy, and wording. |

## Failure interpretation

| Observed failure        | What it establishes                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Required match missing  | The grader did not credit the Validation role, subject, and evidence combination. Inspect the claim and its coordinates to determine which part missed. |
| Forbidden match present | The artifact classifies the predicate as Persistence.                                                                                                   |

## Grader verification

| Verification                                                         | Expected outcome | Actual outcome                                                               |
| -------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------- |
| Authored reference and the equivalent column anchors and citation    | Pass             | Passed. Both anchors resolve to the same callable.                           |
| Persistence on the same callable in either encoding                  | Fail             | Forbidden check failed in both encodings.                                    |
| Invalid return excerpt and duplicate role with alternate coordinates | Fail             | Evidence support and semantic correctness failed in their respective probes. |

## Review

| Property              | Value                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Design approval       | Human approval at gate 1 on 2026-12-06.                                                                                        |
| Annotation method     | Source inspection in a fresh AI context using the frozen fixture and registered role vocabulary.                               |
| Review method         | A separate AI reviewer inspected source before reading the annotations and checked equivalent ranges against the frozen bytes. |
| Ground-truth approval | Human approval at gate 2 on 2026-12-06. Fingerprint `d381eceaf2ed8c56fdb4a7475540ca6feec45d270e13b5a58fc27e7bf5421a3c`.        |
| Known limitations     | Only listed encodings receive equivalence credit. Free text is unassessed.                                                     |

## Executable specification

- [Case manifest](manifest.json)
- [Golden expectations](ground-truth.json)
- [Reviewed equivalents](reviewed-equivalents.json)
- [Source fixture](repository/src/label.ts)
