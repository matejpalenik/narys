CREATE TABLE sir_retained_excerpt (
  snapshot_pk BIGINT NOT NULL,
  span_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  location_json JSONB NOT NULL CHECK (jsonb_typeof(location_json) = 'object'),
  excerpt_sha256 TEXT NOT NULL CHECK (excerpt_sha256 ~ '^[0-9a-f]{64}$'),
  bytes BYTEA NOT NULL,
  PRIMARY KEY (snapshot_pk, span_id),
  FOREIGN KEY (snapshot_pk, span_id) REFERENCES sir_record(snapshot_pk, record_id),
  FOREIGN KEY (snapshot_pk, revision_id) REFERENCES sir_record(snapshot_pk, record_id)
);
--> statement-breakpoint
CREATE TRIGGER sir_retained_excerpt_sealed_payload
  BEFORE INSERT OR UPDATE OR DELETE ON sir_retained_excerpt
  FOR EACH ROW EXECUTE FUNCTION sir_guard_snapshot_payload();
--> statement-breakpoint
CREATE TRIGGER sir_retained_excerpt_truncation
  BEFORE TRUNCATE ON sir_retained_excerpt
  FOR EACH STATEMENT EXECUTE FUNCTION sir_guard_payload_truncation();
