CREATE TABLE `attachments_next` (
  `id` text PRIMARY KEY NOT NULL,
  `sourceId` text,
  `purpose` text NOT NULL,
  `storage` text NOT NULL,
  `hash` text NOT NULL,
  `active` integer DEFAULT true NOT NULL,
  `value` text NOT NULL
);
--> statement-breakpoint
INSERT INTO attachments_next SELECT id, sourceId, purpose, storage, hash, active,
  json_set(value, '$.value.collectionIds', json('[]'), '$.value.tags', json('[]')) FROM attachments;
--> statement-breakpoint
DROP TABLE attachments;
--> statement-breakpoint
ALTER TABLE attachments_next RENAME TO attachments;
--> statement-breakpoint
CREATE INDEX attachment_source ON attachments(sourceId);
--> statement-breakpoint
CREATE UNIQUE INDEX attachment_content ON attachments(sourceId, purpose, storage, hash) WHERE active = 1;
