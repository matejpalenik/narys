# Follow-up after a failed timing pair

The first pair failed the [preregistered comparison](PLAN.md) on wall time and verifier CPU. Host load fell from 17.32 to 9.26 (one-minute averages at startup). The full producer also took much longer in the first process. Those observations cannot separate resource contention from algorithm cost. Keep every original result and the failed gate.

Freeze this additional diagnostic before implementing or timing it. Does independent replay alone use less CPU or wall time with the new private store? Measure the same two replay functions in fresh serial processes in control, candidate, candidate, control order. Use the same frozen inputs, original read-only archive, Node budget and source policy. Start each revision with a new reader. Skip replay on an exact input hit and record that decision. Check the batch fingerprint around every process.

Measure the entire call to reproduce, including availability checks in **both** arms. Report wall time, process CPU, physical reader misses and compressed bytes, peak process RSS, compiler and composition time. Show setup separately. Exclude source acquisition, planning, reader creation, GC requested before each call and all admission, ontology and export work from the timed call. This is diagnostic code. It cannot grant admission or support a standalone release claim.

Require the same work, roots, index roots, revision, run metadata, member counts and hit decisions against the original writer and respective full trials. Reject a missing or invalid arm. Report a directional improvement on these inputs only if both adjacent pairs improve on both external wall and CPU totals across the edits. Preserve all counterexamples. A passing result cannot overturn a failed end-to-end gate.
