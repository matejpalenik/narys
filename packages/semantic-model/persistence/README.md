# SIR physical persistence model

Status: proposed reference specification, 2026-12-04. SIR wire contract: `0.1.0-draft.3` (the federation-equivalence update). No change to the wire schema or ontology.

## Worker assembly boundary

The v1 assembly root is private to the worker. Its reusable content is an optimization within a single repository and worker generation. It carries no authorization, admissibility or continuity proof. The worker binds a native admission grant to the checked v1 root and exact draft.4 export. [Local validation reuse](../../../docs/design/sir-materialization.md#native-admission-and-local-validation) cannot establish publication authority. Rebind every occurrence and check the whole current graph, support, source bytes, schema and ontology. Use the complete draft.4 export and its own verified digest for storage and historical reads. No root, cache entry or new trust path is persisted.

## Incremental record directories

[Migration 0021](../../shared/src/feature/architecture/infrastructure/migrations/postgresql/0021_incremental_record_directory.sql) adds record format 3 for new native admissions under storage version 2. A [directory](../../shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-directory.ts) stores an ordered list of record block digests and relative links for ownership, callable roots, parents, guard owners, regions, callers and both ends of a transition. A page is local to one workspace. Its address is SHA-256 over `narys:directory:v1:` and the exact UTF-8 JSON text. A position is private to one snapshot. It carries no meaning across revisions.

Partition at the first evidence file when available, with up to 128 positions per page. A relation stores signed offsets from its subject to actual matching records. For example, an offset of −2 for a caller at position 130 selects the call site at position 128 in the same snapshot. The admitted caller reference establishes this link. An adjacent position establishes nothing. After 256 matches, use continuation pages of up to 256 offsets keyed by the original page, slot, relation and part. Only identical page content permits reuse, including after a file changes.

The publication transaction binds each current public ID to its position and block. The primary key, foreign keys, identity uniqueness, record arguments, source locations and other specialized lookups stay revision-specific. Use the same hash of the identity key as before. Use `sir_resolved_record` for the logical columns. A scoped request follows the selected subject's page and any matching continuations to current positions. Readers of earlier proofs keep their historical typed predicates. Neither path requires a previous seal.

Before issuing proof 5, compare every stored position, block, directory entry, traversal binding and retained location with the publisher's expectations in the same transaction. Verify the complete stored draft.4 digest as well. A digest alone cannot validate a missing lookup page. A missing page-based proof cannot be rebuilt by replay or receipt backfill. Publish a new admitted revision or restore a complete trusted backup.

## Incremental record storage

For a new native draft.4 admission, bind each record independently to a workspace-local immutable text block. Keep all public identifiers, relationships, support and coverage specific to the snapshot. A block holds canonical JSON text with positional holes. A binding supplies the exact bytes for each hole. Substitution is a storage operation only. It cannot infer an edge, transfer evidence or admit a record. Compare the full stored export against the admitted snapshot before stamping the seal. A scoped read decodes only the requested records.

[Migration 0020](../../shared/src/feature/architecture/infrastructure/migrations/postgresql/0020_incremental_records.sql) addresses a block by workspace and SHA-256 over `narys:record-text:v1:` followed by the UTF-8 template. The [encoder](../../shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-record-blocks.ts) substitutes a raw SOH byte, which cannot occur in JSON text, for each matched token. In order, a zero tag copies the public record ID, a 20 tag emits 20 bytes in lowercase hexadecimal, a 32 tag emits the record URN prefix and 32 bytes in lowercase hexadecimal, and a 64 tag emits a bare 32-byte identity digest in lowercase hexadecimal. Other text stays verbatim. Each binding must consume its exact argument buffer. The same rule applies to matching strings inside user literals. No prior revision or identifier map is needed.

Record format 1 keeps the original inline JSON and its existing proof. Format 2 requires traversal storage 2 and proof 4. Keep the primary key, all foreign keys and indexed lookup semantics. Derive lookup columns from the decoded payload on every write. Use `sir_resolved_record.record_json` for the canonical record. The underlying `sir_record.payload` is a private index input for formats 2 and 3. Add any new JSON predicates to the lookup projection and verify all formats before use. An epoch change invalidates a native proof. No public identity or admission rule changes.

## PostgreSQL implementation for draft.4

The SQLite design below describes the original reference. The current [PostgreSQL adapter](../../shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-rows.ts) supports normalized assertions, record-local facts and versioned traversal pages. All encodings must reproduce the same canonical draft.4 document and digest.

- A null `sir_record.local_fact_run_v1` means every assertion is explicit. Otherwise the value identifies one producer run in this snapshot. Expand the direct statements of the stored record with the draft.4 mapping. Each has one deterministic support with that run, the record's optional context and its exact evidence set.
- The writer compares each generated assertion with the admitted subject, including the typed object and **all** support. If any generated assertion is missing or different, keep the full subject explicit. Storage version 1 keeps remaining assertions, incoming inverse statements and all associations explicit. A label supported by two producers cannot lose a producer. Never derive support from the absence of an assertion row.
- A production write batches records, assertions, index entries and retained excerpts in the fenced publication transaction. The verifier reads all stored records through a transaction cursor, restores the assertions, validates the schema and recomputes the original digest before issuing proof. Any mismatch rolls back the transaction. The worker still holds a full logical snapshot and performs whole-snapshot validation.
- The protected reader checks a current proof, expands only the requested subjects and merges explicit support in the same read view. Each generated assertion, support and evidence link counts toward the read limits. Scopes with insufficient budget must stay limited or unavailable. The architecture overview never falls back to restoring the snapshot.

Proof version 2 covers normalized and record-local storage. Version 1 remains valid for existing normalized snapshots. Preserve the v1 decoding rule when the mapping changes. A different encoding needs its own discriminator and compatibility checks. See [migration and rollback](../../../docs/how-to/postgresql.md#upgrade-sir-provenance-storage).

### Incremental publication under draft.4

Migration [0019](../../shared/src/feature/architecture/infrastructure/migrations/postgresql/0019_incremental_publication.sql) adds storage version 2. A new snapshot with an admitted assembly identity uses this format. Its public identity remains the draft.4 digest. The writer stores the record in its selected format, the local producer binding, associations, contexts, coverage, runs and all non-reconstructible support for each revision. An older grant still uses storage version 1.

- [Traversal pages](../../shared/src/feature/workspace-publication/infrastructure/persistence/postgres-sir-pages.ts) hold ordered tuples for classes and asserted references. A page has up to 256 source positions and 1,024 references. A file boundary can start a new page. Class tuples give a source position and a class IRI. Reference tuples give the source position, predicate, target position and a boolean. Positions start at one. Use the exact ordered JSON with the prefix `narys:traversal:v1:` for the SHA-256 address. A snapshot-specific directory maps positions to the current source and target IDs. No parent snapshot is needed.
- The boolean is true only for a remaining admitted fact on this exact asserted edge with the complete deterministic support of the local subject. Restore it with the subject's run, context and evidence. Keep unmarked index edges out of provenance. Keep association support, extra supported implications and other producers explicit. Charge each restored support and evidence link during a scoped read. The existing schema and full canonical digest check apply to the expanded document.
- Store excerpt bytes by SHA-256 within a workspace. Each retained occurrence still identifies its exact span, revision, origin, coordinates and digest. Web authorization and citation validation use those bindings. Content equality gives no access rights.
- Insert missing blocks under the workspace lock. PostgreSQL constrains their scope and hashes, prevents mutation and checks the current endpoints. Before issuing proof version 3, 4 or 5, compare every stored directory entry and retained binding with the admitted input. A missing, extra or substituted binding aborts the transaction. Only the original payload epoch is eligible. Reject an invalidated seal during retry or reactivation.
- These pages are part of the stored representation. Rebuilding them in place like the old derived tables would invalidate the proof. Shared pages have no separate retirement operation. Recovery and deletion must respect all historical snapshots that reference them.

[Operations and rollback](../../../docs/how-to/postgresql.md#upgrade-sir-provenance-storage) · [Publication regression tests](../../../apps/narys/tests/integration/sir-incremental-publication.test.ts)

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

| Table                                                       | Responsibility and canonical mapping                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sir_revision`                                              | Workspace-scoped immutable primary repository/revision registration, verified against trusted acquisition and workspace binding. External origins remain `SourceRevision` records; do not make them workspace targets.                                                                                                                                             |
| `sir_snapshot`                                              | Envelope header: exact digest, primary source revision record, schema version, analysis mode, ontology pins/modules. Storage-only fields: admission mode/receipt digest, state, fence, epoch and timestamps. Unique workspace + snapshot ID.                                                                                                                       |
| `sir_workspace_head`                                        | Mutable selection of desired revision/generation and last activated production snapshot. A new desired revision does not discard the old visible snapshot.                                                                                                                                                                                                         |
| `sir_record`                                                | Entire exact record payload including ID, kind, identity key, placement, facets, extensions, evidence and reference fields. Indexed generated columns; no competing extracted value.                                                                                                                                                                               |
| `sir_association`                                           | `Association` values; explicit endpoints, kind, ID; same-snapshot foreign keys and unique predicate/endpoints.                                                                                                                                                                                                                                                     |
| `sir_context`                                               | Complete `Context` payload, keyed by snapshot and context ID.                                                                                                                                                                                                                                                                                                      |
| `sir_producer_run`                                          | Complete canonical provenance `AnalysisRun` descriptor, keyed by snapshot and run ID. It is not a mutable extraction job.                                                                                                                                                                                                                                          |
| `sir_coverage`, `sir_coverage_gap`                          | Exact `(subjectId, analysis, status, gapIds)` values and gap membership. The referenced AnalysisGap records retain details.                                                                                                                                                                                                                                        |
| `sir_assertion`                                             | One provenance anchor per fact or association. For facts: subject, registered predicate IRI and exact typed object (IRI/literal); for associations: canonical association ID. This is the contract's assertion provenance, not another authoritative graph. Fact key is storage-only SHA-256 of the canonical fact tuple/object, collision checked against values. |
| `sir_assertion_support`, `sir_support_evidence`             | Independent supports by run, optional context and basis, with exact evidence span membership. Preserve optional context absence, object datatype, literal types and all support entries.                                                                                                                                                                           |
| `sir_index_state`, `sir_reference_index`, `sir_class_index` | Rebuildable indexes of asserted ontology object relationships among records and effective registered classes. Index versions are independent of the wire schema.                                                                                                                                                                                                   |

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

| Query                                                           | Index/authority                                                                                                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Get one record                                                  | `sir_record` primary key `(snapshot_pk, record_id)`                                                                                                                             |
| Get effective class membership (including facets and ancestors) | `sir_class_index` derived from registered class hierarchy                                                                                                                       |
| Structural children/parents                                     | Typed structural-part associations or registered reference index, forward/reverse                                                                                               |
| Behavioural children                                            | Generated `parent_id`, `source_order`; root/body and callable ownership via owner/kind/placement                                                                                |
| CFG transitions                                                 | `ControlFlowTransition` canonical records; generated `flow_source_id`, `flow_target_id`, `owner_id`; never infer flow from lexical order                                        |
| Outbound/inbound references                                     | Registered asserted predicate IRI and exact endpoints in `sir_reference_index`; expand requested subproperty families using pinned ontology metadata, not arbitrary edge labels |
| Source evidence                                                 | `SourceSpan` payload and generated origin/path/range index, source bytes acquired only by authorized reader; retain facet-level evidence and assertion support separately       |
| Fact and association inspector                                  | Canonical record/association plus `sir_assertion`, supports, evidence, contexts, run descriptors and applicable coverage                                                        |
| Coverage                                                        | `(snapshot, subject, analysis)` and `(snapshot, analysis, status)`; missing coverage is not `complete`                                                                          |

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

The checked-in `schema.sql` and `test-results.txt` record the historical SQLite prototype. The original [SQLite verifier](https://github.com/matejpalenik/narys/blob/4e2da6da252470ffaba307c0e14216fa85a7284b/packages/semantic-model/persistence/verify-persistence.ts) remains available at its recorded revision.

The supported persistence tests run against the actual PostgreSQL migrations. Set `NARYS_TEST_DATABASE_URL` and run the following command from the repository root.

```sh
pnpm --filter @narys/semantic-model test:persistence
```

The tests verify exact normalized SIR and hash preservation, 320 records, 14 associations, 1,974 assertion-provenance entries, and 88 source spans. They also cover workspace isolation, contextual support identity, sealed payload guards, database-enforced reference safety, a stale build fence, and lookup index eligibility. [PostgreSQL constraints](../../../apps/narys/tests/integration/sir-postgres-integrity.test.ts) · [Database setup](../../../docs/how-to/postgresql.md)
