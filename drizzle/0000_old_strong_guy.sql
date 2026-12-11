CREATE TABLE `members` (
	`email` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`builder` text NOT NULL,
	`city` text NOT NULL,
	`lead` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rates` (
	`builder` text NOT NULL,
	`city` text NOT NULL,
	`manager` real NOT NULL,
	`lead` real NOT NULL,
	PRIMARY KEY(`builder`, `city`)
);
