CREATE TABLE `repository_analysis_run` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`commit` text NOT NULL,
	`status` text NOT NULL,
	`phase` text NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`lease_token` text,
	`lease_expires_at` integer,
	`inventory_digest` text,
	`coverage` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_analysis_run_workspace_id_unique` ON `repository_analysis_run` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `repository_analysis_due_idx` ON `repository_analysis_run` (`status`,`next_attempt_at`,`lease_expires_at`);--> statement-breakpoint
CREATE TABLE `repository_inventory_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`path` text NOT NULL,
	`parent` text NOT NULL,
	`mode` text NOT NULL,
	`object_id` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_analysis_run`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_inventory_path_unique` ON `repository_inventory_entry` (`run_id`,`path`);--> statement-breakpoint
CREATE INDEX `repository_inventory_parent_idx` ON `repository_inventory_entry` (`run_id`,`parent`,`path`);--> statement-breakpoint
ALTER TABLE `architecture_workspace` ADD `tracked_branch` text;