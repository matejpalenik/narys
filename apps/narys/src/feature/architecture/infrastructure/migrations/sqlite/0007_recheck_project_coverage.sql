-- Recompute project coverage from the same sealed inventory under the current compiler checks.
UPDATE repository_analysis_run
SET status = 'queued', coverage = NULL, index_digest = NULL, next_attempt_at = 0
WHERE phase = 'index' AND status = 'checked';
