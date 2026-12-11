CREATE TABLE sir_architecture_pair (
  workspace_id TEXT NOT NULL,
  pair_id TEXT NOT NULL CHECK (pair_id ~ '^pair:[0-9a-f]{64}$'),
  integration_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('branch-landing', 'pull-request-contribution', 'same-revision-correction')),
  baseline_snapshot_id TEXT NOT NULL,
  target_snapshot_id TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  result_json JSONB NOT NULL,
  PRIMARY KEY (workspace_id, pair_id),
  UNIQUE (workspace_id, integration_id, purpose, baseline_snapshot_id, target_snapshot_id, policy_version),
  FOREIGN KEY (workspace_id, baseline_snapshot_id) REFERENCES sir_snapshot(workspace_id, snapshot_id),
  FOREIGN KEY (workspace_id, target_snapshot_id) REFERENCES sir_snapshot(workspace_id, snapshot_id),
  CHECK (COALESCE(
    result_json->>'pairId' = pair_id
    AND result_json->>'baseline' = baseline_snapshot_id
    AND result_json->>'target' = target_snapshot_id
    AND result_json->>'policyVersion' = policy_version
    AND result_json#>>'{purpose,integrationId}' = integration_id
    AND result_json#>>'{purpose,kind}' = purpose,
    FALSE
  ))
);
--> statement-breakpoint
CREATE FUNCTION sir_guard_architecture_pair() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'architecture comparison pair is immutable';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sir_architecture_pair_immutable
  BEFORE UPDATE OR DELETE ON sir_architecture_pair
  FOR EACH ROW EXECUTE FUNCTION sir_guard_architecture_pair();
