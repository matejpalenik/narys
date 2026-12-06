# SIR physical persistence model

Status: proposed reference specification, 2026-12-04. SIR wire contract: `0.1.0-draft.3` (the federation-equivalence update). No change to the wire schema or ontology.

## Objective and authority

Replace `StartingMap` and the semantic publication store with one authoritative immutable SIR repository. Retain the application's SQLite/Drizzle connection infrastructure, source acquisition and content-addressed artifacts, workspace access model, and useful scheduling primitives. Persist the admitted SIR itself, not a canvas graph or RDF serialization. A storage index is derived and cannot establish software facts.

The design is based on `packages/semantic-model/executable-contract.md`, the exact draft.3 executable contract and authored bank-account fixture, and the current-state audit of the Narys repository (including `apps/narys/src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite.ts`). The audit is a captured implementation, not a verification of the current live repository.

## Decisions

- Use SQLite and Drizzle (`better-sqlite3` in the audited application). Adopt the relational schema in `schema.sql` through the application's normal migration process. Use generated JSON columns/indexes and explicit SQL migrations for database features that need them. Keep foreign keys, WAL and recursive triggers enabled on every applicable connection. Use `ANALYZE`/appropriate statistics maintenance after large changes. Do not copy the isolated test adapter into production.
- Store one closed, schema-validated JSON payload per canonical `SirRecord`; use exact SIR record IDs and discriminators. Do not store a table per ontology class or a free-form entity/attribute/value graph. JSON does not replace admission; unknown keys/kinds and invalid references are rejected before materialization.
- Persist ordinary associations relationally, once per predicate and endpoint pair. Keep contextual findings as canonical records, and supporting contexts in assertion provenance. Preserve all envelope fields, including coverage and provenance, on reconstruction.
- Keep `SourceRevision` and `SourceSpan` as ordinary typed SIR records, not independent authoritative evidence tables. Index them by origin and path. The source artifact store retains the verified bytes and acquisition manifests; references do not imply authority to read another repository. Existing security checks and artifact verification still apply.
- Use workspace-scoped storage, with internal integer `snapshot_pk` for efficient relational joins. `SnapshotId` remains the content-derived SIR identity; never substitute `snapshot_pk` for it or expose an unscoped internal key to the client. A workspace and its authorized repository binding are verified before resolving any snapshot, and every subsequent read is tied to that internal snapshot key. Composite foreign keys prevent cross-snapshot and cross-workspace references.
- Keep an immutable full logical snapshot per admitted digest, even for the same Git commit. Distinct extraction runs/provenance may yield different snapshot IDs even when the underlying software facts are identical. Diff semantic records separately from extraction metadata. Avoid cross-workspace content deduplication and delta chains initially. Use source/inventory artifacts and analysis results as inputs for incremental extraction later; re-establish revision-specific identities and provenance in a new admitted snapshot.
- No UI data in canonical storage. `StartingMap`, publication pages/claims and selected-path graph storage are replaced; the canvas uses a projection derived from SIR. A projection cache, if needed, is keyed by workspace, snapshot, projection type/scope and projection version; it is disposable.

## Physical tables

| Table | Responsibility and canonical mapping |
|---|---|
| `sir_revision` | Workspace-scoped immutable primary repository/revision registration, verified against trusted acquisition and workspace binding. External origins remain `SourceRevision` records; do not make them workspace targets. |
| `sir_snapshot` | Envelope header: exact digest, primary source revision record, schema version, analysis mode, ontology pins/modules. Storage-only fields: admission mode/receipt digest, state, fence, epoch and timestamps. Unique workspace + snapshot ID. |
| `sir_workspace_head` | Mutable selection of desired revision/generation and last activated production snapshot. A new desired revision does not discard the old visible snapshot. |
| `sir_record` | Entire exact record payload including ID, kind, identity key, placement, facets, extensions, evidence and reference fields. Indexed generated columns; no competing extracted value. |
| `sir_association` | `Association` values; explicit endpoints, kind, ID; same-snapshot foreign keys and unique predicate/endpoints. |
| `sir_context` | Complete `Context` payload, keyed by snapshot and context ID. |
| `sir_producer_run` | Complete canonical provenance `AnalysisRun` descriptor, keyed by snapshot and run ID. It is not a mutable extraction job. |
| `sir_coverage`, `sir_coverage_gap` | Exact `(subjectId, analysis, status, gapIds)` values and gap membership. The referenced AnalysisGap records retain details. |
| `sir_assertion` | One provenance anchor per fact or association. For facts: subject, registered predicate IRI and exact typed object (IRI/literal); for associations: canonical association ID. This is the contract's assertion provenance, not another authoritative graph. Fact key is storage-only SHA-256 of the canonical fact tuple/object, collision checked against values. |
| `sir_assertion_support`, `sir_support_evidence` | Independent supports by run, optional context and basis, with exact evidence span membership. Preserve optional context absence, object datatype, literal types and all support entries. |
| `sir_index_state`, `sir_reference_index`, `sir_class_index` | Rebuildable indexes of asserted ontology object relationships among records and effective registered classes. Index versions are independent of the wire schema. |

### Logical relationships

```mermaid
erDiagram
    WORKSPACE ||--o{ REVISION : configures
    REVISION ||--o{ SNAPSHOT : described_by
    WORKSPACE ||--o| WORKSPACE_HEAD : selects
    SNAPSHOT o|--o| WORKSPACE_HEAD : active
    SNAPSHOT ||--o{ RECORD : contains
    SNAPSHOT ||--o{ ASSOCIATION : contains
    RECORD ||--o{ ASSOCIATION : endpoint
    SNAPSHOT ||--o{ CONTEXT : contains
    SNAPSHOT ||--o{ PRODUCER_RUN : contains
    SNAPSHOT ||--o{ COVERAGE : contains
    COVERAGE ||--o{ COVERAGE_GAP : explains
    SNAPSHOT ||--o{ ASSERTION : provenance
    ASSERTION ||--|{ ASSERTION_SUPPORT : supported_by
    PRODUCER_RUN ||--o{ ASSERTION_SUPPORT : produced
    CONTEXT o|--o{ ASSERTION_SUPPORT : qualifies
    ASSERTION_SUPPORT ||--o{ SUPPORT_EVIDENCE : cites
    RECORD ||--o{ SUPPORT_EVIDENCE : evidence_span
```

This is the logical physical design; actual keys, nullability and constraints are specified by `schema.sql`. A relation whose endpoint is a canonical record also needs ontology type/role validation in the domain. The database is not an ontology reasoner.

## Application boundary

```mermaid
flowchart TD
  A[Authorized extraction tasks and deterministic analysis] --> B[Private working fact reconciliation]
  B --> C[Assemble SIR candidate]
  C --> D[Production SirSnapshot.admit]
  D --> E[Materialize private building snapshot]
  E --> F[Verify exact readback digest and index completeness]
  F --> G[Seal and activate with generation and lease fence]
  G --> H[Authorized snapshot queries]
  H --> I[Projection engine]
```

Propose a new `apps/narys/src/feature/software-model/` bounded context (final name subject to repository conventions) with `domain/` (generated serialization contract, immutable aggregate, identities and validation), `application/` (ports, admission/publication and query use cases), `infrastructure/` (SQLite/Drizzle adapters, pinned source and ontology adapters), and an API boundary. No Drizzle import in the domain. A separate extraction orchestration feature can supply proposals; presentation consumes software-model query ports. The repository receives an admitted aggregate plus a trusted, immutable admission receipt, never arbitrary parsed JSON or agent data. `fixture` imports are explicitly isolated; no fixture route to production activation.

The admission receipt is an operational artifact bound to workspace/repository/revision, snapshot digest, SIR and ontology pins, acquisition manifest, analysis policy and validation gate versions/results. It must attest actual execution of mandatory gates. `admission_receipt_digest` references it in the existing content-addressed artifact system. A non-null string in a SQL column is not evidence that admission happened. Preserve the artifact, verify its digest and scope and use only a trusted application service to issue it.

## Write lifecycle and transactions

1. Register the trusted immutable Git revision and request a workspace target generation. A reanalysis of the same revision also advances the generation. The prior active snapshot remains readable during analysis. Historical and PR-scope analyses need not activate the branch head.
2. Adapt the existing durable `repository_analysis_run`/task primitives: remove the one-run-per-workspace assumption, bind runs to workspace/revision/request generation and analysis policy, and use immutable acquisition/index artifacts and fenced leases. Reconcile proposals in private run-scoped working state. Do not write unvalidated model fragments into published storage. An operational extraction run is separate from the canonical `provenance.runs` descriptors.
3. Assemble and admit the complete logical candidate using the pinned schema, graph, ontology and source gates. No network/model execution within a database transaction. A valid partial model may be admitted if it meets all applicable invariants and explicitly records its gaps. Production admission rejects fixture identities and support bases, and unapproved effect kinds.
4. Materialize the admitted snapshot in `building` state. Create the header and its primary SourceRevision record in the same initial transaction (the reference schema defers that FK). Insert all records before dependent associations, contexts, provenance and derived indexes. For bounded transaction batches, each write transaction verifies the current operational lease and `build_fence`, and increments `write_epoch` atomically, including derived-index mutations before sealing. Stale workers cannot continue after a new fence. A retry of the same digest is idempotent only when the exact stored values match; reject conflicts, never silently overwrite sealed rows. Do not use `INSERT OR REPLACE` for canonical rows.
5. In a consistent read transaction, reconstruct the complete staged envelope, recompute `IdentityAllocator.snapshot` using canonical JSON, compare exact normalized content with the admitted aggregate, verify FK integrity, mandatory receipt binding, counts and index completeness. Check the observed `build_fence` and `write_epoch` again in the final write transaction; if they changed, revalidate. The initial prototype uses one transaction for the small fixture; the multi-transaction protocol and failure/restart tests must be implemented in Narys.
6. In one short `BEGIN IMMEDIATE` transaction, recheck admission receipt, stage state, observed epoch/fence and live operational lease. Seal the snapshot using compare-and-swap. For a tracked-head activation, update the head only when workspace, desired revision, target generation and active-run lease match the request, and the generation has not already been activated. Check affected row counts. If stale, do not advance the head; either retain a verified historical snapshot via a separate eligible publication policy or abandon the candidate. A stale worker must never activate an older commit. Perform the seal and intended activation atomically. A sealed snapshot's canonical rows and digest never change.
7. On crash, private `building` rows remain invisible. Resume exact idempotent batches with a new lease fence or discard the incomplete stage. On post-seal index maintenance, rebuild derived indexes transactionally so readers observe the previous or new complete generation, not a partial rebuild. For large rebuilds consider shadow index generations after measuring writer lock duration. Do not change the canonical snapshot digest.

The SQL triggers are defense in depth: they reject ordinary mutations of sealed canonical rows, incompatible fixture/production sealing, invalid head selections, missing supports and selected local integrity violations. They cannot verify that a writer executed the complete SIR admission or incremented the epoch for every write, nor replace access checks. All writes must go through the trusted transaction adapter. Retention and workspace deletion are intentionally not implemented in the reference schema; a production whole-snapshot erasure protocol must safely release head/comparison pins and delete payload/indexes/artifacts, including abandoned stages, without permitting in-place semantic edits.

## Read and index contract

Resolve an authorized `(workspaceId, snapshotId)` or active head to one sealed `snapshot_pk` at the start of the read. The fixture reader is test-only; production reads require `production` admission and must never return fixture/building data. Use the same snapshot and, where needed, a single consistent DB read transaction across every query. Never re-resolve the moving head in the middle of pagination. Use keyset cursors scoped to snapshot ID, query/version and authorized workspace. Bound graph traversal by depth, node/edge budgets and visited set. Expose unresolved relationships/coverage explicitly rather than fabricate endpoints.

| Query | Index/authority |
|---|---|
| Get one record | `sir_record` primary key `(snapshot_pk, record_id)` |
| Get effective class membership (including facets and ancestors) | `sir_class_index` derived from registered class hierarchy |
| Structural children/parents | Typed structural-part associations or registered reference index, forward/reverse |
| Behavioural children | Generated `parent_id`, `source_order`; root/body and callable ownership via owner/kind/placement |
| CFG transitions | `ControlFlowTransition` canonical records; generated `flow_source_id`, `flow_target_id`, `owner_id`; never infer flow from lexical order |
| Outbound/inbound references | Registered asserted predicate IRI and exact endpoints in `sir_reference_index`; expand requested subproperty families using pinned ontology metadata, not arbitrary edge labels |
| Source evidence | `SourceSpan` payload and generated origin/path/range index, source bytes acquired only by authorized reader; retain facet-level evidence and assertion support separately |
| Fact and association inspector | Canonical record/association plus `sir_assertion`, supports, evidence, contexts, run descriptors and applicable coverage |
| Coverage | `(snapshot, subject, analysis)` and `(snapshot, analysis, status)`; missing coverage is not `complete` |

The reference index is generated from `SirRdfCodec.export`, selecting registered asserted object predicates between records. Association and intrinsic references both appear in this index; do not create an additional canonical association for an intrinsic property or for an entailment. The class index includes registered ancestor membership; do not create duplicate software records for facets. Neither index is a complete materialization of RDF/OWL closure. Context and facet evidence metadata are stored in the canonical payload/sidecar, and assertion support joins preserve metadata not present in the RDF triples. Projection must combine these through the query API. Full graph serialization is used for export and validation, not every canvas request.

## Revision comparison and retention boundaries

Persisted snapshots are independent of continuity. Later add immutable comparison records pinned to exact before/after snapshot IDs, matcher version and policy, with explicit confirmed or unresolved correspondence and evidence. Persist `ContinuityId` only for established logical continuity; never compare revision-specific record IDs as if they were the same identity across commits. Reconciliation may be ambiguous (rename, split, merge); it is not an unconditional equivalence relation. Preserve matching rationale, and distinguish knowledge coverage changes from software changes. Do not claim removal from an unassessed scope. The continuity schema and matching algorithms are deferred to the revision-comparison step. Keep referenced snapshots pinned for retention, and do not mutate old snapshot records to assign continuity IDs.

## Scaling and implementation acceptance

The initial design favors straightforward full snapshots and exact round trips. It is not a claim that the current in-memory `SirSnapshot.admit`, digest construction or whole-model RDF materialization can handle million-line repositories without changes. Measure record/fact/reference counts, database and WAL growth, admission heap, query and seal latency, writer contention, index build time and snapshot retention on representative large repositories. Optimize only where measured: bounded staging, streaming canonical digest, partitioned admission with globally checked invariants, content-addressed chunks, index generation swaps. Maintain identical logical snapshot and validation guarantees. SQLite has a single writer; use short transactions and backpressure. Keep the existing source artifact store separate from SQL graph rows. Revisit database technology if actual measured deployment/tenancy requirements exceed SQLite, not simply because the model is a graph.

Production acceptance before release:

- Production SIR admission tests pass (Ajv, pinned SHACL/SPARQL/OWL checks, source-aware identity/effect verification); artifacts and origin authorization are trusted and bound to the receipt.
- Drizzle migration and ORM mappings preserve all SQL keys/checks/triggers; verify existing connections and journal. Migration replaces semantic storage rather than keeping dual authority; no legacy map-to-SIR conversion necessary for an app without users. Retain auth/workspaces/source acquisition and useful scheduling. A deliberate development-data reset/re-extraction is preferable to migrating lossy old graphs; do not delete user data implicitly.
- Bank-account fixture: exact normalized SIR and digest round trip; production-shaped positive admission and publication with real verified identities and receipts; negative fixture rejection; same revision/new snapshot, cross-origin evidence, multiple contexts, typed extension, and gap tests. Test specialist fixture persistence for valid graphs separately from strict admission.
- Test real workspace authorization and isolation, concurrent head activation, stale leases, stage write epoch, process crash/restart, interrupted index rebuild, corrupted payload/artifact, idempotent retry, whole-snapshot retention/workspace erasure, keyset paging and bounded graph reads. Benchmark representative repositories before setting SLOs.
- Projection receives only query results, never a new stored `StartingMap` authority. No extractor, canvas or revision matching implementation is required in this persistence-only reference.

## Verification and use

`schema.sql` is an executable SQLite design prototype, not a production migration. `verify-persistence.ts` is an isolated fixture storage/reload test using Node's built-in SQLite adapter so it can be run without adding a database dependency. It imports the existing draft.3 SIR executable package, including its generated fixture and RDF codec. Run it from this directory after installing draft.3:

```sh
npm test
```

The package targets Node 24 (same as the SIR reference). In the available environment, Node 22.16.0 and SQLite 3.49.1 executed the tests with `node --experimental-strip-types --test verify-persistence.ts`. All nine passed in a single run (see `test-results.txt`). The bank account fixture contains 320 records, 14 associations, 1,974 assertion-provenance entries (1,960 fact entries + 14 association entries), and 88 SourceSpan records. The derived reference and class indexes contain 861 and 541 entries. Exact normalized SIR content, not only RDF assertions, is preserved. The tests verify same-revision snapshot distinction/workspace scoping, contextual support identity, immutable sealed content/rebuildable indexes, fixture activation denial, local relational constraints, cross-snapshot reference rejection, stale materialization epoch/fence CAS, and five intended lookup plans after ANALYZE. The prototype was not executed via Drizzle or better-sqlite3, nor typechecked against Node 24 types. No real production admission, migration, multi-transaction lease or live access-control integration has been run. No performance guarantee is implied by the tiny fixture.
