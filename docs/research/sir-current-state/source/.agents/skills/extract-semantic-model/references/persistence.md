# Persist the semantic model

## Recommendation

Use a versioned attributed directed multigraph as the logical data model. For the current Narys V1, a relational adjacency-list representation in the existing SQLite database is sufficient unless measured requirements contradict it. For a hosted multi-tenant deployment, PostgreSQL with indexed relations and JSONB for validated extension payloads is a reasonable successor. Do not add a graph database merely because the data is a graph, or an RDF triple store merely because the vocabulary is OWL. Use the canonical OWL ontology for term meaning; a deterministic RDF projection of accepted application data can support SHACL and interoperability when required. Do not maintain two independent semantic authorities.

The uploaded screenshot is a UI reference, not evidence of an actual current schema or deployment. This is a proposed storage model, not an implementation or migration of Narys.

## Logical records

| Table / aggregate | Identity and key data |
|---|---|
| `source_snapshots` | repository ID, full revision, snapshot/manifest digest |
| `analysis_runs` | source snapshot, approved registry/selection digest, request and extractor versions, status, accepted artifacts and coverage |
| `graph_snapshots` | immutable graph generation, source snapshot, admitted run, parent graph where applicable, admission/coverage status |
| `nodes` | graph snapshot + canonical entity ID; identity scheme/key, type IRIs, label, validated attributes, origin candidate references |
| `claims` | graph snapshot + claim ID; source/target canonical IDs, predicate IRI, occurrence key, basis, validated qualifiers, admission provenance |
| `evidence_spans` | source snapshot + evidence ID; path, file digest, exact byte range |
| `node_evidence`, `claim_evidence` | entity/claim-to-span links, role and field pointer; many-to-many |
| `unresolved_observations` | graph/run + observation ID, expected relation, source, target hint, reason, evidence links |
| `coverage` | run/task, module, scope/seed, state and dependency manifest |

Persist only the necessary tables for the current queries; combine small immutable payloads such as coverage and module selections into the run record initially. Store raw agent candidate artifacts, validation reports and optional index files as immutable blobs (local disk or object storage), referenced by digests. The accepted graph is distinct from raw candidate output. Rejected candidates and conflicts may remain in review artifacts; never render them as supported edges. Keep intended architecture and runtime observations in distinct records/datasets. Allow multiple graph generations for the same commit when ontology versions, extraction or evidence differ.

## Keys and integrity

- Tenant/repository scope is enforced by authorization and database constraints. In a multi-tenant schema use composite keys or equally strong scoped references. Never accept cross-tenant source or entity references.
- Use composite foreign keys `(graph_snapshot_id, source_id)` and `(graph_snapshot_id, target_id)` to nodes in the same graph. Link evidence to the corresponding source snapshot; prevent mixed-revision references. Validate graph/snapshot provenance on import, including all evidence links and extension references. Keep distinct occurrences even when endpoints/predicate coincide.
- Use indexes `(graph_snapshot_id, source_id, predicate_iri)`, `(graph_snapshot_id, target_id, predicate_iri)`, `(graph_snapshot_id, identity_scheme, normalized_key_hash)`, and `(source_snapshot_id, path)` for evidence lookup. Check normalized key equality on collisions. Index inverse traversal directly; do not duplicate semantic claims to support navigation. Add type/containment indexes as actual queries require.
- Store module-specific attributes and qualifiers in validated JSON (SQLite) or JSONB (PostgreSQL). Keep fields used in joins, integrity rules and authorization relational. Promote hot fields to indexed columns only when measured query patterns justify it.
- Persist evidence IDs, not copied source snippets on every edge. Retrieve code from the pinned snapshot through authorized source access. Preserve source access or make unavailable source explicit. Retain the artifact locator and exact digest when the source bytes are archived.
- Use atomic import and publish transactions. A current-graph pointer must not advance until the chosen candidate is admitted and the applicable coverage policy is satisfied. Historical versions are immutable. Never allow a late job to replace a newer accepted revision silently. Version changes in ontology meaning or identity schemes require explicit compatibility/migration policy, not a silent reinterpretation of old claims.

## Query patterns

| User operation | Read path |
|---|---|
| Open the system overview | Load root nodes and relevant projected relationships |
| Expand a component | Follow the chosen primary containment view, page children |
| Follow a connection | Read indexed incoming/outgoing claims, target identities and qualifiers |
| Find all supported writers | Read admitted incoming write claims for table ID; report relevant coverage/unresolved writers |
| Inspect source | Resolve linked spans against the exact source snapshot and return pinned ranges |
| Review a PR or merge | Compare accepted base/head graphs by canonical identity and claim occurrence/semantic payload; show changed coverage separately |

A canvas projection is computed from an immutable graph snapshot plus expansion/selection state. An aggregation of several underlying claims can include a count and contributing IDs without becoming a new domain fact. UI layout/positions belong to a separate view state. For V1 use a single graph per analyzed repository revision/generation, indexed one-hop queries and bounded containment traversals; avoid sending the entire graph to the browser. SQLite and PostgreSQL support recursive CTEs; avoid unbounded recursion and enforce cycle/size limits for view traversal. Add cached projection indexes or a graph-specific storage engine only when benchmarks demonstrate need.

## Incremental and diff semantics

Keep accepted artifact lineage and dependency manifests. Initially reanalyze affected partitions on any changed dependency or relevant lookup-scope inventory. A future dependency index can narrow invalidation to affected claims. Compute differences only between comparable scopes, ontology/identity schemes and supported coverage. Classify absent claims as removed only when comparable coverage establishes the relevant scope was reanalyzed; otherwise show missing/stale evidence. Source range shifts alone are not necessarily semantic changes. Changed qualifiers, bindings or identity correspondences can be semantic changes. Use before/after provenance to explain each result.

Do not implement every table or feature upfront. First prove one end-to-end read path: root → endpoint/callable → table, inverse table → all supported writers, source inspection, and a second revision or an incomplete binding case. Measure query latency, node/claim counts, import cost, graph growth and extraction precision before selecting more complex infrastructure.
