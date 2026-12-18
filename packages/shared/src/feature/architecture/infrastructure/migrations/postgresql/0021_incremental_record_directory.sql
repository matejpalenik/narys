-- Keep the (snapshot, public id) foreign keys and legacy layouts. Only
-- new native grants may bind a private record position to a lookup page.
ALTER TABLE sir_snapshot DROP CONSTRAINT sir_snapshot_check2,
  ADD CONSTRAINT sir_snapshot_record_format CHECK
    (record_version=1 OR (record_version IN (2,3) AND storage_version=2));
--> statement-breakpoint
ALTER TABLE sir_record
  ADD COLUMN directory_position bigint CHECK (directory_position >= 0),
  ADD COLUMN identity_digest bytea,
  ALTER COLUMN identity_key DROP NOT NULL,
  ADD CHECK ((directory_position IS NULL AND identity_key IS NOT NULL AND identity_digest IS NULL)
    OR (directory_position IS NOT NULL AND block_digest IS NOT NULL
       AND identity_key IS NULL AND identity_digest IS NOT NULL AND octet_length(identity_digest)=32));
--> statement-breakpoint
CREATE UNIQUE INDEX sir_record_position ON sir_record(snapshot_pk,directory_position)
  WHERE directory_position IS NOT NULL;
--> statement-breakpoint
-- Historical readers keep their partial indexes. New records use the directory.
DROP INDEX sir_record_call_caller_idx;
--> statement-breakpoint
CREATE INDEX sir_record_call_caller_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'callerId'), record_id)
  WHERE directory_position IS NULL AND kind='CallSite';
--> statement-breakpoint
DROP INDEX sir_record_region_idx;
--> statement-breakpoint
CREATE INDEX sir_record_region_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'regionId'), record_id)
  WHERE directory_position IS NULL AND kind IN ('ControlPoint','BehaviorGroup');
--> statement-breakpoint
-- Preserve the exact uniqueness predicate for both formats.
CREATE UNIQUE INDEX sir_record_identity_digest_idx ON sir_record
  (snapshot_pk,identity_policy,coalesce(identity_digest,narys_sha256_text(identity_key)));
--> statement-breakpoint
DROP INDEX sir_record_identity_idx;
--> statement-breakpoint
ALTER INDEX sir_record_identity_digest_idx RENAME TO sir_record_identity_idx;
--> statement-breakpoint
CREATE TABLE sir_directory_page (
  workspace_id text NOT NULL REFERENCES architecture_workspace(id),
  digest bytea NOT NULL,
  payload json NOT NULL,
  PRIMARY KEY(workspace_id,digest),
  CHECK (digest=narys_sha256_text('narys:directory:v1:' || payload::text))
);
--> statement-breakpoint
-- Each primary page covers up to 128 consecutive members. A long posting
-- list continues under its exact member and relation, never another key.
CREATE TABLE sir_directory_binding (
  snapshot_pk bigint NOT NULL,
  workspace_id text NOT NULL,
  page_number bigint NOT NULL CHECK(page_number>=0),
  member integer NOT NULL CHECK(member BETWEEN -1 AND 127),
  relation text COLLATE "C" NOT NULL,
  part integer NOT NULL,
  digest bytea NOT NULL,
  CHECK ((member=-1 AND relation='' AND part=0) OR (member>=0 AND relation<>'' AND part>0)),
  PRIMARY KEY(snapshot_pk,page_number,member,relation,part),
  FOREIGN KEY(workspace_id,snapshot_pk) REFERENCES sir_snapshot(workspace_id,snapshot_pk),
  FOREIGN KEY(workspace_id,digest) REFERENCES sir_directory_page(workspace_id,digest)
);
--> statement-breakpoint
CREATE TRIGGER sir_directory_page_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON sir_directory_page
  FOR EACH STATEMENT EXECUTE FUNCTION sir_block_immutable();
--> statement-breakpoint
CREATE TRIGGER sir_directory_sealed_payload BEFORE INSERT OR UPDATE OR DELETE ON sir_directory_binding
  FOR EACH ROW EXECUTE FUNCTION sir_guard_snapshot_payload();
--> statement-breakpoint
CREATE TRIGGER sir_directory_change AFTER INSERT OR UPDATE OR DELETE ON sir_directory_binding
  FOR EACH ROW EXECUTE FUNCTION sir_note_sealed_payload_change();
--> statement-breakpoint
CREATE TRIGGER sir_directory_truncation BEFORE TRUNCATE ON sir_directory_binding
  FOR EACH STATEMENT EXECUTE FUNCTION sir_guard_payload_truncation();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sir_guard_record_format() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.workspace_id<>OLD.workspace_id OR NEW.record_version<>OLD.record_version THEN
    RAISE EXCEPTION 'snapshot record scope cannot change';
  END IF;
  IF NEW.state='sealed' THEN
    IF EXISTS (SELECT FROM sir_record WHERE snapshot_pk=NEW.snapshot_pk
         AND ((block_digest IS NULL)<>(NEW.record_version=1)
           OR (directory_position IS NOT NULL)<>(NEW.record_version=3))) THEN
      RAISE EXCEPTION 'incorrect record binding format';
    END IF;
    IF (NEW.record_version=3) <> EXISTS (SELECT FROM sir_directory_binding
        WHERE snapshot_pk=NEW.snapshot_pk) THEN
      RAISE EXCEPTION 'incorrect directory binding format';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sir_derive_record() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  document json;
  fields jsonb;
  projected sir_record := NEW;
BEGIN
  IF NEW.block_digest IS NULL THEN
    document := NEW.payload;
  ELSE
    SELECT sir_record_text(b.body,NEW.record_id,NEW.record_args)::json INTO STRICT document
    FROM sir_record_block b WHERE b.workspace_id=NEW.block_workspace_id AND b.digest=NEW.block_digest;
    projected.payload := sir_record_lookups(document);
  END IF;
  fields := narys_sir_index_json(document)::jsonb;
  IF jsonb_typeof(fields->'id') IS DISTINCT FROM 'string' OR fields->>'id'<>NEW.record_id THEN
    RAISE EXCEPTION 'record payload id mismatch' USING ERRCODE='23514';
  END IF;
  projected.kind := fields->>'kind';
  projected.identity_policy := fields#>>'{identity,policy}';
  projected.identity_key := fields#>>'{identity,key}';
  projected.descriptive_name := fields->>'descriptiveName';
  projected.owner_id := fields->>'ownerId';
  projected.placement_kind := fields#>>'{placement,kind}';
  projected.parent_id := fields#>>'{placement,parentId}';
  projected.source_order := (fields#>>'{placement,sourceOrder}')::bigint;
  projected.flow_source_id := CASE WHEN projected.kind='ControlFlowTransition' THEN fields->>'sourceId' END;
  projected.flow_target_id := CASE WHEN projected.kind='ControlFlowTransition' THEN fields->>'targetId' END;
  projected.evidence_origin_id := CASE WHEN projected.kind='SourceSpan' THEN fields->>'revisionId' END;
  projected.evidence_path := CASE WHEN projected.kind='SourceSpan' THEN fields->>'path' END;
  projected.evidence_start_byte := CASE WHEN projected.kind='SourceSpan' THEN (fields->>'startByte')::bigint END;
  projected.evidence_end_byte := CASE WHEN projected.kind='SourceSpan' THEN (fields->>'endByteExclusive')::bigint END;
  -- New directories carry reverse ownership, placement and flow instead
  -- of repeating the same strings in a row and several B-trees per seal.
  projected.identity_digest := NULL;
  IF NEW.directory_position IS NOT NULL THEN
    projected.identity_digest := narys_sha256_text(projected.identity_key);
    projected.identity_key := NULL;
    projected.owner_id := NULL;
    projected.parent_id := NULL;
    projected.flow_source_id := NULL;
    projected.flow_target_id := NULL;
  END IF;
  -- Check the final stored tuple after every BEFORE trigger, including any
  -- maintenance transformations. A valid document alone cannot certify lookups.
  IF TG_WHEN='AFTER' AND (
       projected.payload::text,projected.kind,projected.identity_policy,
       projected.identity_key,projected.identity_digest,projected.descriptive_name,projected.owner_id,
       projected.placement_kind,projected.parent_id,projected.source_order,
       projected.flow_source_id,projected.flow_target_id,projected.evidence_origin_id,
       projected.evidence_path,projected.evidence_start_byte,projected.evidence_end_byte)
     IS DISTINCT FROM (
       NEW.payload::text,NEW.kind,NEW.identity_policy,
       NEW.identity_key,NEW.identity_digest,NEW.descriptive_name,NEW.owner_id,
       NEW.placement_kind,NEW.parent_id,NEW.source_order,
       NEW.flow_source_id,NEW.flow_target_id,NEW.evidence_origin_id,
       NEW.evidence_path,NEW.evidence_start_byte,NEW.evidence_end_byte) THEN
    RAISE EXCEPTION 'record lookup mismatch';
  END IF;
  RETURN projected;
END;
$$;
--> statement-breakpoint
-- Preserve the logical columns on the canonical read view. Only evaluate
-- derived columns when requested. Direct ids and keyset filters stay on r.
CREATE OR REPLACE VIEW sir_resolved_record WITH (security_invoker=true) AS
 SELECT r.snapshot_pk,r.record_id,r.payload,r.kind,r.identity_policy,
   CASE WHEN r.directory_position IS NULL THEN r.identity_key ELSE narys_sir_index_json(d.record_json::json)#>>'{identity,key}' END AS identity_key,
   r.descriptive_name,
   CASE WHEN r.directory_position IS NULL THEN r.owner_id ELSE narys_sir_index_json(d.record_json::json)->>'ownerId' END AS owner_id,
   r.placement_kind,
   CASE WHEN r.directory_position IS NULL THEN r.parent_id ELSE narys_sir_index_json(d.record_json::json)#>>'{placement,parentId}' END AS parent_id,
   r.source_order,
   CASE WHEN r.directory_position IS NULL THEN r.flow_source_id WHEN r.kind='ControlFlowTransition' THEN narys_sir_index_json(d.record_json::json)->>'sourceId' END AS flow_source_id,
   CASE WHEN r.directory_position IS NULL THEN r.flow_target_id WHEN r.kind='ControlFlowTransition' THEN narys_sir_index_json(d.record_json::json)->>'targetId' END AS flow_target_id,
   r.evidence_origin_id,r.evidence_path,r.evidence_start_byte,r.evidence_end_byte,
   r.local_fact_run_v1,r.block_workspace_id,r.block_digest,r.record_args,d.record_json,r.directory_position
 FROM sir_record r
 CROSS JOIN LATERAL (
    SELECT CASE WHEN r.block_digest IS NULL THEN r.payload::text ELSE
      (SELECT sir_record_text(b.body,r.record_id,r.record_args) FROM sir_record_block b
       WHERE b.workspace_id=r.block_workspace_id AND b.digest=r.block_digest) END AS record_json
    OFFSET 0
 ) d;
