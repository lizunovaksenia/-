CREATE TABLE `telegram_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`chat` text NOT NULL,
	`title` text NOT NULL,
	`encrypted_token` text NOT NULL
);
