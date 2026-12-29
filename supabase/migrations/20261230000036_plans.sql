-- Free is where everyone starts; Unlimited is opened by hand, after a request.
ALTER TABLE workspaces ADD COLUMN plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'unlimited'));
ALTER TABLE workspaces ADD COLUMN plan_since TEXT;

-- Whoever has several sites in use from before there were plans keeps them, and can go on adding.
UPDATE workspaces SET plan = 'unlimited', plan_since = iso_now()
 WHERE (SELECT COUNT(*) FROM projects WHERE projects.workspace_id = workspaces.id AND archived_at IS NULL) > 1;

CREATE TABLE plan_requests (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note          TEXT NOT NULL DEFAULT '',
  -- The link in the email approves the request, so only its hash is here.
  token_hash    TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL DEFAULT iso_now(),
  approved_at   TEXT
);
-- One waiting request for each workspace, however often the button is pressed.
CREATE UNIQUE INDEX plan_requests_waiting_idx ON plan_requests (workspace_id) WHERE approved_at IS NULL;
ALTER TABLE plan_requests ENABLE ROW LEVEL SECURITY;
