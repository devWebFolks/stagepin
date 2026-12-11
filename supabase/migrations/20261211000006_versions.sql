-- Versions are review rounds inside a project. Every comment belongs to one; new comments
-- go to the newest (current) version. Starting a new version carries the unresolved
-- threads over, so older versions keep only what was settled in them. Replies carry the
-- version of their root comment so one filter covers both.
CREATE TABLE versions (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number      INTEGER NOT NULL CHECK (number >= 1),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT iso_now(),
  UNIQUE (project_id, number)
);
ALTER TABLE versions ENABLE ROW LEVEL SECURITY;

INSERT INTO versions (id, project_id, number, name)
  SELECT gen_random_uuid()::text, id, 1, 'Version 1' FROM projects;

ALTER TABLE comments ADD COLUMN version_id TEXT REFERENCES versions(id) ON DELETE CASCADE;
UPDATE comments
   SET version_id = (SELECT versions.id FROM versions WHERE versions.project_id = comments.project_id AND versions.number = 1);
CREATE INDEX comments_version_path_idx ON comments (version_id, page_path);
