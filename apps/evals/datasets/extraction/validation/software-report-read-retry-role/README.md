# Report read retry

## Objective

Can Codex identify a callback invocation as Retry when a specific exception from the initial invocation controls whether it occurs? This tests whether role attribution distinguishes two calls to the same callback.

## Metadata

| Property                | Value                                                              |
| ----------------------- | ------------------------------------------------------------------ |
| Case ID                 | `software-report-read-retry-role`                                  |
| Capability ID           | `software-semantic-role`                                           |
| Complexity tier         | 3                                                                  |
| Evaluation target       | Ontology application in discovery mode                             |
| Ontology modules        | `software`                                                         |
| Competency questions    | CQ-040, with local control evidence from CQ-038 and CQ-039         |
| Dataset partition       | Validation                                                         |
| Fixture family          | `transient-report-read`                                            |
| Case type               | Negative check for role attribution to the initial call            |
| Annotation completeness | Partial                                                            |
| Source file SHA-256     | `240cdb1bd4a67e813f17b01966cf287a65a410b8b287d9a5db581928e747a990` |
| Fixture digest          | `9c66605f341b22f6c25cf8676374c1ae53f0d47744206f6b09970a85e9987bb3` |
| Ground-truth digest     | `030ea94cb06308d1d01f80c33925e8ed151989d0e283cd6217ec583414e78ab8` |
| Equivalence digest      | `4c0a2b9cb2847e9bab873c4a3bbdbe78ca67edae49a895ee950459f534eb7158` |
| Review status           | Reviewed and approved at gate 2. Registered for discovery smoke.   |

## Source fixture

`loadReport` invokes its `read` callback in the `try` block. In `catch`, an `instanceof TemporaryReadError` check controls the second call. The other branch rethrows the original exception. An exception raised by the second call propagates to the caller. [Pinned `report.ts`](repository/report.ts)

```ts
export class TemporaryReadError extends Error {}

export function loadReport(read: () => string): string {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof TemporaryReadError)) {
      throw error;
    }
    return read();
  }
}
```

## Expected understanding

### Required findings

| ID                  | Expected finding                                            | Source evidence                                                                                                              | Rationale                                                                                          |
| ------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `second-read-retry` | Retry applies to the catch-block `read()` at `10:12–10:17`. | The `try` invocation, exception check and rethrow, and catch invocation appear at [lines 4–11](repository/report.ts#L4-L11). | The second call repeats the initial attempt only after the caught exception passes the type check. |

### Forbidden findings

| ID                   | Forbidden finding                                       | Rationale                                                                                                 | Critical                                                                          |
| -------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `initial-read-retry` | Retry applies to the try-block `read()` at `5:12–5:17`. | The first attempt runs before the catch block observes a failure. [Lines 4–5](repository/report.ts#L4-L5) | Yes. The case measures the distinction between the initial attempt and the retry. |

Either enclosing line can identify its exact `read()` invocation. The required evidence can use lines 5–10, lines 4–11, the exact `try` statement at `4:3–11:3`, or three citations to lines 4–5, 6–9, and 10–11. For findings that cite this fixture, the forbidden check matches the role and initial call without a prescribed citation set. [Coordinate equivalents](reviewed-equivalents.json)

## Evaluation scope

| In scope                                                                                                                                              | Out of scope                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Retry attribution to the second invocation, the prohibited attribution to the first, and evidence for the first attempt, exception branch, and retry. | The callback implementation, concrete call target, actual file operations, exception frequency, and a complete workflow. Free-text descriptions of exception behavior and other findings are unassessed. |

## Failure interpretation

| Observed failure                                          | What it establishes                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| No qualifying Retry finding on the catch-block invocation | The answer can omit the role, select the wrong invocation, or use an unlisted citation encoding. |
| Evidence omits the exception check                        | The answer misses reviewed support for the retry condition.                                      |
| Retry on the try-block invocation                         | The answer assigns the repeat-attempt role to an initial attempt.                                |

## Grader verification

| Verification                                               | Expected outcome        | Actual outcome     |
| ---------------------------------------------------------- | ----------------------- | ------------------ |
| Catch-block Retry with the complete reviewed evidence      | Pass                    | Passed             |
| Both invocations cited with the exception branch omitted   | Evidence support fails  | Failed as expected |
| Try-block Retry added using the initial call’s line anchor | Forbidden finding fails | Failed as expected |

All 13 direct grader probes produced the expected result. The reference finding bound to a `SemanticRoleClaim` in the production binder.

## Review

| Property              | Value                                                                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design approval       | Gate 1 approved. [Case design](../../../../drafts/extraction/validation/foundational-software.md#software-report-read-retry-role)                                                                                       |
| Annotation method     | Separate source-first annotation using the frozen fixture and registered role and call-site contracts.                                                                                                                  |
| Review method         | A separate AI reviewer derived the findings from frozen source before checking the golden answers and coordinate equivalents.                                                                                           |
| Ground-truth approval | The human approved the frozen fixture and golden answer at gate 2.                                                                                                                                                      |
| Known limitations     | The callback’s concrete target is unresolved. The score uses the typed role, invocation, and reviewed coordinates. A sufficient citation with an unlisted range can miss the match. Claim basis and prose are ungraded. |

## Executable specification

- [Case manifest](manifest.json)
- [Golden expectations](ground-truth.json)
- [Coordinate equivalents](reviewed-equivalents.json)
- [Source fixture](repository/)
