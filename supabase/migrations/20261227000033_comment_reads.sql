-- Until when each person has read a thread: the time of its newest message when they opened it.
-- What others wrote after that is unread for them. Whoever never opened a thread has no row.
CREATE TABLE comment_reads (
  comment_id  TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  -- users.id for the team; clients.id for a client with an email, so that it is the same on
  -- every device; guests.id before that.
  reader_id   TEXT NOT NULL,
  read_at     TEXT NOT NULL,
  PRIMARY KEY (comment_id, reader_id)
);
ALTER TABLE comment_reads ENABLE ROW LEVEL SECURITY;

-- Nothing older counts as unread for anyone: what was on a site before this change stays quiet.
ALTER TABLE projects ADD COLUMN reads_since TEXT NOT NULL DEFAULT iso_now();
