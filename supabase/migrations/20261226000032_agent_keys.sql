-- Keys for AI agents: each lets one agent read the open comments of one site and mark them as in
-- review, on behalf of the member who made it. One per member and site, and it can be shown again,
-- so that the same person can set up another computer.
CREATE TABLE agent_keys (
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,
  -- The key itself, encrypted by the API (AES-GCM, key derived from its signing secret).
  token_enc     TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT iso_now(),
  last_used_at  TEXT,
  PRIMARY KEY (project_id, user_id)
);

ALTER TABLE agent_keys ENABLE ROW LEVEL SECURITY;
