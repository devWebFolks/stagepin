-- Project invites: the workspace owner shares a one-time link; whoever opens it and signs
-- in becomes a member of that one project (not of the whole workspace).

CREATE TABLE project_members (
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT iso_now(),
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_members_user_idx ON project_members (user_id);

-- One row per invite link. Only the SHA-256 of the token is matched; `url_enc` keeps the
-- full link encrypted with the API secret so the owner can copy it again until it is used.
CREATE TABLE project_invites (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  url_enc      TEXT NOT NULL,
  created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TEXT NOT NULL,
  accepted_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  accepted_at  TEXT,
  revoked_at   TEXT,
  created_at   TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX project_invites_project_idx ON project_invites (project_id, created_at);

-- "Resolved by" needs no change: comments.resolved_by already holds the member's user id
-- (only members can resolve).

ALTER TABLE project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_invites ENABLE ROW LEVEL SECURITY;
