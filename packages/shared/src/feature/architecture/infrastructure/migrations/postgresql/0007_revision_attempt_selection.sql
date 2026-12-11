ALTER TABLE sir_worker_job
  ADD COLUMN attempt_generation BIGINT NOT NULL DEFAULT 1
  CHECK (attempt_generation BETWEEN 1 AND 9007199254740991);
--> statement-breakpoint
CREATE TABLE sir_completed_revision (
  workspace_id TEXT NOT NULL,
  revision_identifier TEXT NOT NULL,
  attempt_generation BIGINT NOT NULL CHECK (attempt_generation BETWEEN 1 AND 9007199254740991),
  snapshot_id TEXT NOT NULL,
  declarations_json JSON NOT NULL,
  outcome_json JSONB,
  PRIMARY KEY (workspace_id, revision_identifier),
  FOREIGN KEY (workspace_id, revision_identifier) REFERENCES sir_worker_job(workspace_id, revision_identifier),
  FOREIGN KEY (workspace_id, snapshot_id) REFERENCES sir_snapshot(workspace_id, snapshot_id)
);
--> statement-breakpoint
INSERT INTO sir_completed_revision (
  workspace_id, revision_identifier, attempt_generation, snapshot_id, declarations_json, outcome_json
)
SELECT j.workspace_id, j.revision_identifier, j.attempt_generation, j.snapshot_id,
  j.declarations_json, j.outcome_json
FROM sir_worker_job j
JOIN sir_snapshot s ON s.workspace_id = j.workspace_id AND s.snapshot_id = j.snapshot_id
  AND s.revision_identifier = j.revision_identifier
WHERE j.state = 'complete' AND s.state = 'sealed' AND s.admission_mode = 'production';
