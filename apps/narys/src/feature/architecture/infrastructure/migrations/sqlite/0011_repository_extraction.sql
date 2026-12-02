CREATE TABLE `repository_extraction` (
	`run_id` text PRIMARY KEY NOT NULL,
	`registry_digest` text NOT NULL,
	`scopes` text,
	`lease_token` text,
	`lease_expires_at` integer,
	`next_attempt_at` integer NOT NULL,
	`completed_at` integer,
	`publication_id` text,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `repository_map_publication` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`commit` text NOT NULL,
	`graph_digest` text NOT NULL,
	`coverage_digest` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `repository_map_publication_run_idx` ON `repository_map_publication` (`run_id`);