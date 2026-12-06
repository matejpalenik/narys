CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `architecture_workspace` (
	`id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`repository_owner` text NOT NULL,
	`repository_name` text NOT NULL,
	`repository_url` text NOT NULL,
	`selected_path` text NOT NULL,
	`tracked_branch` text,
	`initial_revision` text NOT NULL,
	`configured_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `github_delivery` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` text NOT NULL,
	`delivery_id` text NOT NULL,
	`signal` text NOT NULL,
	`recorded_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `github_delivery_id_unique` ON `github_delivery` (`workspace_id`,`delivery_id`);--> statement-breakpoint
CREATE INDEX `github_delivery_watermark_idx` ON `github_delivery` (`workspace_id`,`sequence`);--> statement-breakpoint
CREATE TABLE `merge_integration` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`integration` text NOT NULL,
	`discovered_at` integer NOT NULL,
	`superseded` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `merge_integration_revision_pair_unique` ON `merge_integration` (`workspace_id`,`before`,`after`);--> statement-breakpoint
CREATE INDEX `merge_integration_discovery_idx` ON `merge_integration` (`workspace_id`,`superseded`,`discovered_at`);--> statement-breakpoint
CREATE TABLE `merge_scan` (
	`workspace_id` text PRIMARY KEY NOT NULL,
	`frontier` text NOT NULL,
	`watermark` integer DEFAULT 0 NOT NULL,
	`attribution_cursor` text,
	`next_scan_at` integer NOT NULL,
	`lease_token` text,
	`lease_expires_at` integer,
	`failure` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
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