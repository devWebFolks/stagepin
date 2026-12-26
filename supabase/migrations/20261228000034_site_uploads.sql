-- Sites uploaded as a .zip and shown by the worker in apps/sites.
-- The address made for the site; NULL for a site that lives on its own host.
ALTER TABLE projects ADD COLUMN hosted_host TEXT UNIQUE;

-- One row for each upload. The newest that is ready is what people see; the rest are removed.
CREATE TABLE site_uploads (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  object_key   TEXT NOT NULL UNIQUE,
  file_name    TEXT NOT NULL,
  size         INTEGER NOT NULL CHECK (size > 0),
  -- Where the files end and their index begins.
  index_start  INTEGER NOT NULL CHECK (index_start >= 0 AND index_start < size),
  created_by   TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT iso_now(),
  -- NULL until the file has arrived in the storage.
  ready_at     TEXT
);
CREATE INDEX site_uploads_project_idx ON site_uploads (project_id, ready_at);
ALTER TABLE site_uploads ENABLE ROW LEVEL SECURITY;

-- Private: files leave it by links that the API signs. Only plain bytes go in, nothing a browser would run.
-- Skipped where the storage schema does not exist (local tests on PGlite).
DO $migration$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('sites', 'sites', false, 52428800, ARRAY['application/octet-stream'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END
$migration$;
