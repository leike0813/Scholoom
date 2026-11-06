CREATE TABLE fulltext_documents (key TEXT PRIMARY KEY, kind TEXT NOT NULL, objectId TEXT NOT NULL, sourceId TEXT, basis TEXT NOT NULL, value TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX fulltext_document_identity ON fulltext_documents(kind,objectId);
--> statement-breakpoint
CREATE TABLE fulltext_fragments (id INTEGER PRIMARY KEY, documentKey TEXT NOT NULL, groupKey TEXT NOT NULL, quote TEXT NOT NULL, folded TEXT NOT NULL, position TEXT NOT NULL, bytes INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX fulltext_fragment_document ON fulltext_fragments(documentKey);
--> statement-breakpoint
CREATE INDEX fulltext_fragment_group ON fulltext_fragments(groupKey,documentKey,id);
--> statement-breakpoint
CREATE TABLE fulltext_jobs (requestId TEXT PRIMARY KEY, libraryId TEXT NOT NULL, request TEXT NOT NULL, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE fulltext_results (requestId TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(requestId,key));
--> statement-breakpoint
CREATE TABLE fulltext_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
INSERT INTO fulltext_meta VALUES ('revision','0');
