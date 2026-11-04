ALTER TABLE sources ADD COLUMN active integer NOT NULL DEFAULT 1;
--> statement-breakpoint
DROP INDEX source_doi_version;
--> statement-breakpoint
CREATE UNIQUE INDEX source_doi_version ON sources(doi,version) WHERE doi IS NOT NULL AND version != 'unspecified' AND active = 1;
--> statement-breakpoint
ALTER TABLE attachments ADD COLUMN active integer NOT NULL DEFAULT 1;
--> statement-breakpoint
DROP INDEX attachment_content;
--> statement-breakpoint
CREATE UNIQUE INDEX attachment_content ON attachments(sourceId,purpose,storage,hash) WHERE active = 1;
--> statement-breakpoint
CREATE TABLE trash_objects (key text PRIMARY KEY NOT NULL, state text NOT NULL, value text NOT NULL);
--> statement-breakpoint
CREATE TABLE trash_history (seq integer PRIMARY KEY AUTOINCREMENT NOT NULL, key text NOT NULL, value text NOT NULL);
--> statement-breakpoint
CREATE INDEX trash_history_target ON trash_history(key,seq);
--> statement-breakpoint
CREATE TABLE trash_requests (requestId text PRIMARY KEY NOT NULL, request text NOT NULL, value text NOT NULL);
--> statement-breakpoint
ALTER TABLE batches ADD COLUMN requestHash text;
--> statement-breakpoint
ALTER TABLE record_operations ADD COLUMN requestHash text;
