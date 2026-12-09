-- Stagepin initial schema (spec section 4).
-- Logical types: uuid and timestamptz are TEXT (UUID string, ISO 8601 UTC);
-- jsonb and arrays are JSON TEXT validated with Zod in the API.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE workspaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE workspace_members (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

CREATE TABLE projects (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  public_key     TEXT NOT NULL UNIQUE,
  allowed_hosts  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(allowed_hosts)),
  archived_at    TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX projects_workspace_idx ON projects (workspace_id);

CREATE TABLE review_links (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  created_by  TEXT NOT NULL REFERENCES users(id),
  revoked_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX review_links_project_idx ON review_links (project_id);

CREATE TABLE guests (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  review_link_id  TEXT NOT NULL REFERENCES review_links(id) ON DELETE CASCADE,
  display_name    TEXT,
  email           TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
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
  anchor           TEXT CHECK (anchor IS NULL OR json_valid(anchor)),
  context          TEXT CHECK (context IS NULL OR json_valid(context)),
  screenshot_path  TEXT,
  deleted_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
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

-- Member sign-in.
CREATE TABLE login_tokens (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX login_tokens_email_idx ON login_tokens (email, created_at);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
