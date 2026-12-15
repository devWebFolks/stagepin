-- Who has a project's staging site open, and who opened it before. The widget reports in
-- while its tab is visible; "here now" is simply a recent seen_at.
CREATE TABLE viewers (
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- users.id for the team, guests.id for a client's browser session.
  viewer_id   TEXT NOT NULL,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  guest_id    TEXT REFERENCES guests(id) ON DELETE CASCADE,
  seen_at     TEXT NOT NULL DEFAULT iso_now(),
  PRIMARY KEY (project_id, viewer_id),
  CHECK ((user_id IS NULL) <> (guest_id IS NULL))
);
CREATE INDEX viewers_seen_idx ON viewers (project_id, seen_at DESC);

ALTER TABLE viewers ENABLE ROW LEVEL SECURITY;
