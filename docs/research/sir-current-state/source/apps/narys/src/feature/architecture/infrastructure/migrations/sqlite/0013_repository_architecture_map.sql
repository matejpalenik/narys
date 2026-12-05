CREATE TABLE `repository_coverage_entry` (
	`run_id` text NOT NULL,
	`group_id` text NOT NULL,
	`path` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_coverage_entry_group` ON `repository_coverage_entry` (`run_id`,`group_id`,`path`);--> statement-breakpoint
CREATE TABLE `repository_extraction_investigation` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`project_scope_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`outcome` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_extraction_investigation_ordinal` ON `repository_extraction_investigation` (`run_id`,`project_scope_id`,`ordinal`);--> statement-breakpoint
CREATE TABLE `repository_map_claim` (
	`run_id` text NOT NULL,
	`graph_digest` text NOT NULL,
	`scope_id` text NOT NULL,
	`claim_id` text NOT NULL,
	`observation` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_map_claim_identity` ON `repository_map_claim` (`run_id`,`graph_digest`,`scope_id`,`claim_id`);--> statement-breakpoint
CREATE TABLE `repository_map_page` (
	`run_id` text NOT NULL,
	`graph_digest` text NOT NULL,
	`scope_id` text NOT NULL,
	`cursor` text NOT NULL,
	`next_cursor` text,
	`payload` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_map_page_scope` ON `repository_map_page` (`run_id`,`graph_digest`,`scope_id`,`cursor`);--> statement-breakpoint
CREATE TABLE `repository_map_stage` (
	`run_id` text PRIMARY KEY NOT NULL,
	`graph_digest` text NOT NULL,
	`coverage_digest` text NOT NULL,
	`registry_digest` text NOT NULL,
	`workspace_version` integer NOT NULL,
	`row_offset` integer NOT NULL,
	`sealed` integer NOT NULL,
	`descriptor` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
