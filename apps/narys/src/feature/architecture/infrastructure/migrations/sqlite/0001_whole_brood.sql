CREATE TABLE `analysis_job` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`path` text NOT NULL,
	`revision` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`lease_token` text,
	`lease_expires_at` integer,
	`last_failure` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analysis_job_workspace_unique` ON `analysis_job` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `analysis_job_due_idx` ON `analysis_job` (`status`,`next_attempt_at`,`lease_expires_at`);--> statement-breakpoint
CREATE TABLE `architecture_publication` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`revision` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `architecture_publication_workspace_revision_unique` ON `architecture_publication` (`workspace_id`,`revision`);--> statement-breakpoint
CREATE TABLE `architecture_workspace` (
	`id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`repository_owner` text NOT NULL,
	`repository_name` text NOT NULL,
	`repository_url` text NOT NULL,
	`selected_path` text NOT NULL,
	`initial_revision` text NOT NULL,
	`current_revision` text,
	`configured_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `repository_access_verification` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`repository_id` text NOT NULL,
	`verified_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_access_session_repository_unique` ON `repository_access_verification` (`session_id`,`repository_id`);--> statement-breakpoint
CREATE TABLE `workspace_grant` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_grant_workspace_user_unique` ON `workspace_grant` (`workspace_id`,`user_id`);