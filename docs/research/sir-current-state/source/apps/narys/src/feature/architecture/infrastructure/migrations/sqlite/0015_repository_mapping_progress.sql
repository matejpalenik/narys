CREATE TABLE `repository_mapping_composition` (
	`run_id` text PRIMARY KEY NOT NULL,
	`checkpoint` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `repository_mapping_endpoint` (
	`run_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`path` text NOT NULL,
	`record` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_mapping_endpoint_identity` ON `repository_mapping_endpoint` (`run_id`,`kind`,`id`);--> statement-breakpoint
CREATE INDEX `repository_mapping_endpoint_path` ON `repository_mapping_endpoint` (`run_id`,`kind`,`path`,`id`);--> statement-breakpoint
CREATE TABLE `repository_mapping_fact` (
	`run_id` text NOT NULL,
	`kind` text NOT NULL,
	`id` text NOT NULL,
	`scope_id` text NOT NULL,
	`opens` text,
	`binding` text,
	`payload` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_mapping_fact_identity` ON `repository_mapping_fact` (`run_id`,`kind`,`id`);--> statement-breakpoint
CREATE INDEX `repository_mapping_fact_scope` ON `repository_mapping_fact` (`run_id`,`scope_id`,`kind`,`id`);--> statement-breakpoint
CREATE INDEX `repository_mapping_fact_expansion` ON `repository_mapping_fact` (`run_id`,`kind`,`opens`,`id`);--> statement-breakpoint
CREATE TABLE `repository_mapping_gap` (
	`run_id` text NOT NULL,
	`project_id` text NOT NULL,
	`group_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`reason` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_mapping_gap_identity` ON `repository_mapping_gap` (`run_id`,`project_id`,`group_id`);--> statement-breakpoint
CREATE INDEX `repository_mapping_gap_first` ON `repository_mapping_gap` (`run_id`,`project_id`,`ordinal`);--> statement-breakpoint
CREATE TABLE `repository_mapping_project` (
	`run_id` text NOT NULL,
	`id` text NOT NULL,
	`status` text NOT NULL,
	`due_at` integer NOT NULL,
	`checkpoint` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_mapping_project_identity` ON `repository_mapping_project` (`run_id`,`id`);--> statement-breakpoint
CREATE INDEX `repository_mapping_project_due` ON `repository_mapping_project` (`run_id`,`status`,`due_at`,`id`);--> statement-breakpoint
CREATE TABLE `repository_mapping_region` (
	`run_id` text NOT NULL,
	`project_id` text NOT NULL,
	`path` text NOT NULL,
	`start_byte` integer NOT NULL,
	`end_byte` integer NOT NULL,
	`range` text,
	`disposition` text NOT NULL,
	`reason` text,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_mapping_region_identity` ON `repository_mapping_region` (`run_id`,`path`,`start_byte`,`end_byte`);--> statement-breakpoint
CREATE INDEX `repository_mapping_region_disposition` ON `repository_mapping_region` (`run_id`,`disposition`,`project_id`);--> statement-breakpoint
CREATE TABLE `repository_mapping_work` (
	`run_id` text NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`target` text,
	`ordinal` integer NOT NULL,
	`pending` integer NOT NULL,
	`follow_up` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `repository_extraction`(`run_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repository_mapping_work_identity` ON `repository_mapping_work` (`run_id`,`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `repository_mapping_work_ready` ON `repository_mapping_work` (`run_id`,`project_id`,`pending`,`ordinal`,`key`);--> statement-breakpoint
CREATE INDEX `repository_mapping_work_target` ON `repository_mapping_work` (`run_id`,`project_id`,`target`,`pending`,`ordinal`);--> statement-breakpoint
ALTER TABLE `repository_extraction` ADD `mapping_discovery` text;