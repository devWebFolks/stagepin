-- Screenshot uploads. Lets the API check that a comment only references an image the same
-- author uploaded to the same project, rate-limit uploads per token, and clean up
-- images that were never attached.
CREATE TABLE uploads (
  id                 TEXT PRIMARY KEY,
  project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  object_key         TEXT NOT NULL UNIQUE,
  uploader_user_id   TEXT REFERENCES users(id),
  uploader_guest_id  TEXT REFERENCES guests(id),
  content_type       TEXT NOT NULL,
  size               INTEGER NOT NULL,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((uploader_user_id IS NULL) <> (uploader_guest_id IS NULL))
);
CREATE INDEX uploads_user_idx ON uploads (uploader_user_id, created_at);
CREATE INDEX uploads_guest_idx ON uploads (uploader_guest_id, created_at);
CREATE INDEX comments_screenshot_idx ON comments (screenshot_path) WHERE screenshot_path IS NOT NULL;
