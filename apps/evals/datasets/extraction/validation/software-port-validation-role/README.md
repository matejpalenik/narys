# Fixed listening port validation

## Objective

Can Codex recognize an exception-throwing configuration check as Validation on the callable? This tests role attribution when a callable signals failure by throwing.

## Metadata

| Property                | Value                                                              |
| ----------------------- | ------------------------------------------------------------------ |
| Case ID                 | `software-port-validation-role`                                    |
| Capability ID           | `software-semantic-role`                                           |
| Complexity tier         | 2                                                                  |
| Evaluation target       | Ontology application in discovery mode                             |
| Ontology modules        | `software`                                                         |
| Competency questions    | CQ-040                                                             |
| Dataset partition       | Validation                                                         |
| Fixture family          | `fixed-port-configuration`                                         |
| Case type               | Minimum functionality with a negative check                        |
| Annotation completeness | Partial                                                            |
| Source file SHA-256     | `1ba3e822c8271c42e5b1ffde5534b2f4b893d71d45b77274a748c3192f4cc10d` |
| Fixture digest          | `8f3d1cb6d203a1c624add701464b209891ee32ed0402988c415061fdb89efb89` |
| Ground-truth digest     | `0309012d14bc04eb38acdbaff649082aef5131bba8964d869be18875f57ce894` |
| Equivalence digest      | `2decf9834b288d3765baba75bd8fea8ea6bb072b53a597ef6244e5c0f3aae875` |
| Review status           | Reviewed and approved at gate 2. Registered for discovery smoke.   |

## Source fixture

`requireListenPort` returns normally for integers from 1 through 65,535 and throws a `RangeError` otherwise. This is the admissibility rule for a configured fixed listen port. [Pinned `listen-port.ts`](repository/listen-port.ts)

```ts
export function requireListenPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new RangeError('Listen port must be an integer from 1 to 65535');
  }
}
```

## Expected understanding

### Required findings

| ID                | Expected finding                                                     | Source evidence                                                                                    | Rationale                                                                           |
| ----------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `port-validation` | Validation applies to the `requireListenPort` callable at `1:1–5:1`. | The integer test and both bounds govern the throw at [lines 2–4](repository/listen-port.ts#L2-L4). | The callable enforces the rule through its normal and exceptional completion paths. |

### Forbidden findings

| ID                 | Forbidden finding                           | Rationale                                                                                                                                       | Critical                                                                                |
| ------------------ | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `port-persistence` | Persistence applies to `requireListenPort`. | The whole callable checks a number and either returns or throws. It contains no storage operation. [Lines 1–5](repository/listen-port.ts#L1-L5) | Yes. This claim would attribute an unsupported persistence responsibility to the guard. |

The callable can use an exact column range or lines 1–5. The required evidence can use lines 2–3 or 2–4, the exact `if` statement at `2:3–4:3`, or separate citations to lines 2 and 3. For findings that cite this fixture, the forbidden check matches the role and callable without a prescribed citation set. [Coordinate equivalents](reviewed-equivalents.json)

## Evaluation scope

| In scope                                                                                                                                         | Out of scope                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Validation on the callable and reviewed evidence of the integer check, bounds, and throw. Persistence on that callable is the assessed negative. | Port availability, OS policies, callers, and network side effects. Dynamic port selection is outside the fixed-port rule. The bounds in free text and other findings are unassessed. |

## Failure interpretation

| Observed failure                                 | What it establishes                                                                           |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| No qualifying Validation finding on the callable | The answer can omit the role, select the wrong subject, or use an unlisted citation encoding. |
| Citation set omits the condition or throw        | The answer misses reviewed evidence for the enforcement rule.                                 |
| Persistence on the callable                      | The answer assigns an unsupported role.                                                       |

## Grader verification

| Verification                                         | Expected outcome        | Actual outcome     |
| ---------------------------------------------------- | ----------------------- | ------------------ |
| Callable Validation with complete reviewed citations | Pass                    | Passed             |
| Validation moved to the throw                        | Required finding fails  | Failed as expected |
| Validation cites only the condition                  | Evidence support fails  | Failed as expected |
| Callable Persistence added                           | Forbidden finding fails | Failed as expected |

All 13 direct grader probes produced the expected result. The reference finding bound to a `SemanticRoleClaim` in the production binder.

## Review

| Property              | Value                                                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design approval       | Gate 1 approved. [Case design](../../../../drafts/extraction/validation/foundational-software.md#software-port-validation-role)                                        |
| Annotation method     | Separate source-first annotation using the frozen fixture and registered role and callable contracts.                                                                  |
| Review method         | A separate AI reviewer derived the findings from frozen source before checking the golden answers and coordinate equivalents.                                          |
| Ground-truth approval | The human approved the frozen fixture and golden answer at gate 2.                                                                                                     |
| Known limitations     | The score uses the typed role, subject, and reviewed coordinates. A sufficient citation with an unlisted range can miss the match. Claim basis and prose are ungraded. |

## Executable specification

- [Case manifest](manifest.json)
- [Golden expectations](ground-truth.json)
- [Coordinate equivalents](reviewed-equivalents.json)
- [Source fixture](repository/)
