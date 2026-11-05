CREATE TABLE analyses (id text PRIMARY KEY NOT NULL, sourceId text NOT NULL, active integer NOT NULL DEFAULT 1, value text);
--> statement-breakpoint
CREATE INDEX analysis_parent ON analyses(sourceId,active,id);
--> statement-breakpoint
CREATE TABLE analysis_versions (analysisId text NOT NULL, revision integer NOT NULL, value text NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX analysis_revision ON analysis_versions(analysisId,revision);
--> statement-breakpoint
CREATE TABLE analysis_files (file text PRIMARY KEY NOT NULL, analysisId text NOT NULL, requestId text NOT NULL, digest text NOT NULL);
--> statement-breakpoint
CREATE INDEX analysis_file_owner ON analysis_files(analysisId);
--> statement-breakpoint
CREATE TABLE analysis_requests (requestId text PRIMARY KEY NOT NULL, libraryId text NOT NULL, analysisId text NOT NULL, sourceId text NOT NULL, fingerprint text NOT NULL, value text NOT NULL);
--> statement-breakpoint
CREATE INDEX analysis_request_owner ON analysis_requests(analysisId);
--> statement-breakpoint
CREATE INDEX analysis_request_source ON analysis_requests(sourceId);
