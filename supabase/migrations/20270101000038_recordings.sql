-- Screen and voice recordings in comments. The videos live in the workspace's own Vimeo account;
-- here are only the way to them, what was said and what was on screen meanwhile.
CREATE TABLE video_accounts (
  workspace_id  TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('vimeo')),
  -- The account's token, encrypted with the API secret like a Slack webhook.
  token_enc     TEXT NOT NULL,
  -- Which account it is, such as /users/152184, and the name to show for it.
  account_uri   TEXT NOT NULL,
  account_name  TEXT NOT NULL,
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL DEFAULT iso_now()
);
ALTER TABLE video_accounts ENABLE ROW LEVEL SECURITY;

CREATE TABLE recordings (
  id                 TEXT PRIMARY KEY,
  project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- Null until it is posted, and again once its comment is deleted: the daily job then deletes the video.
  comment_id         TEXT UNIQUE REFERENCES comments(id) ON DELETE SET NULL,
  uploader_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  uploader_guest_id  TEXT REFERENCES guests(id) ON DELETE SET NULL,
  account_uri        TEXT NOT NULL,
  -- Such as /videos/258684937. Null once the video has been deleted.
  video_uri          TEXT,
  player_url         TEXT,
  seconds            INTEGER NOT NULL,
  -- False without a microphone: nothing to transcribe.
  voice              BOOLEAN NOT NULL,
  state              TEXT NOT NULL DEFAULT 'processing' CHECK (state IN ('processing', 'ready', 'failed')),
  -- JSON lists: what was said and when; the pages and the elements pointed at meanwhile.
  transcript         TEXT,
  moments            TEXT,
  -- The comment's text when the person wrote none: a placeholder, then what they said.
  auto_text          TEXT,
  checked_at         TEXT,
  created_at         TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX recordings_project_idx ON recordings (project_id, created_at);
CREATE INDEX recordings_user_idx ON recordings (uploader_user_id);
CREATE INDEX recordings_guest_idx ON recordings (uploader_guest_id);
ALTER TABLE recordings ENABLE ROW LEVEL SECURITY;
