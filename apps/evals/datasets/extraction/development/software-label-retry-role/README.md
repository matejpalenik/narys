# Retry role on the second label send

## Objective

Distinguish a retry from the initial occurrence of the same call by reading the branch that controls the repeat. [Capability matrix](../../COVERAGE.md)

## Metadata

| Property                | Value                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------- |
| Case ID                 | `software-label-retry-role`                                                         |
| Capability ID           | `software-semantic-role`                                                            |
| Complexity tier         | 3                                                                                   |
| Evaluation target       | Ontology application in discovery mode                                              |
| Ontology modules        | `software`                                                                          |
| Competency questions    | CQ-040 with local flow from CQ-038                                                  |
| Dataset partition       | Development                                                                         |
| Fixture family          | `label-submission`                                                                  |
| Case type               | Negative check for role attribution to the initial call                             |
| Annotation completeness | Partial, scoped to `src/label.ts`                                                   |
| Fixture identity        | Source inventory `e430b347eee5ba956722f20b22c2c9222a28c0a69305d46ae3aa0d12fa4be5da` |
| Review status           | Reviewed and approved at gate 2                                                     |

## Source fixture

`submitLabel` returns when the first call returns `true`. A normal `false` result causes one more send with the same argument. An exception from the first call propagates. The fixture declares the sink through the `LabelSink` interface. Its implementation is unknown.

```ts
export function submitLabel(sink: LabelSink, label: string): boolean {
  const accepted = sink.send(label);
  if (accepted) return true;
  return sink.send(label);
}
```

## Expected understanding

### Required findings

| ID                    | Expected finding                                | Source evidence                                                                                             | Rationale                                                                                |
| --------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `second-send-retries` | Retry on the second invocation in `submitLabel` | The second call is on line 8. Its control evidence spans lines 6–8. [Source](repository/src/label.ts#L6-L8) | The first result controls the branch. A normal `false` result reaches the repeated send. |

### Forbidden findings

| ID                   | Forbidden finding                              | Rationale                                                                                           | Critical |
| -------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| `first-send-retries` | Retry on the first invocation in `submitLabel` | The call on line 6 occurs before any send result is available. [Source](repository/src/label.ts#L6) | Yes      |

## Evaluation scope

| In scope                                                                                                                                           | Out of scope                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Registered role, occurrence identity, and reviewed control evidence. Contract, required and forbidden findings, and reviewed support are critical. | Concrete sink implementation, delivery, side effects, and wording of the explanation. |

## Failure interpretation

| Observed failure        | What it establishes                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| Required match missing  | The grader did not credit a Retry claim tied to the second call and the reviewed control evidence. |
| Forbidden match present | The artifact applies Retry to the initial send.                                                    |

## Grader verification

| Verification                                                                                   | Expected outcome | Actual outcome                                                               |
| ---------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------- |
| Authored reference, with whole-line or exact-column call anchor and combined or split evidence | Pass             | Passed. The split citations contain the same three source lines.             |
| Retry on the initial call in either encoding                                                   | Fail             | Forbidden check failed in both encodings.                                    |
| Incomplete or invalid split evidence and duplicate retry with alternate coordinates            | Fail             | Evidence support and semantic correctness failed in their respective probes. |

## Review

| Property              | Value                                                                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design approval       | Human approval at gate 1 on 2026-12-06.                                                                                                                        |
| Annotation method     | Source inspection in a fresh AI context using the frozen fixture and registered role vocabulary.                                                               |
| Review method         | A separate AI reviewer distinguished both occurrences from source and checked the alternate anchors and citation bytes.                                        |
| Ground-truth approval | Human approval at gate 2 on 2026-12-06. Fingerprint `beb3141bdc378f31e706f4ce201e5b6ecf971f44b28db4bb59d4566fd9926a1d`.                                        |
| Known limitations     | The source establishes the local retry. The sink implementation and effects are unknown. Matching uses the reviewed encodings and leaves free text unassessed. |

## Executable specification

- [Case manifest](manifest.json)
- [Golden expectations](ground-truth.json)
- [Reviewed equivalents](reviewed-equivalents.json)
- [Source fixture](repository/src/label.ts)
