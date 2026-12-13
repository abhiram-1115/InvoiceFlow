CREATE TABLE IF NOT EXISTS changes (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
 data TEXT NOT NULL, review_key TEXT UNIQUE, shared TEXT,
 decision TEXT CHECK(decision IN ('approved','declined')), reviewer TEXT, decided TEXT,
 created TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS changes_workspace ON changes(workspace_id,created);
