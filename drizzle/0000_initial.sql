CREATE TABLE workspaces (id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE invoices (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), number TEXT NOT NULL,
 data TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','sent','paid')),
 public_id TEXT UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(workspace_id, number)
);
--> statement-breakpoint
CREATE INDEX invoices_workspace ON invoices(workspace_id, created_at);
