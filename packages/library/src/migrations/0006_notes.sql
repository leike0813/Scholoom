CREATE TABLE notes (id text PRIMARY KEY NOT NULL, sourceId text, active integer NOT NULL DEFAULT 1, value text NOT NULL, file text NOT NULL, creation text NOT NULL);
--> statement-breakpoint
CREATE INDEX note_parent ON notes(sourceId,active,id);
--> statement-breakpoint
CREATE TABLE note_versions (file text PRIMARY KEY NOT NULL, noteId text NOT NULL, digest text NOT NULL);
--> statement-breakpoint
CREATE INDEX note_version_owner ON note_versions(noteId);
