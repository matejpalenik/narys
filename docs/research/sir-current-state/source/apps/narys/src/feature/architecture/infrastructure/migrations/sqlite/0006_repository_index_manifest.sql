ALTER TABLE `repository_analysis_run` ADD `index_digest` text;
--> statement-breakpoint
-- Encodings before the index manifest stored UTF-8 paths literally.
-- Move paths through an unused prefix so percent expansion cannot collide with another old path.
UPDATE repository_inventory_entry
SET path = '/' || replace(path, '%', '%25'), parent = replace(parent, '%', '%25')
WHERE instr(path, '%') > 0;
--> statement-breakpoint
UPDATE repository_inventory_entry SET path = substr(path, 2) WHERE substr(path, 1, 1) = '/';
--> statement-breakpoint
-- Recompute coverage at the same pin with the repaired indexer.
UPDATE repository_analysis_run
SET status = 'queued', coverage = NULL, next_attempt_at = 0
WHERE phase = 'index' AND status = 'checked';
