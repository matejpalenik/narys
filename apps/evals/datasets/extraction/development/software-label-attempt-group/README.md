# Behavior group for the label send attempts

## Objective

Group the initial send and its conditional retry within their common source region. [Capability matrix](../../COVERAGE.md)

## Metadata

| Property                | Value                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------- |
| Case ID                 | `software-label-attempt-group`                                                      |
| Capability ID           | `software-behavior-group`                                                           |
| Complexity tier         | 3                                                                                   |
| Evaluation target       | Ontology application in discovery mode                                              |
| Ontology modules        | `software`                                                                          |
| Competency questions    | CQ-042                                                                              |
| Dataset partition       | Development                                                                         |
| Fixture family          | `label-submission`                                                                  |
| Case type               | Composition with a negative scope check                                             |
| Annotation completeness | Partial, scoped to `src/label.ts`                                                   |
| Fixture identity        | Source inventory `1041bc2485ea56247651b4a4f2da95a51ac1763dfcc55e0067b546ac70d4b996` |
| Review status           | Reviewed and approved at gate 2                                                     |

## Source fixture

`submitLabel` returns before making either call when the label is empty. The two send occurrences share the nonempty-label submission objective.

```ts
export function submitLabel(sink: LabelSink, label: string): boolean {
  if (label.length === 0) {
    return false;
  }
  const accepted = sink.send(label);
  if (accepted) return true;
  return sink.send(label);
}
```

## Expected understanding

### Required findings

| ID                          | Expected finding                                                           | Source evidence                                                                                                                             | Rationale                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `two-send-attempts-in-body` | A group in the `submitLabel` body with exactly both invocation occurrences | The body is on lines 5–12 and the calls are on lines 9 and 11. Reviewed support covers lines 6–11. [Source](repository/src/label.ts#L5-L12) | The two distinct calls attempt the same action. The eligibility test gates both calls and has a separate purpose. |

### Forbidden findings

| ID                                    | Forbidden finding                                                        | Rationale                                                                                                                 | Critical |
| ------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | -------- |
| `send-attempts-in-empty-label-branch` | A group with those members scoped to the empty-label block at `6:27–8:3` | The block returns before either call. The exact columns identify the branch body. [Source](repository/src/label.ts#L6-L8) | Yes      |

## Evaluation scope

| In scope                                                                                                                                         | Out of scope                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Existing region, exact unordered member set, and reviewed support. Contract, required and forbidden findings, and reviewed support are critical. | Other summaries, group wording, sink implementation, and runtime delivery. |

## Failure interpretation

| Observed failure        | What it establishes                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Required match missing  | The artifact did not earn credit for the reviewed region, member set, and source evidence combination.                                               |
| Forbidden match present | The artifact places both calls inside the empty-label branch. The binding probe also withheld this group because its members are outside the region. |

## Grader verification

| Verification                                                                    | Expected outcome | Actual outcome                                                               |
| ------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------- |
| Authored reference with either reviewed encoding and either member order        | Pass             | Passed. Exact-column anchors bind to the same body and calls.                |
| Missing or substituted member, or grouping both calls in the empty-label branch | Fail             | The required or forbidden check failed for the respective mutation.          |
| Invalid evidence and duplicate group with alternate coordinates                 | Fail             | Evidence support and semantic correctness failed in their respective probes. |

## Review

| Property              | Value                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Design approval       | Human approval at gate 1 on 2026-12-06.                                                                                                                                        |
| Annotation method     | Source inspection in a fresh AI context using the frozen fixture and group constraints.                                                                                        |
| Review method         | A separate AI reviewer inspected the source structure and checked every reviewed region, member, and supporting range.                                                         |
| Ground-truth approval | Human approval at gate 2 on 2026-12-06. Fingerprint `cf8b835b76dd9bb0d3118553dac04e181418bc97d47d45ff18aa2f47af596fb9`.                                                        |
| Known limitations     | The forbidden branch anchor requires exact columns because the decision and branch span the same lines. The score covers reviewed encodings and leaves group prose unassessed. |

## Executable specification

- [Case manifest](manifest.json)
- [Golden expectations](ground-truth.json)
- [Reviewed equivalents](reviewed-equivalents.json)
- [Source fixture](repository/src/label.ts)
