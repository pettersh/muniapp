CREATE TABLE `installation_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_limit` integer NOT NULL,
	`unbacked_requests` integer NOT NULL,
	`run_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "installation_settings_one_row" CHECK("installation_settings"."id" = 1)
);
--> statement-breakpoint
-- Added by hand: the one settings row, with its defaults (feature 7b data-model.md).
INSERT INTO `installation_settings` (`id`, `user_limit`, `unbacked_requests`, `run_by`, `updated_at`) VALUES (1, 20, 1, NULL, cast(unixepoch('subsecond') * 1000 as integer));--> statement-breakpoint
CREATE TABLE `join_request` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`name` text,
	`email` text,
	`provider` text,
	`external_id` text,
	`identity_fingerprint` text,
	`message` text,
	`invitation_id` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`decided_at` integer,
	`decided_by` text,
	`user_id` text,
	FOREIGN KEY (`invitation_id`) REFERENCES `invitation`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decided_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `join_request_open_identity_idx` ON `join_request` (`identity_fingerprint`) WHERE status = 'open';--> statement-breakpoint
CREATE INDEX `join_request_identity_idx` ON `join_request` (`identity_fingerprint`);--> statement-breakpoint
CREATE INDEX `join_request_status_idx` ON `join_request` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `join_request_invitation_idx` ON `join_request` (`invitation_id`);--> statement-breakpoint
CREATE TABLE `muni_invitation` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	`used_at` integer,
	`used_by` text,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`used_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `muni_invitation_token_hash_unique` ON `muni_invitation` (`token_hash`);--> statement-breakpoint
ALTER TABLE `sign_in_handoff` ADD `join_pass` text;