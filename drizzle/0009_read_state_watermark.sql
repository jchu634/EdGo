ALTER TABLE `threads` ADD `read_state_version` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `read_state_clock` (
	`id` integer PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL
);
