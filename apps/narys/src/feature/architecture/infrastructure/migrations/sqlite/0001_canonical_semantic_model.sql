-- Canonical SIR tables and integrity triggers. SqliteDatabase owns connection settings.
CREATE TABLE sir_revision (
  workspace_id TEXT NOT NULL REFERENCES architecture_workspace(id),
  revision_identifier TEXT NOT NULL,
  repository_identifier TEXT NOT NULL,
  PRIMARY KEY (workspace_id, revision_identifier)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER sir_revision_no_update BEFORE UPDATE ON sir_revision
BEGIN SELECT RAISE(ABORT, 'revision identity is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_revision_no_rebind BEFORE INSERT ON sir_revision
WHEN EXISTS (SELECT 1 FROM sir_revision r WHERE r.workspace_id=NEW.workspace_id AND r.revision_identifier=NEW.revision_identifier AND r.repository_identifier<>NEW.repository_identifier)
BEGIN SELECT RAISE(ABORT, 'revision identity cannot be rebound'); END;
--> statement-breakpoint
CREATE TABLE sir_snapshot (
  snapshot_pk INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  revision_identifier TEXT NOT NULL,
  source_revision_id TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  analysis_mode TEXT NOT NULL CHECK (analysis_mode IN ('repository-static', 'source-scenario')),
  ontology_json TEXT NOT NULL CHECK (json_valid(ontology_json) AND json_type(ontology_json) = 'object'),
  admission_mode TEXT NOT NULL CHECK (admission_mode IN ('production', 'fixture')),
  admission_receipt_digest TEXT,
  state TEXT NOT NULL DEFAULT 'building' CHECK (state IN ('building', 'sealed')),
  build_fence INTEGER NOT NULL CHECK (build_fence > 0),
  write_epoch INTEGER NOT NULL DEFAULT 0 CHECK (write_epoch >= 0),
  created_at INTEGER NOT NULL,
  sealed_at INTEGER,
  CHECK (admission_mode <> 'production' OR admission_receipt_digest IS NOT NULL),
  CHECK ((state = 'building' AND sealed_at IS NULL) OR (state = 'sealed' AND sealed_at IS NOT NULL)),
  UNIQUE (workspace_id, snapshot_id),
  UNIQUE (workspace_id, snapshot_pk),
  FOREIGN KEY (workspace_id, revision_identifier) REFERENCES sir_revision(workspace_id, revision_identifier),
  FOREIGN KEY (snapshot_pk, source_revision_id) REFERENCES sir_record(snapshot_pk, record_id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
--> statement-breakpoint
CREATE INDEX sir_snapshot_revision_idx ON sir_snapshot(workspace_id, revision_identifier, state, sealed_at);
--> statement-breakpoint
CREATE TABLE sir_workspace_head (
  workspace_id TEXT PRIMARY KEY REFERENCES architecture_workspace(id),
  desired_revision_identifier TEXT NOT NULL,
  target_generation INTEGER NOT NULL CHECK (target_generation > 0),
  activated_generation INTEGER NOT NULL DEFAULT 0 CHECK (activated_generation >= 0 AND activated_generation <= target_generation),
  active_snapshot_pk INTEGER,
  CHECK ((active_snapshot_pk IS NULL AND activated_generation = 0) OR (active_snapshot_pk IS NOT NULL AND activated_generation > 0)),
  FOREIGN KEY (workspace_id, desired_revision_identifier) REFERENCES sir_revision(workspace_id, revision_identifier),
  FOREIGN KEY (workspace_id, active_snapshot_pk) REFERENCES sir_snapshot(workspace_id, snapshot_pk)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE sir_record (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  record_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
  kind TEXT GENERATED ALWAYS AS (json_extract(payload, '$.kind')) VIRTUAL NOT NULL,
  identity_policy TEXT GENERATED ALWAYS AS (json_extract(payload, '$.identity.policy')) VIRTUAL NOT NULL,
  identity_key TEXT GENERATED ALWAYS AS (json_extract(payload, '$.identity.key')) VIRTUAL NOT NULL,
  descriptive_name TEXT GENERATED ALWAYS AS (json_extract(payload, '$.descriptiveName')) VIRTUAL,
  owner_id TEXT GENERATED ALWAYS AS (json_extract(payload, '$.ownerId')) VIRTUAL,
  placement_kind TEXT GENERATED ALWAYS AS (json_extract(payload, '$.placement.kind')) VIRTUAL,
  parent_id TEXT GENERATED ALWAYS AS (json_extract(payload, '$.placement.parentId')) VIRTUAL,
  source_order INTEGER GENERATED ALWAYS AS (json_extract(payload, '$.placement.sourceOrder')) VIRTUAL,
  flow_source_id TEXT GENERATED ALWAYS AS (CASE WHEN kind = 'ControlFlowTransition' THEN json_extract(payload, '$.sourceId') END) VIRTUAL,
  flow_target_id TEXT GENERATED ALWAYS AS (CASE WHEN kind = 'ControlFlowTransition' THEN json_extract(payload, '$.targetId') END) VIRTUAL,
  evidence_origin_id TEXT GENERATED ALWAYS AS (CASE WHEN kind = 'SourceSpan' THEN json_extract(payload, '$.revisionId') END) VIRTUAL,
  evidence_path TEXT GENERATED ALWAYS AS (CASE WHEN kind = 'SourceSpan' THEN json_extract(payload, '$.path') END) VIRTUAL,
  evidence_start_byte INTEGER GENERATED ALWAYS AS (CASE WHEN kind = 'SourceSpan' THEN json_extract(payload, '$.startByte') END) VIRTUAL,
  evidence_end_byte INTEGER GENERATED ALWAYS AS (CASE WHEN kind = 'SourceSpan' THEN json_extract(payload, '$.endByteExclusive') END) VIRTUAL,
  CHECK (json_type(payload, '$.id') IS 'text' AND json_extract(payload, '$.id') = record_id),
  PRIMARY KEY (snapshot_pk, record_id),
  UNIQUE (snapshot_pk, identity_policy, identity_key)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_record_kind_idx ON sir_record(snapshot_pk, kind, record_id);
--> statement-breakpoint
CREATE INDEX sir_record_parent_idx ON sir_record(snapshot_pk, parent_id, source_order, record_id) WHERE parent_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX sir_record_owner_idx ON sir_record(snapshot_pk, owner_id, kind, placement_kind, record_id) WHERE owner_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX sir_record_flow_source_idx ON sir_record(snapshot_pk, flow_source_id, record_id) WHERE flow_source_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX sir_record_flow_target_idx ON sir_record(snapshot_pk, flow_target_id, record_id) WHERE flow_target_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX sir_record_span_idx ON sir_record(snapshot_pk, evidence_origin_id, evidence_path, evidence_start_byte, evidence_end_byte, record_id) WHERE evidence_origin_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE sir_association (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  association_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  PRIMARY KEY (snapshot_pk, association_id),
  UNIQUE (snapshot_pk, kind, source_id, target_id),
  FOREIGN KEY (snapshot_pk, source_id) REFERENCES sir_record(snapshot_pk, record_id),
  FOREIGN KEY (snapshot_pk, target_id) REFERENCES sir_record(snapshot_pk, record_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_association_out_idx ON sir_association(snapshot_pk, source_id, kind, target_id);
--> statement-breakpoint
CREATE INDEX sir_association_in_idx ON sir_association(snapshot_pk, target_id, kind, source_id);
--> statement-breakpoint
CREATE TABLE sir_context (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  context_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object' AND json_type(payload, '$.id') IS 'text' AND json_extract(payload, '$.id') = context_id),
  PRIMARY KEY (snapshot_pk, context_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE sir_producer_run (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  run_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object' AND json_type(payload, '$.id') IS 'text' AND json_extract(payload, '$.id') = run_id),
  PRIMARY KEY (snapshot_pk, run_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE sir_coverage (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  subject_id TEXT NOT NULL,
  analysis TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('complete', 'partial', 'not-assessed')),
  PRIMARY KEY (snapshot_pk, subject_id, analysis),
  FOREIGN KEY (snapshot_pk, subject_id) REFERENCES sir_record(snapshot_pk, record_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_coverage_status_idx ON sir_coverage(snapshot_pk, analysis, status, subject_id);
--> statement-breakpoint
CREATE TABLE sir_coverage_gap (
  snapshot_pk INTEGER NOT NULL,
  subject_id TEXT NOT NULL,
  analysis TEXT NOT NULL,
  gap_id TEXT NOT NULL,
  PRIMARY KEY (snapshot_pk, subject_id, analysis, gap_id),
  FOREIGN KEY (snapshot_pk, subject_id, analysis) REFERENCES sir_coverage(snapshot_pk, subject_id, analysis),
  FOREIGN KEY (snapshot_pk, gap_id) REFERENCES sir_record(snapshot_pk, record_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE sir_assertion (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  assertion_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('fact','association')),
  subject_id TEXT,
  predicate_iri TEXT,
  object_json TEXT CHECK (object_json IS NULL OR (json_valid(object_json) AND json_type(object_json) = 'object')),
  association_id TEXT,
  CHECK ((kind = 'fact' AND subject_id IS NOT NULL AND predicate_iri IS NOT NULL AND object_json IS NOT NULL AND association_id IS NULL)
    OR (kind = 'association' AND association_id IS NOT NULL AND assertion_key = association_id AND subject_id IS NULL AND predicate_iri IS NULL AND object_json IS NULL)),
  PRIMARY KEY (snapshot_pk, assertion_key),
  UNIQUE (snapshot_pk, subject_id, predicate_iri, object_json),
  UNIQUE (snapshot_pk, association_id),
  FOREIGN KEY (snapshot_pk, subject_id) REFERENCES sir_record(snapshot_pk, record_id),
  FOREIGN KEY (snapshot_pk, association_id) REFERENCES sir_association(snapshot_pk, association_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_assertion_subject_idx ON sir_assertion(snapshot_pk, subject_id, predicate_iri, assertion_key) WHERE subject_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE sir_assertion_support (
  snapshot_pk INTEGER NOT NULL,
  assertion_key TEXT NOT NULL,
  support_key TEXT NOT NULL,
  run_id TEXT NOT NULL,
  context_id TEXT,
  basis TEXT NOT NULL CHECK (basis IN ('deterministic','source-supported','inferred','fixture')),
  PRIMARY KEY (snapshot_pk, assertion_key, support_key),
  FOREIGN KEY (snapshot_pk, assertion_key) REFERENCES sir_assertion(snapshot_pk, assertion_key),
  FOREIGN KEY (snapshot_pk, run_id) REFERENCES sir_producer_run(snapshot_pk, run_id),
  FOREIGN KEY (snapshot_pk, context_id) REFERENCES sir_context(snapshot_pk, context_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE UNIQUE INDEX sir_support_identity_idx ON sir_assertion_support(snapshot_pk, assertion_key, run_id, coalesce(context_id, ''), basis);
--> statement-breakpoint
CREATE INDEX sir_support_run_idx ON sir_assertion_support(snapshot_pk, run_id, assertion_key);
--> statement-breakpoint
CREATE TABLE sir_support_evidence (
  snapshot_pk INTEGER NOT NULL,
  assertion_key TEXT NOT NULL,
  support_key TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  PRIMARY KEY (snapshot_pk, assertion_key, support_key, evidence_id),
  FOREIGN KEY (snapshot_pk, assertion_key, support_key) REFERENCES sir_assertion_support(snapshot_pk, assertion_key, support_key),
  FOREIGN KEY (snapshot_pk, evidence_id) REFERENCES sir_record(snapshot_pk, record_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_support_evidence_reverse_idx ON sir_support_evidence(snapshot_pk, evidence_id, assertion_key, support_key);
--> statement-breakpoint
CREATE TABLE sir_index_state (
  snapshot_pk INTEGER PRIMARY KEY REFERENCES sir_snapshot(snapshot_pk),
  index_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('building','ready'))
) STRICT;
--> statement-breakpoint
CREATE TABLE sir_reference_index (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_index_state(snapshot_pk),
  source_id TEXT NOT NULL,
  predicate_iri TEXT NOT NULL,
  target_id TEXT NOT NULL,
  PRIMARY KEY (snapshot_pk, source_id, predicate_iri, target_id),
  FOREIGN KEY (snapshot_pk, source_id) REFERENCES sir_record(snapshot_pk, record_id),
  FOREIGN KEY (snapshot_pk, target_id) REFERENCES sir_record(snapshot_pk, record_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_reference_in_idx ON sir_reference_index(snapshot_pk, target_id, predicate_iri, source_id);
--> statement-breakpoint
CREATE TABLE sir_class_index (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_index_state(snapshot_pk),
  class_iri TEXT NOT NULL,
  record_id TEXT NOT NULL,
  PRIMARY KEY (snapshot_pk, class_iri, record_id),
  FOREIGN KEY (snapshot_pk, record_id) REFERENCES sir_record(snapshot_pk, record_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_class_record_idx ON sir_class_index(snapshot_pk, record_id, class_iri);
--> statement-breakpoint
CREATE TRIGGER sir_snapshot_monotonic_build BEFORE UPDATE ON sir_snapshot
WHEN NEW.build_fence < OLD.build_fence OR NEW.write_epoch < OLD.write_epoch
BEGIN SELECT RAISE(ABORT, 'build fence and write epoch must be monotonic'); END;
--> statement-breakpoint
CREATE TRIGGER sir_snapshot_no_sealed_update BEFORE UPDATE ON sir_snapshot
WHEN OLD.state = 'sealed' BEGIN SELECT RAISE(ABORT, 'sealed snapshot is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_snapshot_no_sealed_delete BEFORE DELETE ON sir_snapshot
WHEN OLD.state = 'sealed' BEGIN SELECT RAISE(ABORT, 'sealed snapshot requires retention operation'); END;
--> statement-breakpoint
CREATE TRIGGER sir_snapshot_building_insert BEFORE INSERT ON sir_snapshot
WHEN NEW.state <> 'building' OR EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.state='sealed' AND (s.snapshot_pk=NEW.snapshot_pk OR (s.workspace_id=NEW.workspace_id AND s.snapshot_id=NEW.snapshot_id)))
BEGIN SELECT RAISE(ABORT, 'snapshot must begin in building state and cannot replace a sealed snapshot'); END;
--> statement-breakpoint
CREATE TRIGGER sir_snapshot_seal_checks BEFORE UPDATE OF state ON sir_snapshot
WHEN NEW.state = 'sealed' AND OLD.state = 'building'
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM sir_record r JOIN sir_revision v ON v.workspace_id=NEW.workspace_id AND v.revision_identifier=NEW.revision_identifier WHERE r.snapshot_pk=NEW.snapshot_pk AND r.record_id=NEW.source_revision_id AND r.kind='SourceRevision' AND json_extract(r.payload,'$.revisionIdentifier')=v.revision_identifier AND json_extract(r.payload,'$.repositoryIdentifier')=v.repository_identifier) THEN RAISE(ABORT, 'primary revision does not match snapshot scope') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM sir_index_state i WHERE i.snapshot_pk=NEW.snapshot_pk AND i.status='ready') THEN RAISE(ABORT, 'snapshot indexes not ready') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM sir_assertion a WHERE a.snapshot_pk=NEW.snapshot_pk AND NOT EXISTS (SELECT 1 FROM sir_assertion_support s WHERE s.snapshot_pk=a.snapshot_pk AND s.assertion_key=a.assertion_key)) THEN RAISE(ABORT, 'assertion without support') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM sir_association a WHERE a.snapshot_pk=NEW.snapshot_pk AND NOT EXISTS (SELECT 1 FROM sir_assertion p WHERE p.snapshot_pk=a.snapshot_pk AND p.association_id=a.association_id)) THEN RAISE(ABORT, 'association without provenance') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM sir_coverage c WHERE c.snapshot_pk=NEW.snapshot_pk AND ((c.status='partial' AND NOT EXISTS (SELECT 1 FROM sir_coverage_gap g WHERE g.snapshot_pk=c.snapshot_pk AND g.subject_id=c.subject_id AND g.analysis=c.analysis)) OR (c.status='complete' AND EXISTS (SELECT 1 FROM sir_coverage_gap g WHERE g.snapshot_pk=c.snapshot_pk AND g.subject_id=c.subject_id AND g.analysis=c.analysis)))) THEN RAISE(ABORT, 'inconsistent coverage') END;
  SELECT CASE WHEN NEW.admission_mode='production' AND (EXISTS (SELECT 1 FROM sir_record r WHERE r.snapshot_pk=NEW.snapshot_pk AND r.identity_policy='fixture') OR EXISTS (SELECT 1 FROM sir_assertion_support s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.basis='fixture')) THEN RAISE(ABORT, 'fixture content cannot be published') END;
END;
--> statement-breakpoint
CREATE TRIGGER sir_head_insert_gate BEFORE INSERT ON sir_workspace_head
WHEN NEW.active_snapshot_pk IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.active_snapshot_pk AND s.workspace_id=NEW.workspace_id AND s.state='sealed' AND s.admission_mode='production' AND s.analysis_mode='repository-static' AND s.revision_identifier=NEW.desired_revision_identifier AND NEW.activated_generation=NEW.target_generation) THEN RAISE(ABORT, 'head requires eligible production snapshot') END;
END;
--> statement-breakpoint
CREATE TRIGGER sir_head_update_gate BEFORE UPDATE ON sir_workspace_head
WHEN NEW.active_snapshot_pk IS NOT OLD.active_snapshot_pk OR NEW.activated_generation <> OLD.activated_generation
BEGIN
  SELECT CASE WHEN NEW.activated_generation <= OLD.activated_generation OR NOT EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.active_snapshot_pk AND s.workspace_id=NEW.workspace_id AND s.state='sealed' AND s.admission_mode='production' AND s.analysis_mode='repository-static' AND s.revision_identifier=NEW.desired_revision_identifier AND NEW.activated_generation=NEW.target_generation) THEN RAISE(ABORT, 'head requires eligible production snapshot and new generation') END;
END;
--> statement-breakpoint
CREATE TRIGGER sir_head_target_gate BEFORE UPDATE ON sir_workspace_head
WHEN NEW.target_generation < OLD.target_generation OR (NEW.desired_revision_identifier <> OLD.desired_revision_identifier AND NEW.target_generation <= OLD.target_generation)
BEGIN SELECT RAISE(ABORT, 'target generation must advance'); END;
--> statement-breakpoint
CREATE TRIGGER sir_record_sealed_insert BEFORE INSERT ON sir_record
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_record_sealed_update BEFORE UPDATE ON sir_record
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_record_sealed_delete BEFORE DELETE ON sir_record
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_association_sealed_insert BEFORE INSERT ON sir_association
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_association_sealed_update BEFORE UPDATE ON sir_association
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_association_sealed_delete BEFORE DELETE ON sir_association
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_context_sealed_insert BEFORE INSERT ON sir_context
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_context_sealed_update BEFORE UPDATE ON sir_context
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_context_sealed_delete BEFORE DELETE ON sir_context
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_producer_run_sealed_insert BEFORE INSERT ON sir_producer_run
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_producer_run_sealed_update BEFORE UPDATE ON sir_producer_run
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_producer_run_sealed_delete BEFORE DELETE ON sir_producer_run
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_coverage_sealed_insert BEFORE INSERT ON sir_coverage
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_coverage_sealed_update BEFORE UPDATE ON sir_coverage
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_coverage_sealed_delete BEFORE DELETE ON sir_coverage
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_coverage_gap_sealed_insert BEFORE INSERT ON sir_coverage_gap
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_coverage_gap_sealed_update BEFORE UPDATE ON sir_coverage_gap
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_coverage_gap_sealed_delete BEFORE DELETE ON sir_coverage_gap
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_assertion_sealed_insert BEFORE INSERT ON sir_assertion
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_assertion_sealed_update BEFORE UPDATE ON sir_assertion
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_assertion_sealed_delete BEFORE DELETE ON sir_assertion
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_assertion_support_sealed_insert BEFORE INSERT ON sir_assertion_support
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_assertion_support_sealed_update BEFORE UPDATE ON sir_assertion_support
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_assertion_support_sealed_delete BEFORE DELETE ON sir_assertion_support
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_support_evidence_sealed_insert BEFORE INSERT ON sir_support_evidence
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_support_evidence_sealed_update BEFORE UPDATE ON sir_support_evidence
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk IN (OLD.snapshot_pk, NEW.snapshot_pk) AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER sir_support_evidence_sealed_delete BEFORE DELETE ON sir_support_evidence
WHEN EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.snapshot_pk=OLD.snapshot_pk AND s.state='sealed')
BEGIN SELECT RAISE(ABORT, 'sealed snapshot payload is immutable'); END;
--> statement-breakpoint
CREATE TABLE sir_scene_request (
  snapshot_pk INTEGER NOT NULL REFERENCES sir_snapshot(snapshot_pk),
  scene_id TEXT NOT NULL,
  request_json TEXT NOT NULL CHECK (json_valid(request_json) AND json_type(request_json) = 'object'),
  PRIMARY KEY (snapshot_pk, scene_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE sir_worker_job (
  workspace_id TEXT NOT NULL REFERENCES architecture_workspace(id),
  revision_identifier TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  next_attempt_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'complete', 'failed')),
  lease_token TEXT,
  lease_expires_at INTEGER,
  submission_digest TEXT,
  submitted_at INTEGER,
  receipt_json TEXT CHECK (receipt_json IS NULL OR json_valid(receipt_json)),
  snapshot_id TEXT,
  declarations_json TEXT CHECK (declarations_json IS NULL OR json_valid(declarations_json)),
  failure TEXT,
  CHECK ((lease_token IS NULL) = (lease_expires_at IS NULL)),
  CHECK ((state = 'complete') = (snapshot_id IS NOT NULL)),
  CHECK ((state = 'complete') = (declarations_json IS NOT NULL)),
  CHECK (receipt_json IS NULL OR submission_digest IS NOT NULL),
  CHECK ((submission_digest IS NULL) = (submitted_at IS NULL)),
  PRIMARY KEY (workspace_id, revision_identifier),
  FOREIGN KEY (workspace_id, snapshot_id) REFERENCES sir_snapshot(workspace_id, snapshot_id)
) STRICT, WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX sir_worker_due ON sir_worker_job(workspace_id, state, next_attempt_at, revision_identifier);
--> statement-breakpoint
CREATE TABLE sir_comparison (
  workspace_id TEXT NOT NULL,
  integration_id TEXT NOT NULL,
  baseline_snapshot_id TEXT NOT NULL,
  target_snapshot_id TEXT NOT NULL,
  result_json TEXT NOT NULL CHECK (json_valid(result_json)),
  PRIMARY KEY (workspace_id, integration_id),
  FOREIGN KEY (workspace_id, baseline_snapshot_id) REFERENCES sir_snapshot(workspace_id, snapshot_id),
  FOREIGN KEY (workspace_id, target_snapshot_id) REFERENCES sir_snapshot(workspace_id, snapshot_id)
) STRICT, WITHOUT ROWID;
