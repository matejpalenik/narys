# Bounded direct callers

Frozen before implementation against ea7dba4 plus the independent shadow trial. No change to public policy, application code, schemas or published history. Follow ADR-0032 and the scoped navigation rules. Historical single-request failures remain visible.

## Trial

Test the hypothesis that a separately authenticated ordered index can supply direct caller windows without enumerating the entire incoming bucket. The counterexample is a single caller with more sites than fit in a window. A caller may continue on the next page. Keep exact IDs and every site, evidence ID, support, binding, modality, context, qualifier and operation alias. Do not silently drop mandatory data or label a partial page complete.

Use the five [pinned public histories](../cross-repository/targets.txt), ten consecutive revisions each, the existing target selection and length, the same analysis and the same independent PostgreSQL trial. Rerun both native builds from local Git mirrors and fresh full producer controls. Keep the unpaged request and report it separately. The independent oracle invokes DirectCallers.project on the full producer candidate checked against frozen full-admission witnesses. Compare all successfully served single requests too. The new reader receives only the same selected target, snapshot and context. Build for every target without access to the oracle's choice. Fail if an index is missing, damaged or wrongly bound. Reject invalid or stale continuations including changed target, snapshot, workspace, ordering, context and limit. Check loss of authorization between pages. No unbounded fallback.

## Budgets and measurements

Keep the existing per-request limits of 400 statements, 24,000 rows, 24 MiB, 48,000 items, 10 seconds, 8,192 blocks and 128 MiB decoded. Start with eight candidate sites per page and test smaller limits. If a necessary closure exceeds budget, preserve the failure and qualify a smaller bounded window separately. Never silently truncate. Check first, resumed, final and historical pages in two fresh reader sessions after restart. Include cold setup, elapsed time, statements, blocks, bytes, payload overhead and offline preparation. Use one analysis at a time under the prior Node and Jena budgets. Use only disposable local databases. Test generated histories with duplicate, missing, ambiguous and multi-site cases. Require exact ordered reconstruction and scope, disallow missing evidence or duplicate results, and count unserved requests separately. No production capacity or cost inference from this trial.
