CREATE TABLE sir_snapshot_verification (
  snapshot_pk BIGINT NOT NULL,
  workspace_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  payload_version BIGINT NOT NULL CHECK (payload_version >= 0),
  verifier_version INTEGER NOT NULL CHECK (verifier_version > 0),
  header_digest TEXT NOT NULL CHECK (header_digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (snapshot_pk, payload_version, verifier_version),
  FOREIGN KEY (workspace_id, snapshot_pk) REFERENCES sir_snapshot(workspace_id, snapshot_pk)
);
--> statement-breakpoint
REVOKE ALL ON sir_snapshot_verification, sir_snapshot_payload_version FROM PUBLIC;
--> statement-breakpoint
ALTER FUNCTION public.sir_guard_snapshot() SET search_path = pg_catalog, public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION public.sir_guard_workspace_head() SET search_path = pg_catalog, public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION public.sir_guard_snapshot_payload() SET search_path = pg_catalog, public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION public.sir_guard_payload_truncation() SET search_path = pg_catalog, public, pg_temp;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sir_note_sealed_payload_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  old_key bigint;
  new_key bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_key := OLD.snapshot_pk; END IF;
  IF TG_OP <> 'DELETE' THEN new_key := NEW.snapshot_pk; END IF;
  -- Scene registration holds the shared lock for the exact seal until commit.
  PERFORM pg_advisory_xact_lock(s.snapshot_pk) FROM public.sir_snapshot s
    WHERE s.snapshot_pk IN (old_key, new_key) AND s.state = 'sealed'
    ORDER BY s.snapshot_pk;
  INSERT INTO public.sir_snapshot_payload_version (snapshot_pk, version)
    SELECT s.snapshot_pk, 1 FROM public.sir_snapshot s
    WHERE s.snapshot_pk IN (old_key, new_key) AND s.state = 'sealed'
    ORDER BY s.snapshot_pk
    ON CONFLICT (snapshot_pk) DO UPDATE SET version = sir_snapshot_payload_version.version + 1;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION sir_note_sealed_payload_change() FROM PUBLIC;
--> statement-breakpoint
CREATE INDEX sir_record_role_subject_idx ON sir_record
  (snapshot_pk, (narys_sir_index_json(payload)->>'subjectId'), record_id)
  WHERE kind = 'SemanticRoleClaim';
