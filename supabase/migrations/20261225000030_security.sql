-- A member's widget session ends with the dashboard session it came from. The code in the
-- site's link carries that session along. Null only in codes made before this; they no longer work.
ALTER TABLE site_codes ADD COLUMN session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE;

-- When mentions and invites were emailed, for the daily limits. Nothing about who or what; a day later it goes.
CREATE TABLE mail_log (
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT iso_now()
);
CREATE INDEX mail_log_created_idx ON mail_log (created_at);

ALTER TABLE mail_log ENABLE ROW LEVEL SECURITY;
