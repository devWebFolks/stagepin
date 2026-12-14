-- Client profiles: a guest who comments through a review link gives a name and an email.
-- The email (lower-cased) identifies the client within the workspace, so the same person
-- on another browser, device or review link is one client rather than a new copy.
-- Not an account: there is no password and the email is not verified; access still comes
-- only from the review link. A verified flag can be added here later.
CREATE TABLE clients (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT iso_now(),
  updated_at    TEXT NOT NULL DEFAULT iso_now(),
  UNIQUE (workspace_id, email)
);

-- Each browser session through a review link stays a row in guests; the ones that gave the
-- same email point to one client.
ALTER TABLE guests ADD COLUMN client_id TEXT REFERENCES clients(id) ON DELETE SET NULL;
CREATE INDEX guests_client_idx ON guests (client_id);

-- Guests who already gave an email (older widgets could send one) become clients now.
INSERT INTO clients (id, workspace_id, email, display_name)
SELECT DISTINCT ON (p.workspace_id, lower(g.email))
       gen_random_uuid()::text, p.workspace_id, lower(g.email), COALESCE(g.display_name, split_part(g.email, '@', 1))
  FROM guests g JOIN projects p ON p.id = g.project_id
 WHERE g.email IS NOT NULL AND g.email <> ''
 ORDER BY p.workspace_id, lower(g.email), g.created_at DESC
ON CONFLICT DO NOTHING;
UPDATE guests SET client_id = c.id
  FROM projects p, clients c
 WHERE p.id = guests.project_id AND c.workspace_id = p.workspace_id AND c.email = lower(guests.email);

ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
