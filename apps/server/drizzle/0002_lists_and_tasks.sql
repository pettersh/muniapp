CREATE TABLE `applied_change` (
	`user_id` text NOT NULL,
	`change_id` text NOT NULL,
	`outcome` text NOT NULL,
	`applied_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `change_id`)
);
--> statement-breakpoint
CREATE INDEX `applied_change_applied_at_idx` ON `applied_change` (`applied_at`);--> statement-breakpoint
CREATE TABLE `list` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`version` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `list_version_idx` ON `list` (`version`);--> statement-breakpoint
CREATE TABLE `membership` (
	`list_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`task_sort` text DEFAULT 'manual' NOT NULL,
	`added_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`version` integer NOT NULL,
	PRIMARY KEY(`list_id`, `user_id`),
	FOREIGN KEY (`list_id`) REFERENCES `list`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `membership_user_idx` ON `membership` (`user_id`);--> statement-breakpoint
CREATE INDEX `membership_version_idx` ON `membership` (`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `membership_one_owner_idx` ON `membership` (`list_id`) WHERE role = 'owner';--> statement-breakpoint
CREATE TABLE `sync_counter` (
	`id` integer PRIMARY KEY NOT NULL,
	`value` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `task` (
	`id` text PRIMARY KEY NOT NULL,
	`list_id` text NOT NULL,
	`title` text NOT NULL,
	`due_date` text,
	`important` integer DEFAULT false NOT NULL,
	`sort_key` text NOT NULL,
	`completed_at` integer,
	`completed_by` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`version` integer NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `list`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`completed_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `task_list_version_idx` ON `task` (`list_id`,`version`);--> statement-breakpoint
CREATE INDEX `task_list_completed_idx` ON `task` (`list_id`,`completed_at`,`id`);--> statement-breakpoint
ALTER TABLE `user` ADD `confirm_delete` integer DEFAULT true NOT NULL;--> statement-breakpoint
INSERT INTO `sync_counter` (`id`, `value`) VALUES (1, 0);
