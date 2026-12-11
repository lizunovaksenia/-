CREATE TABLE `application_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`sent` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `application_deliveries_created_at` ON `application_deliveries` (`created_at`);