CREATE TABLE `thread_details` (
	`thread_id` integer PRIMARY KEY NOT NULL,
	`course_id` integer NOT NULL,
	`thread_number` integer NOT NULL,
	`detail_json` text NOT NULL,
	`users_json` text NOT NULL,
	`cached_at` integer NOT NULL,
	`last_accessed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `thread_details_course_number_uidx` ON `thread_details` (`course_id`,`thread_number`);--> statement-breakpoint
CREATE INDEX `thread_details_lru_idx` ON `thread_details` (`last_accessed_at`);--> statement-breakpoint
CREATE INDEX `threads_course_pinned_id_idx` ON `threads` (`course_id`,`is_pinned`,`id`);--> statement-breakpoint
CREATE INDEX `threads_course_number_idx` ON `threads` (`course_id`,`number`);--> statement-breakpoint
CREATE INDEX `threads_course_category_idx` ON `threads` (`course_id`,`category`);--> statement-breakpoint
CREATE INDEX `threads_hidden_activity_idx` ON `threads` (`is_hidden`,`updated_at`,`created_at`);