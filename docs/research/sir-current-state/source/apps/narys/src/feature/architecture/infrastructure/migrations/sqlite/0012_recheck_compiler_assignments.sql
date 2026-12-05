-- Older indexes lack exact compiler root membership. Rebuild unpublished indexes at the same pin.
-- Retain provider receipts for work already started, but quarantine those scopes.
UPDATE repository_extraction
SET scopes = (
      SELECT json_group_array(json_set(scope.value, '$.status', 'unexamined',
        '$.reason', 'compiler-assignment-recheck-required'))
      FROM json_each(repository_extraction.scopes) AS scope
    ),
    lease_token = NULL, lease_expires_at = NULL,
    completed_at = CAST(unixepoch() AS INTEGER) * 1000
WHERE completed_at IS NULL
  AND EXISTS (
    SELECT 1 FROM json_each(repository_extraction.scopes) AS scope
    WHERE json_type(scope.value, '$.attempt') = 'object'
       OR json_type(scope.value, '$.sessionId') = 'text'
       OR json_type(scope.value, '$.selectionOutcome') = 'object'
  );
--> statement-breakpoint
UPDATE repository_analysis_run
SET status = 'queued', index_digest = NULL, coverage = NULL,
    next_attempt_at = 0, lease_token = NULL, lease_expires_at = NULL
WHERE phase = 'index' AND status = 'checked' AND index_digest IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM json_each(repository_analysis_run.coverage) AS project
    WHERE json_type(project.value, '$.index') = 'text'
  )
  AND EXISTS (
    SELECT 1 FROM architecture_workspace AS workspace
    WHERE workspace.id = repository_analysis_run.workspace_id
      AND workspace.tracked_branch IS NOT NULL AND workspace.current_revision IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM repository_extraction AS extraction
    WHERE extraction.run_id = repository_analysis_run.id AND extraction.completed_at IS NOT NULL
  );
--> statement-breakpoint
DELETE FROM repository_extraction
WHERE completed_at IS NULL AND run_id IN (
  SELECT id FROM repository_analysis_run
  WHERE phase = 'index' AND status = 'queued' AND index_digest IS NULL
);
