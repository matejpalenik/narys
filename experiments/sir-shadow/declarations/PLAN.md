# Declaration storage and verification experiment

Freeze on `406be9a1fa11353ecf8b5996815c9bab2fd47284`. Use the isolated [graph-delta](../graph-delta/PLAN.md) deterministic profile, original authorization checks and immutable closed batches. No production, protocol, policy, promotion or publication changes.

## Hypothesis

Separate physical declaration and body members while retaining the logical compact roots. Recheck the affected declaration graph and reuse only obligations bound to earlier successful validation, identical inputs and complete boundary dependencies. Keep global obligations or fall back to full checking wherever local reuse is unproved. Preserve the independent full controls. A split read must bind the slot, role and original member identity. Verify incomplete, corrupt, stale and misplaced data, removal, new matches, changed dependencies and access loss. Any accepted invalidity, canonical or evidence mismatch, silent full scan, unexpected authority or retained duplicate mixed store in the candidate fails the trial.

## Measurement

Stage new closed batches for the four authorized revisions `4c7f0ab`, `0355fa0`, `521ffd9` and `a3aca3a` and the ten generated cases. Run the unmodified graph-delta control first. Measure split preparation, storage, acquisition, verification, export and scratch separately. Use two new fresh-process incremental passes, then export every revision in the second pass. Compare both identities, roots, ordered lanes, supports, retained evidence, coverage and exact canonical bytes against the previous and independent full controls. Decode generated documents. Preserve failed trials. Run serially on one host with Node 7,850 MiB and Jena 8,500 MiB for history and 2,048 MiB for generated cases.

Require fewer declaration subjects checked and fewer unique physical member slots fetched on each historical edit. Report remaining global work, all four wall times, CPU, peak Node RSS, scratch and storage overhead. Claim faster edit verification only if both combined edit times beat the matched control. Do not infer a production capacity or a whole-pipeline speedup from verifier measurements.
