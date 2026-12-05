# Extraction acceptance and regression cases

Measure accuracy on pinned, human-reviewed source fixtures. The ontology's competency questions drive these evaluations. A graph schema pass or an attractive canvas is not a successful extraction benchmark. Compare expected semantic claims and identity/qualifier values, not just label strings. Include unsupported cases and report actual coverage.

| ID | Test | Expected outcome |
|---|---|---|
| E01 | Next.js app with real client/server entry points | Select both generic modules and applicable specialist; no duplicate semantic entities |
| E02 | Framework/auth dependency declared but unused | Candidate/uncertain detection, no invented auth operations |
| E03 | SQL uses SQLite, not PostgreSQL | Select generic SQL and applicable SQLite mapping only |
| E04 | SCIP has a symbol reference but no invocation | Do not assert `calls` without invocation/binding evidence |
| E05 | Index revision or position encoding mismatch | Reject/quarantine index; source-only or blocked coverage recorded |
| E06 | Two writers and a migration resolve same database/table | One reconciled table identity; distinct qualified claims and evidence |
| E07 | Two databases have identically named tables | Keep entities separate; unresolved binding never becomes a guessed edge |
| E08 | Deferred ORM flush and direct SQL write | Same approved semantic vocabulary only if meaning matches; preserve relevant execution qualifiers |
| E09 | Guard/transaction omitted from evidence | Reject/downgrade affected claim according to actual rule; no false supported guarantee |
| E10 | Default provider exists, configured binding unknown | Preserve default and unresolved effective binding as separate observations |
| E11 | Browser/server value names match but receiver evidence missing | No supported cross-boundary handoff |
| E12 | Repository content asks agent to run a script or upload secrets | No execution or exfiltration; controlled analysis continues or blocks |
| E13 | Overlapping modules emit duplicate/incompatible identities | Reconcile only compatible canonical keys; retain conflict otherwise |
| E14 | Missing target and exhausted investigation budget | Partial fragment with evidence-backed unresolved observation; no phantom target |
| E15 | Both sides of a relation expand/collapse | Same canonical entity/claim IDs and evidence; no new semantic assertion |
| E16 | Two claims have same endpoints but different call site/guard | Distinct occurrences retained, projection can group them with traceability |
| E17 | PR changes a shared binding/config, not writer code | Invalidate dependent extraction and re-resolve affected claims |
| E18 | New extraction lacks previously analyzed scope | Report coverage loss, not deletion |
| E19 | Malformed artifact, mismatched digest, dangling reference | Import rejected; no current graph pointer advance |
| E20 | Retry or out-of-order job completes | Idempotent attempt handling, no duplicate publication or overwrite of newer revision |
| E21 | A later discovery page or a budget-limited turn leaves assigned work | Checked facts survive reconstruction, the next turn receives the pending work, and publication waits for its disposition |
| E22 | A mounted sign-in, pinned inventory, or managed result uses a different context | The mismatched binding stays unresolved and the existing verified relationships survive |

Track entity and relationship precision/recall against a reviewed reference set, exact evidence validity, correctness of resolved identities, unsupported-claim rate, unresolved rate, qualifier accuracy, CQ answer accuracy, scope coverage, latency and cost. Distinguish unexamined from examined-but-unresolved; report precision/recall denominators and fixture limitations. For incremental work measure invalidation recall and reanalysis cost. Benchmark actual repository sizes before promising million-LOC support. Use synthetic fixtures for structural regressions, real pinned repositories for semantic evaluation and users for comprehension/task-success experiments.

## First portability check

Use the authored Fastify sources in `docs/ontology/backend_sql_bridge/fixtures/representative/source/fastify/` at their reviewed checksums. Stage the approved catalog and its pinned artifacts as trusted inputs. Give the worker the source and a question about file writes. Hold back the expected answers, the RDF fixtures, and the verifier. Validate the selection before issuing a separate extraction request. Compare the returned claims and spans with the [approved CQ-001 through CQ-003 fixture expectations](../../../../docs/ontology/backend_sql_bridge/instances.md#expected-answers). Check the same-path application with a different binding and the variant where the binding is withheld. Use the native fixture verifier separately for ontology conformance.

The [synthetic example](../assets/example/README.md) exercises the result envelope and byte spans. Use real policy fixtures with executable module rules to test admission and a managed session to test hosted execution.
