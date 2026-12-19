# Qualification of incremental graph verification

Freeze before implementation on `99d8209a251bdf06abb534149db9aee4645cd51e`. Stay in the isolated private [export split](../export-split/PLAN.md) scope. No grants, policy changes, alias, external models, production changes or public admission. Retain the full verifier independently.

## Hypothesis and rejection

The closed deterministic TypeScript profile permits reuse of verified body partitions after edits. Reproduce the expected compact roots from the pinned input in separate scratch. Verify new blocks, complete affected bodies, boundary dependencies and the global declaration graph. Reuse requires a successful prior check in the same live authorized generation. Fall back to the full check for an unqualified boundary. Keep exact public ID derivation and full canonical export separate. Changes in policy, unsupported input, lost access, cancellation, corrupt data or stale proofs must never authorize reuse. Test changes to boundaries, deletion, missing and corrupt data, and stale or fabricated results.

Reject this approach if either historical edit still enumerates every graph record or performs an unreported whole-graph pass in preparation, verification or indexing. Count record visits, files, span, schema, provenance, ontology and index work, reads and scratch explicitly. Identify any remaining global passes. A reused body with a different obligation, a single canonical or evidence discrepancy, an unexpected grant, or an invalid input accepted by the candidate disqualifies the result.

## Measurement

Use the same authorized selection at `4c7f0ab`, `0355fa0`, `521ffd9` and `a3aca3a` plus all ten generated dependency cases. Stage fresh closed batches and independently read original bindings. Run the prior unmodified export-split incremental control first, then two new incremental passes, each in a fresh process against the same batch. After the second pass export all revisions to real private bytes and compare ordered lanes, supports, source evidence, coverage, both identities, roots and byte hashes to pinned full controls. Decode generated documents. Keep failed attempts. Run serially with Node 7,850 MiB and Jena 8,500 MiB for history and 2,048 MiB for generated cases.

Report acquisition, staging, verification, export, CPU, peak Node RSS and scratch separately. Include first check and unchanged rebind. Claim improvement for edits only if both sums of edited revision wall times beat the matched control. Do not extrapolate to production or claim that all work scales with the edit.
