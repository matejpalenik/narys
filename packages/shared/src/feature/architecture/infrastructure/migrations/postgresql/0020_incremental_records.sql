-- The old relation remains the FK target. Only new native publications bind
-- immutable record text. No historical JSON, public id or proof is rewritten.
ALTER TABLE sir_snapshot ADD COLUMN record_version integer NOT NULL DEFAULT 1
  CHECK (record_version=1 OR (record_version=2 AND storage_version=2));
--> statement-breakpoint
CREATE TABLE sir_record_block (
  workspace_id text NOT NULL REFERENCES architecture_workspace(id),
  digest bytea NOT NULL,
  body text NOT NULL,
  PRIMARY KEY (workspace_id,digest),
  CHECK (digest=narys_sha256_text('narys:record-text:v1:' || body))
);
--> statement-breakpoint
CREATE TRIGGER sir_record_block_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON sir_record_block
  FOR EACH STATEMENT EXECUTE FUNCTION sir_block_immutable();
--> statement-breakpoint
-- A raw SOH cannot appear in JSON. Reassemble the original text without a
-- jsonb round trip (which would lose escapes and reject lone surrogates).
CREATE FUNCTION sir_record_text(body text, id text, args bytea) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog AS $$
DECLARE
  pieces text[] := string_to_array(body,chr(1));
  pos integer := 0;
  tag integer;
  size integer;
BEGIN
  FOR i IN 2..cardinality(pieces) LOOP
    tag := get_byte(args,pos);
    pos := pos + 1;
    IF tag=0 THEN
      pieces[i] := id || pieces[i];
    ELSIF tag IN (20,32,64) THEN
      size := CASE WHEN tag=20 THEN 20 ELSE 32 END;
      pieces[i] := (CASE WHEN tag=32 THEN 'urn:narys:sir:record:' ELSE '' END)
        || encode(substr(args,pos+1,size),'hex') || pieces[i];
      pos := pos + size;
    ELSE
      RAISE EXCEPTION 'unknown record binding';
    END IF;
  END LOOP;
  IF pos<>octet_length(args) THEN RAISE EXCEPTION 'invalid record binding length'; END IF;
  RETURN array_to_string(pieces,'');
END;
$$;
--> statement-breakpoint
-- DROP EXPRESSION retains all existing column values and indexes. The
-- trigger function below derives the same fields for both inline and bound records.
ALTER TABLE sir_record
  ADD COLUMN block_workspace_id text,
  ADD COLUMN block_digest bytea,
  ADD COLUMN record_args bytea,
  ADD CHECK (num_nonnulls(block_workspace_id,block_digest,record_args) IN (0,3)),
  ADD FOREIGN KEY (block_workspace_id,snapshot_pk) REFERENCES sir_snapshot(workspace_id,snapshot_pk),
  ADD FOREIGN KEY (block_workspace_id,block_digest) REFERENCES sir_record_block(workspace_id,digest),
  DROP CONSTRAINT sir_record_check,
  ALTER COLUMN kind DROP EXPRESSION,
  ALTER COLUMN identity_policy DROP EXPRESSION,
  ALTER COLUMN identity_key DROP EXPRESSION,
  ALTER COLUMN descriptive_name DROP EXPRESSION,
  ALTER COLUMN owner_id DROP EXPRESSION,
  ALTER COLUMN placement_kind DROP EXPRESSION,
  ALTER COLUMN parent_id DROP EXPRESSION,
  ALTER COLUMN source_order DROP EXPRESSION,
  ALTER COLUMN flow_source_id DROP EXPRESSION,
  ALTER COLUMN flow_target_id DROP EXPRESSION,
  ALTER COLUMN evidence_origin_id DROP EXPRESSION,
  ALTER COLUMN evidence_path DROP EXPRESSION,
  ALTER COLUMN evidence_start_byte DROP EXPRESSION,
  ALTER COLUMN evidence_end_byte DROP EXPRESSION;
--> statement-breakpoint
-- Keep just the additional JSON inputs to the expression indexes, seal and
-- scoped predicates. Extract original JSON values before index escaping.
CREATE FUNCTION sir_record_lookups(document json) RETURNS json
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog AS $$
  -- json_each decodes Unicode escapes even for discarded values. Quote
  -- their introducer before traversal, then undo it on the raw JSON values
  -- before the existing narys_sir_index_json expression indexes run.
  SELECT coalesce(replace(json_object_agg(key,value)::text,E'\\u005Cu',E'\\u')::json,'{}'::json)
  FROM json_each(replace(document::text,E'\\u',E'\\u005Cu')::json)
  WHERE key IN ('regionId','moduleId','referenceId','guardId','extensions',
     'semanticDescription','workflowId','callerId','nextPathId','callableId',
     'targetReferenceId','applicableBindingIds','subjectId','revisionIdentifier','repositoryIdentifier')
$$;
--> statement-breakpoint
CREATE FUNCTION sir_derive_record() RETURNS trigger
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
  -- Check the final stored tuple after every BEFORE trigger, including any
  -- maintenance transformations. A valid document alone cannot certify lookups.
  IF TG_WHEN='AFTER' AND (
       projected.payload::text,projected.kind,projected.identity_policy,
       projected.identity_key,projected.descriptive_name,projected.owner_id,
       projected.placement_kind,projected.parent_id,projected.source_order,
       projected.flow_source_id,projected.flow_target_id,projected.evidence_origin_id,
       projected.evidence_path,projected.evidence_start_byte,projected.evidence_end_byte)
     IS DISTINCT FROM (
       NEW.payload::text,NEW.kind,NEW.identity_policy,
       NEW.identity_key,NEW.descriptive_name,NEW.owner_id,
       NEW.placement_kind,NEW.parent_id,NEW.source_order,
       NEW.flow_source_id,NEW.flow_target_id,NEW.evidence_origin_id,
       NEW.evidence_path,NEW.evidence_start_byte,NEW.evidence_end_byte) THEN
    RAISE EXCEPTION 'record lookup mismatch';
  END IF;
  RETURN projected;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sir_set_record_fields BEFORE INSERT OR UPDATE ON sir_record
  FOR EACH ROW EXECUTE FUNCTION sir_derive_record();
--> statement-breakpoint
CREATE TRIGGER sir_verify_record_fields AFTER INSERT OR UPDATE ON sir_record
  FOR EACH ROW EXECUTE FUNCTION sir_derive_record();
--> statement-breakpoint
CREATE FUNCTION sir_guard_record_format() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.workspace_id<>OLD.workspace_id OR NEW.record_version<>OLD.record_version THEN
    RAISE EXCEPTION 'snapshot record scope cannot change';
  END IF;
  IF NEW.state='sealed' AND EXISTS (
    SELECT FROM sir_record WHERE snapshot_pk=NEW.snapshot_pk AND (block_digest IS NULL)<>(NEW.record_version=1)
  ) THEN RAISE EXCEPTION 'incorrect record binding format'; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sir_record_format BEFORE UPDATE ON sir_snapshot
  FOR EACH ROW EXECUTE FUNCTION sir_guard_record_format();
--> statement-breakpoint
-- The correlated lookup follows a single primary key even on a new database
-- without statistics. Predicates stay on the original indexed columns.
CREATE VIEW sir_resolved_record WITH (security_invoker=true) AS
  SELECT r.*, CASE WHEN r.block_digest IS NULL THEN r.payload::text ELSE
    (SELECT sir_record_text(b.body,r.record_id,r.record_args) FROM sir_record_block b
       WHERE b.workspace_id=r.block_workspace_id AND b.digest=r.block_digest) END AS record_json
  FROM sir_record r;
