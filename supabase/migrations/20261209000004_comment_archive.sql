-- Members can archive a root comment from the dashboard. An archived thread stays in the
-- dashboard (and can be restored) but is hidden from the widget on the staging site.
ALTER TABLE comments ADD COLUMN archived_at TEXT;
