CREATE TABLE `activity` (
	`receipt` text PRIMARY KEY NOT NULL,
	`day` integer NOT NULL,
	`event` text NOT NULL,
	`prior_day` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `activity_day` ON `activity` (`day`,`event`,`prior_day`);--> statement-breakpoint
CREATE TABLE `feedback` (
	`receipt` text PRIMARY KEY NOT NULL,
	`received` integer NOT NULL,
	`category` text NOT NULL,
	`rating` integer,
	`message` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feedback_received` ON `feedback` (`received`);--> statement-breakpoint
CREATE TABLE `owner` (
	`slot` integer PRIMARY KEY NOT NULL,
	`subject` text NOT NULL
);
