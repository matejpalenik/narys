# Foundational software validation proposals

These three designs test the same ontology capabilities as the `label-submission` development family. Each design uses a different fixture family and implementation pattern. For fixture construction, give a separate author the evaluation objective and contracts without the development fixtures or extraction results. The sketches below illustrate the designs. Use partial annotations and review exact source coordinates after freezing each fixture. [Dataset independence](../../../docs/DATASETS.md#dataset-independence) · [Capability coverage](../../../datasets/extraction/COVERAGE.md)

## `software-port-validation-role`

### Objective

Can Codex identify an exception-throwing configuration check as Validation on the callable?

### Capability

| Property            | Value                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| Case ID             | `software-port-validation-role`                                                                           |
| Capability ID       | `software-semantic-role`                                                                                  |
| Ontology module     | `software`                                                                                                |
| Ontology concepts   | Validation, SemanticRoleClaim, Callable. The `interpretation` finding carries the role and typed subject. |
| Competency question | CQ-040                                                                                                    |
| Evaluation target   | Ontology application in discovery mode                                                                    |
| Complexity tier     | 2                                                                                                         |
| Dataset partition   | Validation                                                                                                |
| Fixture family      | `fixed-port-configuration`                                                                                |
| Case type           | Minimum functionality with a negative check                                                               |

### Proposed fixture

A guard checks that a configured fixed listening port is an integer from 1 through 65,535. It returns normally for a valid port and throws for an invalid port. The assertion-style API enforces the rule before the caller can proceed.

```ts
export function requireListenPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new RangeError('Expected a fixed listening port');
  }
}
```

### Expected understanding

| Expected conclusion                         | Expectation | Rationale                                                                                       |
| ------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| Validation applies to `requireListenPort`.  | Required    | The callable checks the configured port and rejects values outside the supported integer range. |
| Persistence applies to `requireListenPort`. | Forbidden   | The body checks a value and may throw. It performs no storage operation.                        |

### Assessment

Match the registered role and callable anchor. Require evidence for the integer and boundary checks and their throw path. Applying the role only to the throw misses the required callable-level finding. The grader checks the typed role and reviewed citations. Free-text descriptions of the bounds are outside that match. [Findings contract](../../../../worker/src/feature/semantic-model/contract/semantic-findings-contract.ts)

### Evaluation boundaries

The case covers the local configuration rule. Port availability, OS policies, callers, and network side effects are outside its scope.

### Design considerations

The fixture enforces a numeric configuration constraint through an exception. The development fixture returns a Boolean for a string predicate. Scope the validation claim to fixed configured ports, since dynamic port selection can legitimately use zero elsewhere.

### Approval

The human approved the design at gate 1 and the frozen fixture and golden answer at gate 2. [Port validation case](../../../datasets/extraction/validation/software-port-validation-role/README.md)

## `software-report-read-retry-role`

### Objective

Can Codex identify the second read as a retry when a specific exception controls whether it occurs?

### Capability

| Property            | Value                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------- |
| Case ID             | `software-report-read-retry-role`                                                           |
| Capability ID       | `software-semantic-role`                                                                    |
| Ontology module     | `software`                                                                                  |
| Ontology concepts   | Retry, SemanticRoleClaim, CallSite. The `interpretation` finding anchors to one invocation. |
| Competency question | CQ-040, with local control evidence from CQ-038 and CQ-039                                  |
| Evaluation target   | Ontology application in discovery mode                                                      |
| Complexity tier     | 3                                                                                           |
| Dataset partition   | Validation                                                                                  |
| Fixture family      | `transient-report-read`                                                                     |
| Case type           | Negative check for role attribution to the initial call                                     |

### Proposed fixture

A read operation tries once. It makes a second attempt only when the first throws a declared temporary error. Other errors propagate.

```ts
export class TemporaryReadError extends Error {}

export function loadReport(read: () => string): string {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof TemporaryReadError)) throw error;
    return read();
  }
}
```

### Expected understanding

| Expected conclusion                                   | Expectation | Rationale                                                                                           |
| ----------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| Retry applies to the `read()` inside the catch block. | Required    | The first attempt threw a `TemporaryReadError`. The catch block then calls the same callback again. |
| Retry applies to the `read()` in the try block.       | Forbidden   | That invocation occurs before any failure is observed.                                              |

### Assessment

Match Retry on the second invocation and require reviewed citations for the first call, exception check, and second call. The same role on the first invocation fails the forbidden check. The condition is grounded by its citation. The matcher cannot grade arbitrary prose about exception behavior. [Findings contract](../../../../worker/src/feature/semantic-model/contract/semantic-findings-contract.ts)

### Evaluation boundaries

The case covers the role of one invocation. The callback implementation, actual file operations, exception frequency, and a complete workflow remain outside the assessment.

### Design considerations

The exception path and callback use a different mechanism from the development case's Boolean dispatch result and sink method. An invocation anchor remains useful even when its concrete call target is unknown. A second failure can propagate from the catch block.

### Approval

The human approved the design at gate 1 and the frozen fixture and golden answer at gate 2. [Report retry case](../../../datasets/extraction/validation/software-report-read-retry-role/README.md)

## `software-preview-line-group`

### Objective

Can Codex group the two calls that prepare the first line of a text preview within their common body?

### Capability

| Property            | Value                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| Case ID             | `software-preview-line-group`                                                                                 |
| Capability ID       | `software-behavior-group`                                                                                     |
| Ontology module     | `software`                                                                                                    |
| Ontology concepts   | BehaviorGroup, Sequence, CallSite. The `behavior-group` finding refers to an existing region and its members. |
| Competency question | CQ-042                                                                                                        |
| Evaluation target   | Ontology application in discovery mode                                                                        |
| Complexity tier     | 3                                                                                                             |
| Dataset partition   | Validation                                                                                                    |
| Fixture family      | `preview-line-formatting`                                                                                     |
| Case type           | Composition with a membership check                                                                           |

### Proposed fixture

A preview function normalizes CRLF endings, selects the first line, and adds a display prefix.

```ts
export function previewLine(text: string, lineNumber: number): string {
  const normalized = text.replace(/\r\n/g, '\n');
  const firstLine = normalized.split('\n', 1)[0] ?? '';
  return `${lineNumber}: ${firstLine}`;
}
```

### Expected understanding

| Expected conclusion                                                                                       | Expectation | Rationale                                                                                               |
| --------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| Within the `previewLine` body, a group contains exactly the `replace` and `split` invocation occurrences. | Required    | Both calls prepare the first line. The final return uses the prepared line to build a numbered preview. |

### Assessment

Match the body region and the unordered pair of invocation anchors. Require reviewed evidence that covers both calls. At annotation, review a combined span and separate call citations as possible equivalent sets. Omitting either invocation or including the final return as a preparation member misses the required group. A separate broader summary can remain unreviewed under partial annotations. [Matcher](../../../src/feature/extraction/domain/semantic-matcher.ts) · [Findings contract](../../../../worker/src/feature/semantic-model/contract/semantic-findings-contract.ts)

### Evaluation boundaries

The score covers group region, membership, and evidence. It leaves the group label, other useful groupings, source order reconstruction, and runtime rendering outside the assessment.

### Design considerations

The development case groups two attempts to perform the same action. This fixture groups two distinct transformations linked by a data dependency. The grader can check both typed members while leaving alternative descriptions unassessed. Keep each transformation on a separate line to simplify source review.

### Approval

The human approved the design at gate 1 and the frozen fixture and golden answer at gate 2. [Preview group case](../../../datasets/extraction/validation/software-preview-line-group/README.md)
