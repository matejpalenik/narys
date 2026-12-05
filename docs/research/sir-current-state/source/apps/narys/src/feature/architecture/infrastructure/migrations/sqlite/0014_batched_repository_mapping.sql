CREATE TABLE `repository_mapping_attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`request` text NOT NULL,
	`checkpoint` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `repository_mapping_attempt_run` ON `repository_mapping_attempt` (`run_id`);--> statement-breakpoint
CREATE TABLE `repository_mapping_provider_block` (
	`destination` text PRIMARY KEY NOT NULL,
	`retry_at` integer NOT NULL
);
