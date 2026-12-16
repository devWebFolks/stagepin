-- Deleting a comment now removes it for good, so the rate limits can no longer count rows in
-- comments: writing, pinging people and deleting again would never reach them. This keeps who
-- wrote when and how many people it pinged, nothing of what was written; a day later it goes.
CREATE TABLE comment_log (
  -- users.id or guests.id.
  author_id   TEXT NOT NULL,
  pings       INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX comment_log_author_idx ON comment_log (author_id, created_at);

ALTER TABLE comment_log ENABLE ROW LEVEL SECURITY;
