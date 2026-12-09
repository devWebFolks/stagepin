-- Stagepin schema (spec section 4) for Supabase Postgres.
-- Timestamps are TEXT in ISO 8601 UTC with milliseconds (same format as JS toISOString),
-- so the API compares them as strings. JSON columns are validated by casting to jsonb.
-- Row Level Security is on with no policies: only the API (direct database connection)
-- reads and writes. The anon and authenticated roles get nothing through the REST API.

CREATE OR REPLACE FUNCTION iso_now() RETURNS text LANGUAGE sql STABLE AS
'SELECT to_char(now() AT TIME ZONE ''utc'', ''YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'')';

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  created_at  TEXT NOT NULL DEFAULT iso_now()
);

CREATE TABLE workspaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT iso_now()
);

CREATE TABLE workspace_members (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at    TEXT NOT NULL DEFAULT iso_now(),
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

CREATE TABLE projects (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  public_key     TEXT NOT NULL UNIQUE,
  allowed_hosts  TEXT NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(allowed_hosts::jsonb) = 'array'),
  archived_at    TEXT,
  created_at     TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX projects_workspace_idx ON projects (workspace_id);

CREATE TABLE review_links (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  created_by  TEXT NOT NULL REFERENCES users(id),
  revoked_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX review_links_project_idx ON review_links (project_id);

CREATE TABLE guests (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  review_link_id  TEXT NOT NULL REFERENCES review_links(id) ON DELETE CASCADE,
  display_name    TEXT,
  email           TEXT,
  created_at      TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX guests_review_link_idx ON guests (review_link_id);

CREATE TABLE comments (
  id               TEXT PRIMARY KEY,
  project_id       TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id        TEXT REFERENCES comments(id) ON DELETE CASCADE,
  number           INTEGER,
  page_url         TEXT NOT NULL,
  page_path        TEXT NOT NULL,
  author_user_id   TEXT REFERENCES users(id),
  author_guest_id  TEXT REFERENCES guests(id),
  author_name      TEXT NOT NULL,
  body             TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  status           TEXT CHECK (status IN ('open', 'resolved')),
  resolved_by      TEXT,
  resolved_at      TEXT,
  anchor           TEXT CHECK (anchor IS NULL OR anchor::jsonb IS NOT NULL),
  context          TEXT CHECK (context IS NULL OR context::jsonb IS NOT NULL),
  screenshot_path  TEXT,
  deleted_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT iso_now(),
  -- Exactly one author.
  CHECK ((author_user_id IS NULL) <> (author_guest_id IS NULL)),
  -- Root comments carry number, status and anchor; replies carry none of them.
  CHECK (
    (parent_id IS NULL AND number IS NOT NULL AND status IS NOT NULL AND anchor IS NOT NULL)
    OR (parent_id IS NOT NULL AND number IS NULL AND status IS NULL AND anchor IS NULL)
  )
);
CREATE INDEX comments_project_path_idx ON comments (project_id, page_path);
CREATE INDEX comments_parent_idx ON comments (parent_id);
CREATE UNIQUE INDEX comments_project_number_idx ON comments (project_id, number) WHERE parent_id IS NULL;
CREATE INDEX comments_resolved_idx ON comments (resolved_at) WHERE status = 'resolved';
CREATE INDEX comments_author_user_idx ON comments (author_user_id, created_at);
CREATE INDEX comments_author_guest_idx ON comments (author_guest_id, created_at);
CREATE INDEX comments_screenshot_idx ON comments (screenshot_path) WHERE screenshot_path IS NOT NULL;

-- Member sign-in. Magic-link rate limits are per email and per IP (spec section 5).
CREATE TABLE login_tokens (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  request_ip  TEXT,
  created_at  TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX login_tokens_email_idx ON login_tokens (email, created_at);
CREATE INDEX login_tokens_ip_idx ON login_tokens (request_ip, created_at);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- Screenshot uploads: ownership check, per-token upload limit, cleanup of unattached images.
CREATE TABLE uploads (
  id                 TEXT PRIMARY KEY,
  project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  object_key         TEXT NOT NULL UNIQUE,
  uploader_user_id   TEXT REFERENCES users(id),
  uploader_guest_id  TEXT REFERENCES guests(id),
  content_type       TEXT NOT NULL,
  size               INTEGER NOT NULL,
  created_at         TEXT NOT NULL DEFAULT iso_now(),
  CHECK ((uploader_user_id IS NULL) <> (uploader_guest_id IS NULL))
);
CREATE INDEX uploads_user_idx ON uploads (uploader_user_id, created_at);
CREATE INDEX uploads_guest_idx ON uploads (uploader_guest_id, created_at);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE uploads ENABLE ROW LEVEL SECURITY;
