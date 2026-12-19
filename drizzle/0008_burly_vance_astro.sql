PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`gender` text NOT NULL,
	`avatar_url` text,
	`bio` text,
	`created_at` text NOT NULL,
	CONSTRAINT "users_gender_check" CHECK("gender" IN ('female', 'male'))
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "name", "email", "role", "avatar_url", "bio", "created_at") SELECT "id", "name", "email", "role", "avatar_url", "bio", "created_at" FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);