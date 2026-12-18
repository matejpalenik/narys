-- Keep legacy rows intact. A page address is private to the workspace. Its
-- one-based ordinals acquire their public names only in a snapshot binding.
ALTER TABLE sir_snapshot ADD COLUMN storage_version integer NOT NULL DEFAULT 1
  CHECK (storage_version IN (1, 2));
--> statement-breakpoint
CREATE TABLE sir_traversal_page (
  workspace_id text NOT NULL REFERENCES architecture_workspace(id),
  digest text NOT NULL,
  payload json NOT NULL CHECK (json_typeof(payload) = 'object'),
  PRIMARY KEY (workspace_id, digest),
  CHECK (digest = encode(narys_sha256_text('narys:traversal:v1:' || payload::text), 'hex'))
);
--> statement-breakpoint
CREATE TABLE sir_traversal_binding (
  snapshot_pk bigint NOT NULL,
  workspace_id text NOT NULL,
  page_number integer NOT NULL CHECK(page_number >= 0),
  digest text NOT NULL,
  sources text[] NOT NULL CHECK (cardinality(sources) BETWEEN 1 AND 256),
  targets text[] NOT NULL CHECK (cardinality(targets) <= 1024),
  CHECK (array_ndims(sources)=1 AND array_lower(sources,1)=1),
  CHECK (cardinality(targets)=0 OR (array_ndims(targets)=1 AND array_lower(targets,1)=1)),
  PRIMARY KEY (snapshot_pk, page_number),
  FOREIGN KEY (workspace_id, snapshot_pk) REFERENCES sir_snapshot(workspace_id, snapshot_pk),
  FOREIGN KEY (workspace_id, digest) REFERENCES sir_traversal_page(workspace_id, digest)
);
--> statement-breakpoint
CREATE INDEX sir_traversal_sources ON sir_traversal_binding USING gin (sources);
--> statement-breakpoint
CREATE INDEX sir_traversal_targets ON sir_traversal_binding USING gin (targets);
--> statement-breakpoint
CREATE TABLE sir_excerpt_block (
  workspace_id text NOT NULL REFERENCES architecture_workspace(id),
  excerpt_sha256 text NOT NULL,
  bytes bytea NOT NULL CHECK (encode(sha256(bytes), 'hex') = excerpt_sha256),
  PRIMARY KEY (workspace_id, excerpt_sha256)
);
--> statement-breakpoint
ALTER TABLE sir_retained_excerpt
  ALTER COLUMN bytes DROP NOT NULL,
  ADD COLUMN block_workspace_id text,
  ADD CHECK ((block_workspace_id IS NULL) = (bytes IS NOT NULL)),
  ADD FOREIGN KEY (block_workspace_id, snapshot_pk) REFERENCES sir_snapshot(workspace_id, snapshot_pk),
  ADD FOREIGN KEY (block_workspace_id, excerpt_sha256) REFERENCES sir_excerpt_block(workspace_id, excerpt_sha256);
--> statement-breakpoint
CREATE FUNCTION sir_block_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'published content blocks are immutable';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sir_page_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON sir_traversal_page
  FOR EACH STATEMENT EXECUTE FUNCTION sir_block_immutable();
--> statement-breakpoint
CREATE TRIGGER sir_excerpt_block_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON sir_excerpt_block
  FOR EACH STATEMENT EXECUTE FUNCTION sir_block_immutable();
--> statement-breakpoint
CREATE TRIGGER sir_binding_sealed_payload BEFORE INSERT OR UPDATE OR DELETE ON sir_traversal_binding
  FOR EACH ROW EXECUTE FUNCTION sir_guard_snapshot_payload();
--> statement-breakpoint
CREATE TRIGGER sir_note_sealed_payload_change AFTER INSERT OR UPDATE OR DELETE ON sir_traversal_binding
  FOR EACH ROW EXECUTE FUNCTION sir_note_sealed_payload_change();
--> statement-breakpoint
CREATE TRIGGER sir_binding_truncation BEFORE TRUNCATE ON sir_traversal_binding
  FOR EACH STATEMENT EXECUTE FUNCTION sir_guard_payload_truncation();
--> statement-breakpoint
-- A maintenance edit to a retained binding must also invalidate its old seal.
-- Preserve the prior inline-excerpt repair behavior for historical snapshots.
CREATE TRIGGER sir_excerpt_block_change AFTER UPDATE ON sir_retained_excerpt
  FOR EACH ROW WHEN (OLD.block_workspace_id IS NOT NULL OR NEW.block_workspace_id IS NOT NULL OR OLD.snapshot_pk IS DISTINCT FROM NEW.snapshot_pk)
  EXECUTE FUNCTION sir_note_sealed_payload_change();
--> statement-breakpoint
CREATE TRIGGER sir_excerpt_block_insert AFTER INSERT ON sir_retained_excerpt
  FOR EACH ROW EXECUTE FUNCTION sir_note_sealed_payload_change();
--> statement-breakpoint
CREATE TRIGGER sir_excerpt_block_delete AFTER DELETE ON sir_retained_excerpt
  FOR EACH ROW WHEN (OLD.block_workspace_id IS NOT NULL)
  EXECUTE FUNCTION sir_note_sealed_payload_change();
--> statement-breakpoint
-- Check all endpoints in one set operation under the snapshot lock. The old
-- per-row reference FKs still apply to the legacy encoding.
CREATE FUNCTION sir_guard_binding() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.state <> 'sealed' THEN RETURN NEW; END IF;
  IF NEW.storage_version <> OLD.storage_version THEN
    RAISE EXCEPTION 'snapshot storage mode cannot change';
  END IF;
  IF NEW.storage_version = 1 THEN
    IF EXISTS (SELECT FROM sir_traversal_binding WHERE snapshot_pk=NEW.snapshot_pk) OR
       EXISTS (SELECT FROM sir_retained_excerpt WHERE snapshot_pk=NEW.snapshot_pk AND block_workspace_id IS NOT NULL) THEN
      RAISE EXCEPTION 'unexpected binding on legacy snapshot';
    END IF;
  ELSE
    IF EXISTS (SELECT FROM sir_retained_excerpt WHERE snapshot_pk=NEW.snapshot_pk AND block_workspace_id IS NULL) THEN
      RAISE EXCEPTION 'missing excerpt block';
    END IF;
    IF NOT EXISTS (SELECT FROM sir_index_state WHERE snapshot_pk=NEW.snapshot_pk
                   AND index_version='2' AND status='ready') OR
       NOT EXISTS (SELECT FROM sir_traversal_binding WHERE snapshot_pk=NEW.snapshot_pk) THEN
      RAISE EXCEPTION 'missing traversal directory';
    END IF;
    IF EXISTS (
      SELECT unnest(sources || targets) FROM sir_traversal_binding WHERE snapshot_pk=NEW.snapshot_pk
      EXCEPT SELECT record_id FROM sir_record WHERE snapshot_pk=NEW.snapshot_pk
    ) THEN RAISE EXCEPTION 'unbound traversal endpoint'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sir_binding_endpoints BEFORE UPDATE OF state ON sir_snapshot
  FOR EACH ROW EXECUTE FUNCTION sir_guard_binding();
--> statement-breakpoint
-- Class and reference lookups remain derived. Only a marked reference adds a
-- deterministic assertion, with support taken from this occurrence's subject.
CREATE VIEW sir_page_reference WITH (security_invoker = true) AS
  SELECT b.snapshot_pk, b.sources, b.targets,
    b.sources[(r->>0)::int] AS source_id, r->>1 AS predicate_iri,
    b.targets[(r->>2)::int] AS target_id, (r->>3)::boolean AS local_fact
  FROM sir_traversal_binding b
  JOIN sir_traversal_page p USING(workspace_id,digest)
  JOIN sir_snapshot s ON s.snapshot_pk=b.snapshot_pk AND s.storage_version=2
  CROSS JOIN LATERAL json_array_elements(p.payload->'references') AS t(r);
--> statement-breakpoint
CREATE VIEW sir_published_reference WITH (security_invoker = true) AS
  SELECT i.snapshot_pk, source_id, predicate_iri, target_id FROM sir_reference_index i
  JOIN sir_snapshot s ON s.snapshot_pk=i.snapshot_pk AND s.storage_version=1
  UNION ALL
  SELECT snapshot_pk, source_id, predicate_iri, target_id FROM sir_page_reference;
--> statement-breakpoint
CREATE VIEW sir_published_class WITH (security_invoker = true) AS
  SELECT i.snapshot_pk, class_iri, record_id FROM sir_class_index i
  JOIN sir_snapshot s ON s.snapshot_pk=i.snapshot_pk AND s.storage_version=1
  UNION ALL
  SELECT b.snapshot_pk, c->>1, b.sources[(c->>0)::int]
  FROM sir_traversal_binding b JOIN sir_traversal_page p USING(workspace_id,digest)
  JOIN sir_snapshot s ON s.snapshot_pk=b.snapshot_pk AND s.storage_version=2
  CROSS JOIN LATERAL json_array_elements(p.payload->'classes') AS t(c);
