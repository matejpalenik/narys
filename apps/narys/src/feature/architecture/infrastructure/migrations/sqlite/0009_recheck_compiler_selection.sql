-- Recompute coverage affected by the earlier classification of compiler selection.
UPDATE repository_analysis_run
SET status = 'queued', coverage = NULL, index_digest = NULL, next_attempt_at = 0
WHERE phase = 'index' AND status = 'checked'
  AND EXISTS (
    SELECT 1 FROM json_each(repository_analysis_run.coverage)
    WHERE json_extract(value, '$.reason') IN ('missing-build-context', 'outside-typescript-project')
  );
