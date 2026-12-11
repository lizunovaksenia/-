CREATE TABLE `registry_connection` (
	`id` integer PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `registry_snapshot` (
	`id` integer PRIMARY KEY NOT NULL,
	`captured_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`row_count` integer NOT NULL,
	`payload` text NOT NULL
);
