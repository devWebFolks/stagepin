-- People pinged with @ in a comment or a reply: members of the project and its clients.
-- The text keeps "@Name" as typed, so the name is stored as it was then.
CREATE TABLE comment_mentions (
  comment_id  TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  -- users.id or clients.id, whichever column below is set.
  person_id   TEXT NOT NULL,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  client_id   TEXT REFERENCES clients(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  PRIMARY KEY (comment_id, person_id),
  CHECK ((user_id IS NULL) <> (client_id IS NULL))
);

ALTER TABLE comment_mentions ENABLE ROW LEVEL SECURITY;
