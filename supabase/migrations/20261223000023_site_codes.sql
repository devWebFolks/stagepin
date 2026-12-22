-- The site's link opens through the dashboard, which knows who is signed in. A member goes on
-- to the site with a code in the address; the widget there swaps it for the member's session.
-- A code works once, for a minute, on one host, and only its SHA-256 is kept.
CREATE TABLE site_codes (
  code_hash   TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  host        TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

ALTER TABLE site_codes ENABLE ROW LEVEL SECURITY;
