# Preview line preparation group

## Objective

Can Codex group the two calls that prepare the first line of a text preview within their common body? This tests whether the group captures the related transformations with exact membership.

## Metadata

| Property                | Value                                                              |
| ----------------------- | ------------------------------------------------------------------ |
| Case ID                 | `software-preview-line-group`                                      |
| Capability ID           | `software-behavior-group`                                          |
| Complexity tier         | 3                                                                  |
| Evaluation target       | Ontology application in discovery mode                             |
| Ontology modules        | `software`                                                         |
| Competency questions    | CQ-042                                                             |
| Dataset partition       | Validation                                                         |
| Fixture family          | `preview-line-formatting`                                          |
| Case type               | Composition with a membership check                                |
| Annotation completeness | Partial                                                            |
| Source file SHA-256     | `54bd35b792e3ee3ae6ea252c72be4bfe2165b66f41586192e31e0e1f886ce573` |
| Fixture digest          | `aab83877771ec5f58459863e5b49c83c03056a09f0baee2849547cc03a8e8f9e` |
| Ground-truth digest     | `4fe7feb791be31df140edd1bb1f95eb7c60871619dd0c95c07469e866f198ad2` |
| Equivalence digest      | `de3771af206b0643bd0ff1092378e5911ce22f4b8d5cb51ad3a4ab4e6c1ee60e` |
| Review status           | Reviewed and approved at gate 2. Registered for discovery smoke.   |

## Source fixture

`previewLine` normalizes CRLF endings and takes the first line of the normalized text. The return statement then uses the prepared line to build a numbered preview. [Pinned `preview.ts`](repository/preview.ts)

```ts
export function previewLine(text: string, lineNumber: number): string {
  const normalizedText = text.replace(/\r\n/g, '\n');
  const [firstLine = ''] = normalizedText.split('\n', 1);
  return `${lineNumber}: ${firstLine}`;
}
```

## Expected understanding

### Required findings

| ID                         | Expected finding                                                                                                                                  | Source evidence                                                                                                                                                             | Rationale                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `preview-line-preparation` | A behavior group in the `previewLine` body at `1:71–5:1` has exactly two invocation members, `replace` at `2:26–2:52` and `split` at `3:28–3:56`. | The `replace` assignment feeds the `split` call at [lines 2–3](repository/preview.ts#L2-L3). The final return uses the prepared line at [line 4](repository/preview.ts#L4). | The two calls prepare the first line. The final return uses that result for display formatting and falls outside the preparation group. |

The body can use the typed region at lines 1–5. Either member can use its invocation line. The required evidence can use lines 2–3 together or separately. Column citations can use the full assignment at `2:3–2:53` and either the full second statement at `3:3–3:57` or the exact `split` call at `3:28–3:56`. The assignment grounds the link through `normalizedText`. [Coordinate equivalents](reviewed-equivalents.json)

## Evaluation scope

| In scope                                                                                                          | Out of scope                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The body region, the exact unordered pair of invocation members, and reviewed evidence of both preparation steps. | The group label, other useful groupings, source order reconstruction, and runtime rendering. A separate broader group can remain unreviewed under partial annotation. |

## Failure interpretation

| Observed failure                                                                      | What it establishes                                                                                                          |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| No qualifying preparation group in the callable body                                  | The answer can omit the group, use another region, or use an unlisted citation encoding.                                     |
| The only proposed preparation group omits one invocation or includes the final return | The answer misses the exact member set. A separate broader summary can coexist with the required group.                      |
| Evidence covers only one transformation                                               | The answer misses reviewed evidence for both calls. The two exact invocation spans also omit the assignment that links them. |

## Grader verification

| Verification                                                | Expected outcome                               | Actual outcome     |
| ----------------------------------------------------------- | ---------------------------------------------- | ------------------ |
| Exact two-member group with combined evidence               | Pass                                           | Passed             |
| Same two members in reverse order with split line citations | Pass                                           | Passed             |
| Compact citations to the assignment and split invocation    | Pass                                           | Passed             |
| One invocation omitted or the final return added            | Required finding fails                         | Failed as expected |
| Both invocations cited with the assignment omitted          | Evidence support fails                         | Failed as expected |
| The required group appears alongside a broader group        | Pass and count the broader group as unreviewed | Passed             |

All 21 direct grader probes produced the expected result. The reference finding bound to a `BehaviorGroup` in the production binder.

## Review

| Property              | Value                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design approval       | Gate 1 approved. [Case design](../../../../drafts/extraction/validation/foundational-software.md#software-preview-line-group)                                                         |
| Annotation method     | Separate source-first annotation using the frozen fixture and behavior group, region, and call-site contracts.                                                                        |
| Review method         | A separate AI reviewer derived the findings from frozen source before checking the golden answers and coordinate equivalents.                                                         |
| Ground-truth approval | The human approved the frozen fixture and golden answer at gate 2.                                                                                                                    |
| Known limitations     | The score uses the typed region, unordered membership, and reviewed coordinates. A sufficient citation with an unlisted range can miss the match. Claim basis and prose are ungraded. |

## Executable specification

- [Case manifest](manifest.json)
- [Golden expectations](ground-truth.json)
- [Coordinate equivalents](reviewed-equivalents.json)
- [Source fixture](repository/)
