CREATE TABLE `saved_searches` (
  `id` text PRIMARY KEY NOT NULL,
  `revision` integer NOT NULL,
  `active` integer NOT NULL,
  `value` text
);
