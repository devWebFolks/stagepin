-- Sites nobody uses are archived by the daily job. auto_archived tells them from the ones the
-- owner archived; restored_at starts the count again when a site comes back.
ALTER TABLE projects ADD COLUMN auto_archived BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN restored_at TEXT;
