-- Recheck saved outcomes for the additional import and scope coverage checks.
UPDATE repository_analysis_run
SET status = 'queued', coverage = NULL, index_digest = NULL, next_attempt_at = 0
WHERE phase = 'index' AND status = 'checked';
