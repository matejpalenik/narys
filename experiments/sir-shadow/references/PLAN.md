# Versioned references and persistent lookup indexes

Frozen on `b9421c07c44297588ac99ccc280e15fd81750b4e` before implementation. This is a private qualification trial. No production change, new public identity, SIR revision, migration, publication authority or release.

## Hypothesis and reference

The signed compact archive plus a private index should let a reader open a versioned reference or resume a catalog without querying PostgreSQL, reconstructing a whole snapshot, using the old reverse index or sorting the repository. An unchanged selected tree should add one bounded binding and zero new lookup data blocks. Test these separately from computing, validating and preserving the actual public IDs. A failure in identity, order, evidence, budget or authority rules out this design for the affected use.

Use the current TypeScript producer, pinned full admission, Jena, the signed deterministic compact store and the unmodified Projection Engine. Compare against the admitted in-memory reader and the [complete v1 directory](../replica/README.md) at 224 point rows. Count its cost separately. Compare the [published primary study](../publication/README.md) as context only. Keep the public-ID order, old cursor semantics and historical inspector evidence available through v1.

## Boundaries

- Resolve a versioned reference under one explicitly authorized workspace, origin, canonical snapshot, policy, verified grant and immutable index root. Bind the record or association lane, stable lookup key and exact public ID. A local position is never a historical identity. A signed reference grants no access. Check permission before work and before release. Missing, invalid or ambiguous v2 references must fail closed without silent downgrade.
- Derive reusable keys from typed identity recipes with a private revision domain. Keep public IDs and source bytes intact. Scope keys by repository and profile. Use content-addressed, bounded point blocks and an ordered catalog with a unique tie breaker. Verify the full reconstructed ID. Use a distinct, authenticated cursor for a stable catalog. Compare the exact selected windows, including links, coverage and evidence, with the original engine running against the full oracle. Keep v1 page and query semantics for v1 links. New ordering requires an explicit future policy decision under ADR-0032.
- Measure durable directory bytes, compressed data and binding additions, scratch, budget counters, time to admit and prepare and peak Node RSS separately. Charge all additional read work. Report the cost and limits of upgrading bare public IDs. Do not treat the independent complete verifier as a request. One writer, 7,850 MiB Node heap, original Jena settings, 24 GiB scratch, 400 statements, 24,000 rows, 48,000 items, 24 MiB logical payload, 10 seconds, 8,192 blocks and 128 MiB decoded per request. No limit increases.

## Workload and falsification

Use the three generated revisions in `replica/input.cjs`, then the four authorized revisions `4c7f0ab`, `0355fa0`, `521ffd9` and `a3aca3a` in order. Check the original complete queries and refusals, every module, two fresh passes of versioned pages, links into bodies, summaries, direct callers, decisions, workflows, provenance, source and inspector selections where available. Exercise pointer issuance and cold reopening in another process after later builds. Include malformed, swapped, stale and cross-scope references and cursors, missing IDs, permission loss, corrupted blocks, prefix collisions and an edited tree. Include generated size and edit controls through 100,000 catalog entries. Compare reuse with a clean build.

Require no wrong results, missing or duplicate module IDs, stale disclosures or new lookup data blocks for identical selected trees. Require bounded point and page reads and nearest-rank module p95 below 150 ms locally. Record genuine failures, explicit unsupported operations and changes to the protocol separately. Synthetic probes, repeated application checks and local process timings cannot establish production capacity, formal guarantees, multiworker recovery, live authorization or ten-million-line viability.
