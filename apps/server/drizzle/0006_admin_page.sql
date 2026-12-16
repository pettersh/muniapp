CREATE TABLE `user_block` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`blocked_at` integer NOT NULL,
	`blocked_by` text NOT NULL,
	`unblocked_at` integer,
	`unblocked_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`blocked_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unblocked_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `user_block_user_idx` ON `user_block` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_block_open_idx` ON `user_block` (`user_id`) WHERE unblocked_at IS NULL;--> statement-breakpoint
ALTER TABLE `session` ADD `platform` text;--> statement-breakpoint
ALTER TABLE `user` ADD `blocked_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `blocked_by` text REFERENCES user(id);