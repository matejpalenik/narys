ALTER TABLE sir_worker_job ADD COLUMN outcome_json TEXT
  CHECK (outcome_json IS NULL OR (json_valid(outcome_json) AND json_type(outcome_json) = 'object'));
