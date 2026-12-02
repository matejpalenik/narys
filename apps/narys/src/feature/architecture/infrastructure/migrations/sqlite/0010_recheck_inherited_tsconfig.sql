-- Saved outcomes identify named configurations but do not record how they were discovered.
UPDATE repository_analysis_run
SET status = 'queued', coverage = NULL, index_digest = NULL, next_attempt_at = 0
WHERE phase = 'index' AND status = 'checked'
  AND EXISTS (
    SELECT 1 FROM json_each(repository_analysis_run.coverage)
    WHERE json_extract(value, '$.project') GLOB 'tsconfig.*.json'
       OR json_extract(value, '$.project') GLOB '*/tsconfig.*.json'
  );
