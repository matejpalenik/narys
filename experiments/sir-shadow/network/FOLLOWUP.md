# Second transport candidate

Frozen after the first local 50-pin comparison and before changing evidence reads. Retain the first version and its paired delay trial. The latter was in progress at the decision point.

A bounded module page can need an AnalysisGap with evidence in 84 other file shards. A local block trace located 85 scalar file and 85 member fetches during the decoder's mapping of record references in that request. Grouping only the outer record IDs cannot remove those sequential dependencies. An unbounded evidence list would still be a problem even with lower latency.

**Hypothesis.** Once the verified reader actually requests a record, use its encoded evidence references to plan small groups of independent member lookups. Keep the exact logical answer, original decoder and traversal limits. Never skip or truncate an evidence list. Limit each discovery pass to the first 128 positions, with at most 32 distinct keys per physical read. Keep single-key reads for remaining dependencies.

Repeat the whole [frozen trial](PLAN.md) for this candidate including the scalar control. Run a separate PostgreSQL publication with fresh builds, two fresh sessions and exhaustive caller reconstruction. Compare the locally verified page contents with all delayed samples, normalizing only the opaque continuation. Require the original correctness and paired performance gates, and fewer SQL statements at the 2 ms p95 than the outer-only variant. Keep both trials including refusals. Treat unmatched measurements and missed interactive targets as open gates. Reuse prepared input only when the calibrated arm and its control share that same input.
