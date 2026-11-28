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
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`lease_token` text,
	`lease_expires_at` integer,
	`failure` text,
	`before_map` text,
	`after_map` text,
	`comparison` text,
	`advances_map` integer DEFAULT false NOT NULL,
	`superseded` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `merge_integration_revision_pair_unique` ON `merge_integration` (`workspace_id`,`before`,`after`);--> statement-breakpoint
CREATE INDEX `merge_integration_due_idx` ON `merge_integration` (`workspace_id`,`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `merge_scan` (
	`workspace_id` text PRIMARY KEY NOT NULL,
	`frontier` text NOT NULL,
	`watermark` integer DEFAULT 0 NOT NULL,
	`next_scan_at` integer NOT NULL,
	`lease_token` text,
	`lease_expires_at` integer,
	`failure` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `architecture_workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
