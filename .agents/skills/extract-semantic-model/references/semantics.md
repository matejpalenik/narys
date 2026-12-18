# Evidence for semantic findings

## Architecture and capabilities

Describe the system's purpose using source-backed evidence. Establish logical responsibility boundaries through the implementation they own or participate in. Use varied evidence across files when a responsibility spans several modules. Distinguish structural ownership from contribution across boundaries.

For each responsibility, propose the smallest coherent group you can explain. Give each member an exact anchor. In the finding's evidence, cite the relevant implementation of each member or the direct call that connects it to the group. Mark a shared implementation as a participant when ownership is unclear. Leave disconnected scopes separate. Directory names and similar symbols alone cannot establish membership.

Express a capability through the operation it offers, where it is exposed, and the existing callables that implement it. Identify its actual entries, inputs, and outcomes where visible.

Keep the entry distinct from a helper it invokes. Cite the exposed contract separately for each proposed input or outcome. A local parameter, an attempted write or a possible return alone cannot establish the public contract or a committed change. Keep purpose and responsibility names as interpretations. Record uncertainty when the evidence leaves alternatives open.

## Implementation meaning

A behavior group gives one purpose to related occurrences in one executable region. Choose the smallest set of occurrences that directly perform that purpose. Cite the enclosing region and each member. Cite prerequisites and branch conditions as evidence when they only determine whether a member runs. For example, several initializations can prepare one collection for processing.

A semantic interpretation explains the role of an existing source occurrence or finding. Cite the occurrence and the source that establishes its meaning. For example, a loop can drain pending entries when its body consumes each entry and its condition checks that work remains. Prioritize interpretations that help the reader follow how the software works.

## Workflows

Choose a concrete software objective, one or more entry occurrences, and the software that participates in achieving it. Give separate step identifiers to distinct occurrences of the same callable. Establish each progression through its own witness and preserve relevant conditions. Steps can branch, repeat, fail, proceed asynchronously, or lead to different outcomes.

A step's `occurrence` and optional `outcome` use a citation with `path`, `range`, and an optional `excerpt`. This object is a valid `occurrence`.

```json
{ "path": "src/processing.ts", "range": { "kind": "lines", "startLine": 8, "endLine": 8 } }
```

Use a typed anchor with `kind` and optional `qualifiedSymbol` for a source `participant.anchor` and for a local or invocation `progression.witness`.

For invocation, cite the caller's exact call site and the source establishing the target. For a request, trace the client operation, route selection and handler. For local control flow, show the progression through the relevant source construct. Cite the source implementing an effect where the step has a supported outcome.

For a queued handoff, cite the producer that writes or schedules work, the actual mediator, the consumer's selective claim, and the dispatch that uses the claimed data. Compare the work identity and any discriminator on both sides. Preserve due dates, state predicates, leases, event or channel selectors, and other source-defined eligibility rules when relevant. Independent users of a shared resource support their own findings. A handoff needs evidence that one side produces work the other can actually claim and dispatch.

When a step persists a result and returns, trace the next execution that can use it. Cite the write that makes the work eligible again, the later claim or reception of the same work and state, and the dispatch that consumes it. Use a qualified handoff even when both executions use the same worker. Use local progression only when the source connects the steps within one execution.

When a saved phase selects a branch, cite the exact produced state value as the work evidence. Anchor the receiving step where that branch consumes the saved value or prepares the next one. Use columns to disambiguate alternative results on a shared line.

## Applicability and limitations

Cite source evidence for each ontology applicability claim. Distinguish explicit source behavior from interpretations supported by several records. A static workflow describes possible behavior under its conditions. Keep unresolved targets and handoffs as limitations scoped to the affected path or behavior.
