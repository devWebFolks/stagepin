-- AI agents sign in through the browser now: a member allows an agent to use one site, and only
-- the agent ever holds the token. Keys that were shown and pasted by hand keep working until they
-- are disconnected, and no longer can be shown.
CREATE TABLE agent_grants (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- What the agent calls itself, such as "Claude Code".
  agent_name    TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL DEFAULT iso_now(),
  last_used_at  TEXT
);
CREATE INDEX agent_grants_member_idx ON agent_grants (project_id, user_id);
CREATE INDEX agent_grants_user_idx ON agent_grants (user_id);
ALTER TABLE agent_grants ENABLE ROW LEVEL SECURITY;

-- The minute between "Allow" in the browser and the agent taking its token. Each works once.
CREATE TABLE agent_codes (
  code_hash       TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_name      TEXT NOT NULL,
  client_hash     TEXT NOT NULL,
  redirect_uri    TEXT NOT NULL,
  code_challenge  TEXT NOT NULL,
  expires_at      TEXT NOT NULL
);
CREATE INDEX agent_codes_expires_idx ON agent_codes (expires_at);
ALTER TABLE agent_codes ENABLE ROW LEVEL SECURITY;

INSERT INTO agent_grants (id, project_id, user_id, agent_name, token_hash, created_at, last_used_at)
SELECT gen_random_uuid()::text, project_id, user_id, 'Agent with a key', token_hash, created_at, last_used_at FROM agent_keys;
DROP TABLE agent_keys;
